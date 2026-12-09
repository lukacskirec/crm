-- 048: Missed-call text-back with an AI texter. Safe to run more than once.
-- Needs 014_texting.sql, 046_texting_inbox.sql and the Pricing & booking updates (045–047): the AI texter
-- sends the booking link from Pricing (/book/<slug>), with a private code that fills in what the caller said.

-- ---------- settings ----------
-- company_settings.missed = { on, first, owner, ask_service, ask_timing, quiet_start: "07:00", quiet_end: "21:00",
--   greeting, voicemail, alert_phone, area }
alter table public.company_settings add column if not exists missed jsonb not null default '{}'::jsonb;
-- texts written by the AI texter (shown with ✨)
alter table public.messages add column if not exists ai boolean not null default false;

-- ---------- missed calls ----------
create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  call_sid text unique,
  from_phone text not null default '',
  to_phone text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  voicemail_url text,
  voicemail_secs integer,
  text_due_at timestamptz,          -- quiet hours: the first text waits until then
  texted_at timestamptz,
  skipped text,                     -- why no text went out (blocked, opted out, texted recently …)
  test boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists call_logs_company_idx on public.call_logs(company_id, created_at desc);
create index if not exists call_logs_due_idx on public.call_logs(text_due_at) where texted_at is null and skipped is null;
alter table public.call_logs enable row level security;
drop policy if exists "call logs read" on public.call_logs;
create policy "call logs read" on public.call_logs for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select on public.call_logs to authenticated;

-- numbers the text-back never texts (your crew, suppliers, family)
create table if not exists public.sms_blocklist (
  company_id uuid not null references public.companies(id) on delete cascade,
  phone10 text not null,
  label text not null default '',
  created_at timestamptz not null default now(),
  primary key (company_id, phone10)
);
alter table public.sms_blocklist enable row level security;
drop policy if exists "sms blocklist read" on public.sms_blocklist;
create policy "sms blocklist read" on public.sms_blocklist for select using (company_id = public.my_company_id());
drop policy if exists "sms blocklist write" on public.sms_blocklist;
create policy "sms blocklist write" on public.sms_blocklist for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.sms_blocklist to authenticated;

-- where each AI conversation has got to (one per phone number)
create table if not exists public.sms_ai (
  company_id uuid not null references public.companies(id) on delete cascade,
  phone10 text not null,
  phone text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  stage text not null default 'new',  -- new, asked_service, asked_timing, sent_link, booked, needs_call, declined, handoff
  answers jsonb not null default '{}'::jsonb, -- { service, service_label, timing, name }
  ai_on boolean not null default true,
  turns integer not null default 0,
  urgent boolean not null default false,
  needs_call boolean not null default false,
  link_token text,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, phone10)
);
alter table public.sms_ai enable row level security;
drop policy if exists "sms ai read" on public.sms_ai;
create policy "sms ai read" on public.sms_ai for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select on public.sms_ai to authenticated;

-- someone on the team texts in a conversation → the AI steps back
create or replace function public.sms_ai_handoff() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.direction = 'out' and not coalesce(new.ai, false) and new.sent_by is not null then
    update sms_ai set ai_on = false, stage = case when stage in ('booked', 'declined') then stage else 'handoff' end, updated_at = now()
    where company_id = new.company_id and phone10 = public.phone10(new.to_phone) and ai_on;
  end if;
  return new;
end $$;
drop trigger if exists sms_ai_handoff on public.messages;
create trigger sms_ai_handoff after insert on public.messages for each row execute function public.sms_ai_handoff();

-- "Take over" / "Let AI reply" from the Inbox
create or replace function public.sms_ai_set(p_phone text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'not allowed'; end if;
  update sms_ai set ai_on = p_on, stage = case when p_on and stage = 'handoff' then 'asked_service' when not p_on and stage not in ('booked', 'declined') then 'handoff' else stage end,
    turns = case when p_on then least(turns, 3) else turns end, updated_at = now()
  where company_id = public.my_company_id() and phone10 = public.phone10(p_phone);
end $$;
grant execute on function public.sms_ai_set(text, boolean) to authenticated;
-- clear the "needs a call / urgent" flags once someone's dealt with it
create or replace function public.sms_ai_clear(p_phone text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'not allowed'; end if;
  update sms_ai set urgent = false, needs_call = false, updated_at = now()
  where company_id = public.my_company_id() and phone10 = public.phone10(p_phone);
end $$;
grant execute on function public.sms_ai_clear(text) to authenticated;

-- ---------- booking links (sent by the AI texter, fill in what the caller already said) ----------
create table if not exists public.booking_links (
  token text primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  phone text not null default '',
  name text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  answers jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  used_at timestamptz
);
alter table public.booking_links enable row level security; -- no policies: only the functions below touch it


-- the booking page asks: did this link come from a missed-call text? (name, phone and service to fill in)
create or replace function public.booking_prefill(p_slug text, p_token text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('name', l.name, 'phone', l.phone, 'service', l.answers->>'service', 'timing', l.answers->>'timing')
  from booking_links l join companies c on c.id = l.company_id
  where l.token = p_token and lower(c.booking_slug) = lower(trim(p_slug)) and l.expires_at > now()
$$;
grant execute on function public.booking_prefill(text, text) to anon, authenticated;

-- someone booked online: if they came from a missed-call conversation, it's done, and their texts belong to the new client
create or replace function public.jobs_booked_from_text() returns trigger language plpgsql security definer set search_path = public as $$
declare
  p text;
begin
  if not coalesce(new.booked_online, false) or new.customer_id is null then return new; end if;
  select public.phone10(phone) into p from customers where id = new.customer_id;
  if coalesce(p, '') = '' or length(p) < 10 then return new; end if;
  update sms_ai set stage = 'booked', ai_on = false, customer_id = new.customer_id, updated_at = now()
  where company_id = new.company_id and phone10 = p and stage <> 'booked';
  if found then
    update messages set customer_id = new.customer_id where company_id = new.company_id and customer_id is null
      and public.phone10(case when direction = 'in' then from_phone else to_phone end) = p;
    update booking_links set used_at = now(), customer_id = new.customer_id where company_id = new.company_id and public.phone10(phone) = p and used_at is null;
  end if;
  return new;
end $$;
drop trigger if exists jobs_booked_from_text on public.jobs;
create trigger jobs_booked_from_text after insert on public.jobs for each row execute function public.jobs_booked_from_text();

-- ---------- the Inbox shows missed calls and where the AI got to ----------
drop function if exists public.sms_inbox(text);
create or replace function public.sms_inbox(p_q text default null)
returns table (
  thread_key text, customer_id uuid, phone text, name text, sms_consent text,
  last_body text, last_direction text, last_status text, last_by text, last_at timestamptz,
  unread integer, needs_reply boolean, archived boolean,
  missed_at timestamptz, ai_on boolean, ai_stage text, urgent boolean, needs_call boolean
) language sql stable security invoker set search_path = public as $$
  with m as (
    select x.*, coalesce(x.customer_id::text, 'p:' || public.phone10(case when x.direction = 'in' then x.from_phone else x.to_phone end)) as k,
           case when x.direction = 'in' then x.from_phone else x.to_phone end as other
    from messages x
    where x.company_id = public.my_company_id()
  ),
  last as (
    select distinct on (k) k, customer_id, other, body, direction, status, sent_by_name, created_at
    from m order by k, created_at desc
  ),
  counts as (
    select k, count(*) filter (where direction = 'in' and read_at is null)::int as unread from m group by k
  ),
  hits as (
    select distinct k from m where p_q is not null and length(trim(p_q)) > 0 and m.body ilike '%' || trim(p_q) || '%'
  )
  select l.k, l.customer_id, coalesce(c.phone, l.other), c.name, coalesce(c.sms_consent, 'unknown'),
         l.body, l.direction, l.status, l.sent_by_name, l.created_at,
         coalesce(n.unread, 0), l.direction = 'in', coalesce(t.archived_at >= l.created_at, false),
         (select max(cl.created_at) from call_logs cl where cl.company_id = public.my_company_id() and public.phone10(cl.from_phone) = public.phone10(l.other)),
         a.ai_on, a.stage, coalesce(a.urgent, false), coalesce(a.needs_call, false)
  from last l
  left join customers c on c.id = l.customer_id
  left join counts n on n.k = l.k
  left join sms_threads t on t.company_id = public.my_company_id() and t.thread_key = l.k
  left join sms_ai a on a.company_id = public.my_company_id() and a.phone10 = public.phone10(l.other)
  where p_q is null or length(trim(p_q)) = 0
     or l.k in (select k from hits)
     or c.name ilike '%' || trim(p_q) || '%'
     or (length(regexp_replace(p_q, '\D', '', 'g')) >= 3 and public.phone10(coalesce(c.phone, l.other)) like '%' || regexp_replace(p_q, '\D', '', 'g') || '%')
  order by l.created_at desc
  limit 300
$$;
grant execute on function public.sms_inbox(text) to authenticated;

notify pgrst, 'reload schema';
