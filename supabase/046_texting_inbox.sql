-- 046: Texting Inbox. Every conversation in one list, texts from unknown numbers, archive, mark unread,
-- and texts sent from your own phone kept in the thread. Safe to run more than once. Needs 014_texting.sql.

-- last 10 digits of a phone number (how numbers are matched everywhere in Crewly)
create or replace function public.phone10(p text) returns text language sql immutable as $$
  select right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10)
$$;

-- archived conversations: hidden until a newer text comes in. thread_key = client id, or 'p:' + 10 digits for unknown numbers
create table if not exists public.sms_threads (
  company_id uuid not null references public.companies(id) on delete cascade,
  thread_key text not null,
  archived_at timestamptz,
  primary key (company_id, thread_key)
);
alter table public.sms_threads enable row level security;
drop policy if exists "sms threads read" on public.sms_threads;
create policy "sms threads read" on public.sms_threads for select using (company_id = public.my_company_id());
grant select on public.sms_threads to authenticated;

create index if not exists messages_company_created_idx on public.messages(company_id, created_at desc);

-- one row per conversation, newest first. Runs as the signed-in person, so the messages rules decide
-- what they see (crew: only clients on their jobs today).
create or replace function public.sms_inbox(p_q text default null)
returns table (
  thread_key text, customer_id uuid, phone text, name text, sms_consent text,
  last_body text, last_direction text, last_status text, last_by text, last_at timestamptz,
  unread integer, needs_reply boolean, archived boolean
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
         coalesce(n.unread, 0), l.direction = 'in', coalesce(t.archived_at >= l.created_at, false)
  from last l
  left join customers c on c.id = l.customer_id
  left join counts n on n.k = l.k
  left join sms_threads t on t.company_id = public.my_company_id() and t.thread_key = l.k
  where p_q is null or length(trim(p_q)) = 0
     or l.k in (select k from hits)
     or c.name ilike '%' || trim(p_q) || '%'
     or (length(regexp_replace(p_q, '\D', '', 'g')) >= 3 and public.phone10(coalesce(c.phone, l.other)) like '%' || regexp_replace(p_q, '\D', '', 'g') || '%')
  order by l.created_at desc
  limit 300
$$;
grant execute on function public.sms_inbox(text) to authenticated;

-- may this person act on this conversation?
create or replace function public.sms_thread_allowed(p_key text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_company_id() is null then return false; end if;
  if public.my_role() in ('owner', 'manager', 'rep') then return true; end if;
  if p_key like 'p:%' then return false; end if;
  return public.can_text_customer(p_key::uuid);
end $$;

-- mark a conversation read (every incoming text) or unread (its newest incoming text)
create or replace function public.sms_thread_mark(p_key text, p_read boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare
  c uuid := public.my_company_id();
  last_id uuid;
begin
  if not public.sms_thread_allowed(p_key) then raise exception 'not allowed'; end if;
  if p_read then
    update messages set read_at = now()
    where company_id = c and direction = 'in' and read_at is null
      and (case when p_key like 'p:%' then customer_id is null and public.phone10(from_phone) = substr(p_key, 3) else customer_id = p_key::uuid end);
  else
    select id into last_id from messages
    where company_id = c and direction = 'in'
      and (case when p_key like 'p:%' then customer_id is null and public.phone10(from_phone) = substr(p_key, 3) else customer_id = p_key::uuid end)
    order by created_at desc limit 1;
    if last_id is not null then update messages set read_at = null where id = last_id; end if;
  end if;
end $$;

-- archive (hide until they text again) or bring back
create or replace function public.sms_thread_archive(p_key text, p_on boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.sms_thread_allowed(p_key) then raise exception 'not allowed'; end if;
  insert into sms_threads (company_id, thread_key, archived_at) values (public.my_company_id(), p_key, case when p_on then now() end)
  on conflict (company_id, thread_key) do update set archived_at = excluded.archived_at;
end $$;

-- texts from an unknown number belong to this client from now on (and the number is added to them)
create or replace function public.sms_link_number(p_phone text, p_customer uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  c customers;
  d text := public.phone10(p_phone);
  n integer;
  lastword text;
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'not allowed'; end if;
  if length(d) < 10 then raise exception 'That phone number looks too short'; end if;
  select * into c from customers where id = p_customer and company_id = public.my_company_id();
  if not found then raise exception 'Client not found'; end if;
  update messages set customer_id = c.id
  where company_id = c.company_id and customer_id is null
    and public.phone10(case when direction = 'in' then from_phone else to_phone end) = d;
  get diagnostics n = row_count;
  -- keep the number on the client so their next text finds them
  if public.phone10(c.phone) <> d and not exists (
    select 1 from jsonb_array_elements(coalesce(c.extra_phones, '[]'::jsonb)) x where public.phone10(x->>'value') = d) then
    if coalesce(c.phone, '') = '' then
      update customers set phone = p_phone where id = c.id;
    else
      update customers set extra_phones = coalesce(extra_phones, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('label', 'Mobile', 'value', p_phone)) where id = c.id;
    end if;
  end if;
  -- if their last STOP/START came from that number, keep their text consent in step
  select upper(regexp_replace(body, '[^A-Za-z]', '', 'g')) into lastword from messages
  where customer_id = c.id and direction = 'in'
    and upper(regexp_replace(body, '[^A-Za-z]', '', 'g')) in ('STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'REVOKE', 'START', 'UNSTOP', 'YES', 'OPTIN')
  order by created_at desc limit 1;
  if lastword is not null then
    update customers set
      sms_consent = case when lastword in ('START', 'UNSTOP', 'YES', 'OPTIN') then 'yes' else 'no' end,
      sms_consent_how = case when lastword in ('START', 'UNSTOP', 'YES', 'OPTIN') then 'start' else 'stop' end,
      sms_consent_at = now()
    where id = c.id;
  end if;
  delete from sms_threads where company_id = c.company_id and thread_key = 'p:' || d;
  return n;
end $$;

-- a text sent from someone's own phone (Messages app) while Twilio isn't connected: keep it in the thread
create or replace function public.log_phone_text(p_customer uuid, p_body text, p_to text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c customers;
  id uuid;
  nm text;
begin
  if not public.can_text_customer(p_customer) then raise exception 'not allowed'; end if;
  select * into c from customers where customers.id = p_customer;
  if c.sms_consent = 'no' then raise exception 'This client opted out of texts (STOP).'; end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Nothing to send'; end if;
  select full_name into nm from profiles where profiles.id = auth.uid();
  insert into messages (company_id, customer_id, direction, body, to_phone, from_phone, status, sent_by, sent_by_name, read_at)
  values (c.company_id, c.id, 'out', left(p_body, 1600), coalesce(nullif(p_to, ''), c.phone, ''), '', 'from_phone', auth.uid(), coalesce(nm, ''), now())
  returning messages.id into id;
  return id;
end $$;

grant execute on function public.phone10(text), public.sms_thread_allowed(text), public.sms_thread_mark(text, boolean),
  public.sms_thread_archive(text, boolean), public.sms_link_number(text, uuid), public.log_phone_text(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
