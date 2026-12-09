-- 047: Online booking page + missed-call text-back with an AI texter. Safe to run more than once.
-- Needs 014_texting.sql and 046_texting_inbox.sql.

-- ---------- settings ----------
-- company_settings.booking = { on, slug, mode: "request"|"instant", intro,
--   services: [{ key, label, on, minutes, price, show_price }], days: [1..6], start: "08:00", end: "17:00",
--   notice_h: 24, ahead_d: 30, buffer_m: 30, per_day: 6 }
-- company_settings.missed = { on, first, owner, ask_service, ask_timing, quiet_start: "07:00", quiet_end: "21:00",
--   greeting, voicemail, alert_phone, area }
alter table public.company_settings add column if not exists booking jsonb not null default '{}'::jsonb;
alter table public.company_settings add column if not exists missed jsonb not null default '{}'::jsonb;
create unique index if not exists company_settings_booking_slug on public.company_settings ((lower(booking->>'slug')))
  where coalesce(booking->>'slug', '') <> '';

-- a job that came from the booking page: { online, status: "requested"|"booked", requested_on, requested_time, timing, photos, at }
alter table public.jobs add column if not exists booking jsonb;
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

create table if not exists public.booking_attempts (
  id bigserial primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  phone10 text not null default '',
  ip text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists booking_attempts_idx on public.booking_attempts(company_id, created_at desc);
alter table public.booking_attempts enable row level security;

-- ---------- the public booking page ----------
create or replace function public.booking_company(p_slug text) returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from company_settings
  where lower(booking->>'slug') = lower(trim(p_slug)) and coalesce((booking->>'on')::boolean, false) limit 1
$$;

-- what the page needs: company, services, hours, and anything the caller already told the AI texter
create or replace function public.booking_page(p_slug text, p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c uuid := public.booking_company(p_slug);
  b jsonb;
  co companies;
  l booking_links;
  pre jsonb := null;
begin
  if c is null then return null; end if;
  select booking into b from company_settings where company_id = c;
  select * into co from companies where id = c;
  if p_token is not null then
    select * into l from booking_links where token = p_token and company_id = c and expires_at > now();
    if found then pre := jsonb_build_object('name', l.name, 'phone', l.phone, 'service', l.answers->>'service', 'timing', l.answers->>'timing'); end if;
  end if;
  return jsonb_build_object(
    'company', co.name, 'folder', c,
    'intro', coalesce(b->>'intro', ''),
    'mode', coalesce(b->>'mode', 'request'),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', s->>'key', 'label', s->>'label', 'minutes', coalesce((s->>'minutes')::int, 60),
                    'price', case when coalesce((s->>'show_price')::boolean, false) then s->'price' end))
                  from jsonb_array_elements(coalesce(b->'services', '[]'::jsonb)) s where coalesce((s->>'on')::boolean, false)), '[]'::jsonb),
    'days', coalesce(b->'days', '[1,2,3,4,5,6]'::jsonb),
    'start', coalesce(b->>'start', '08:00'), 'end', coalesce(b->>'end', '17:00'),
    'notice_h', coalesce((b->>'notice_h')::int, 24), 'ahead_d', coalesce((b->>'ahead_d')::int, 30),
    'buffer_m', coalesce((b->>'buffer_m')::int, 30), 'per_day', coalesce((b->>'per_day')::int, 6),
    'today', (now() at time zone 'America/Toronto')::date, 'now', to_char(now() at time zone 'America/Toronto', 'HH24:MI'),
    'prefill', pre);
end $$;

-- busy times between two days (no client details): timed jobs, plus how many jobs each day has
create or replace function public.booking_busy(p_slug text, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', j.scheduled_on, 'start', to_char(j.start_time, 'HH24:MI'),
           'end', to_char(coalesce(j.end_time, j.start_time + interval '2 hours'), 'HH24:MI'))), '[]'::jsonb)
  from jobs j
  where j.company_id = public.booking_company(p_slug) and j.scheduled_on between p_from and least(p_to, p_from + 62)
    and j.status not in ('done', 'cancelled')
$$;

-- is this a slot the page would offer? (checked again on the server when someone books)
create or replace function public.booking_slot_ok(c uuid, p_day date, p_time time, p_minutes int) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  b jsonb;
  local_now timestamp := now() at time zone 'America/Toronto';
  buf int;
  n int;
begin
  select booking into b from company_settings where company_id = c;
  buf := coalesce((b->>'buffer_m')::int, 30);
  if p_day is null or p_time is null then return 'Pick a day and time.'; end if;
  if not (coalesce(b->'days', '[1,2,3,4,5,6]'::jsonb) @> to_jsonb(extract(dow from p_day)::int)) then return 'We don''t book that day of the week.'; end if;
  if (p_day + p_time) < local_now + make_interval(hours => coalesce((b->>'notice_h')::int, 24)) then return 'That time is too soon. Pick a later one.'; end if;
  if p_day > local_now::date + coalesce((b->>'ahead_d')::int, 30) then return 'That day is too far ahead.'; end if;
  if p_time < coalesce(b->>'start', '08:00')::time or p_time + make_interval(mins => p_minutes) > coalesce(b->>'end', '17:00')::time then return 'That time is outside our hours.'; end if;
  select count(*) into n from jobs where company_id = c and scheduled_on = p_day and status not in ('done', 'cancelled');
  if n >= coalesce((b->>'per_day')::int, 6) then return 'That day is full. Pick another.'; end if;
  if exists (select 1 from jobs j where j.company_id = c and j.scheduled_on = p_day and j.status not in ('done', 'cancelled') and j.start_time is not null
             and (p_day + p_time) < (p_day + coalesce(j.end_time, j.start_time + interval '2 hours') + make_interval(mins => buf))
             and (p_day + p_time + make_interval(mins => p_minutes + buf)) > (p_day + j.start_time)) then
    return 'Someone just took that time. Pick another.';
  end if;
  return null;
end $$;

-- book it. p_data: { service, day, time, name, phone, email, address, notes, timing, photos: [paths], website (honeypot) }
create or replace function public.book_public(p_slug text, p_token text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c uuid := public.booking_company(p_slug);
  b jsonb;
  co companies;
  svc jsonb;
  mins int;
  d date := nullif(p_data->>'day', '')::date;
  t time := nullif(p_data->>'time', '')::time;
  nm text := left(trim(coalesce(p_data->>'name', '')), 120);
  ph text := left(trim(coalesce(p_data->>'phone', '')), 40);
  p10 text := public.phone10(p_data->>'phone');
  em text := left(trim(coalesce(p_data->>'email', '')), 200);
  addr text := left(trim(coalesce(p_data->>'address', '')), 300);
  v_ip text := coalesce(split_part(current_setting('request.headers', true)::json->>'x-forwarded-for', ',', 1), '');
  why text;
  cust uuid;
  jid uuid;
  instant boolean;
  first text;
  body text;
  l booking_links;
begin
  if c is null then raise exception 'Online booking is turned off.'; end if;
  if coalesce(p_data->>'website', '') <> '' then return jsonb_build_object('ok', true); end if; -- a bot filled the hidden field
  select booking into b from company_settings where company_id = c;
  select * into co from companies where id = c;
  instant := coalesce(b->>'mode', 'request') = 'instant';
  select s into svc from jsonb_array_elements(coalesce(b->'services', '[]'::jsonb)) s
  where s->>'key' = p_data->>'service' and coalesce((s->>'on')::boolean, false) limit 1;
  if svc is null then raise exception 'Pick a service.'; end if;
  if length(nm) < 2 then raise exception 'Please add your name.'; end if;
  if length(p10) < 10 then raise exception 'Please add a mobile number we can text.'; end if;
  if length(addr) < 5 then raise exception 'Please add the address for the job.'; end if;
  -- slow down repeat bookings: 3 a day per phone, 10 a day per connection
  if (select count(*) from booking_attempts where company_id = c and phone10 = p10 and created_at > now() - interval '1 day') >= 3
     or (v_ip <> '' and (select count(*) from booking_attempts a where a.company_id = c and a.ip = v_ip and a.created_at > now() - interval '1 day') >= 10) then
    raise exception 'You''ve already sent a few requests today. We''ll be in touch, or give us a call.';
  end if;
  insert into booking_attempts (company_id, phone10, ip) values (c, p10, v_ip);
  mins := coalesce((svc->>'minutes')::int, 60);
  why := public.booking_slot_ok(c, d, t, mins);
  if why is not null then raise exception '%', why; end if;

  -- the client: match by phone, or add them
  select id into cust from customers where company_id = c and (public.phone10(phone) = p10
    or exists (select 1 from jsonb_array_elements(coalesce(extra_phones, '[]'::jsonb)) x where public.phone10(x->>'value') = p10))
  order by updated_at desc nulls last limit 1;
  if cust is null then
    insert into customers (company_id, name, phone, email, address, lead_source, lead_source_detail)
    values (c, nm, ph, em, addr, 'Online booking', case when p_token is not null then 'Missed-call text-back' else '' end)
    returning id into cust;
  else
    update customers set email = coalesce(nullif(email, ''), em), address = coalesce(nullif(address, ''), addr) where id = cust;
  end if;

  insert into jobs (company_id, customer_id, customer_name, address, service, scheduled_on, start_time, end_time, status, notes, booking)
  values (c, cust, nm, addr, svc->>'key', case when instant then d end, case when instant then t end,
          case when instant then t + make_interval(mins => mins) end, case when instant then 'scheduled' else 'unscheduled' end,
          left(coalesce(p_data->>'notes', ''), 2000),
          jsonb_build_object('online', true, 'status', case when instant then 'booked' else 'requested' end, 'requested_on', d, 'requested_time', to_char(t, 'HH24:MI'),
            'minutes', mins, 'timing', coalesce(p_data->>'timing', ''), 'photos', coalesce(p_data->'photos', '[]'::jsonb), 'at', now()))
  returning id into jid;

  -- texts from this number (e.g. the missed-call conversation) belong to this client now
  update messages set customer_id = cust where company_id = c and customer_id is null
    and public.phone10(case when direction = 'in' then from_phone else to_phone end) = p10;
  update sms_ai set stage = 'booked', ai_on = false, customer_id = cust, updated_at = now() where company_id = c and phone10 = p10;
  if p_token is not null then update booking_links set used_at = now(), customer_id = cust where token = p_token and company_id = c; end if;

  -- a request isn't on the calendar yet, so the automatic "booked" text won't go: say we got it
  if not instant then
    first := coalesce(nullif(split_part(nm, ' ', 1), ''), 'there');
    body := 'Hi ' || first || ', thanks for booking with ' || co.name || '! We got your request for ' || to_char(d, 'FMDay, FMMonth FMDD') || ' at '
            || ltrim(to_char(t, 'HH12:MI AM'), '0') || '. We''ll confirm shortly.';
    insert into message_queue (company_id, job_id, customer_id, kind, channel, to_addr, body, send_after)
    values (c, jid, cust, 'confirm', 'sms', ph, body, now());
    if em <> '' then
      insert into message_queue (company_id, job_id, customer_id, kind, channel, to_addr, subject, body, send_after)
      values (c, jid, cust, 'confirm', 'email', em, 'We got your booking request', body, now());
    end if;
  end if;
  return jsonb_build_object('ok', true, 'mode', case when instant then 'instant' else 'request' end, 'day', d, 'time', to_char(t, 'HH24:MI'));
end $$;

grant execute on function public.booking_page(text, text), public.booking_busy(text, date, date), public.book_public(text, text, jsonb) to anon, authenticated;
revoke execute on function public.booking_company(text), public.booking_slot_ok(uuid, date, time, int) from public, anon;
grant execute on function public.booking_company(text), public.booking_slot_ok(uuid, date, time, int) to authenticated;

-- photos people add on the booking page: private bucket, one folder per company, images only, 6 MB each
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('booking-uploads', 'booking-uploads', false, 6291456, array['image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create or replace function public.booking_upload_ok(p_folder text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from company_settings where company_id::text = p_folder and coalesce((booking->>'on')::boolean, false))
$$;
grant execute on function public.booking_upload_ok(text) to anon, authenticated;
drop policy if exists "booking uploads add" on storage.objects;
create policy "booking uploads add" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'booking-uploads' and public.booking_upload_ok((storage.foldername(name))[1]));
drop policy if exists "booking uploads read" on storage.objects;
create policy "booking uploads read" on storage.objects for select to authenticated
  using (bucket_id = 'booking-uploads' and (storage.foldername(name))[1] = public.my_company_id()::text);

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
