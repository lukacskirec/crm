-- 014_texting.sql — two-way texting with clients (Twilio), text consent, quick replies.
-- Safe to run more than once. Run after 013_tags_rebook.sql.
-- Texts are sent and received by the sms-send / sms-webhook Edge Functions (see docs/TEXTING_SETUP.md);
-- the app itself never writes to the messages table directly.

-- text consent on each client (Canada's anti-spam law, CASL)
alter table public.customers add column if not exists sms_consent text not null default 'unknown';
alter table public.customers add column if not exists sms_consent_at timestamptz;
alter table public.customers add column if not exists sms_consent_how text not null default '';
alter table public.customers add column if not exists sms_intro_sent boolean not null default false;
do $$ begin
  alter table public.customers add constraint customers_sms_consent_check check (sms_consent in ('yes', 'no', 'unknown'));
exception when duplicate_object then null; end $$;

-- every text sent or received
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  direction text not null check (direction in ('out', 'in')),
  body text not null default '',
  to_phone text not null default '',
  from_phone text not null default '',
  status text not null default 'queued',   -- queued, sent, delivered, failed, undelivered, received
  error text not null default '',
  twilio_sid text unique,
  sent_by uuid references auth.users(id) on delete set null,
  sent_by_name text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists messages_customer_idx on public.messages(customer_id, created_at);
create index if not exists messages_unread_idx on public.messages(company_id) where direction = 'in' and read_at is null;
alter table public.messages enable row level security;

-- the Twilio number(s) each company texts from, so incoming texts find the right company
create table if not exists public.sms_numbers (
  phone text primary key,                  -- E.164, e.g. +19055550100
  company_id uuid not null references public.companies(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.sms_numbers enable row level security;
drop policy if exists "sms numbers read" on public.sms_numbers;
create policy "sms numbers read" on public.sms_numbers for select using (company_id = public.my_company_id());
drop policy if exists "sms numbers write" on public.sms_numbers;
create policy "sms numbers write" on public.sms_numbers for all
  using (company_id = public.my_company_id() and public.my_role() = 'owner')
  with check (company_id = public.my_company_id() and public.my_role() = 'owner');

-- quick replies ("On my way"...). Empty = the app shows the starter ones.
create table if not exists public.sms_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 40),
  body text not null check (length(trim(body)) between 1 and 600),
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.sms_templates enable row level security;
drop policy if exists "sms templates read" on public.sms_templates;
create policy "sms templates read" on public.sms_templates for select using (company_id = public.my_company_id());
drop policy if exists "sms templates write" on public.sms_templates;
create policy "sms templates write" on public.sms_templates for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));

-- Can the signed-in person see / text this client?
-- Owners, managers and reps: any client in their company. Crew: only clients on their jobs today.
create or replace function public.can_text_customer(p_customer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from customers c
    where c.id = p_customer and c.company_id = public.my_company_id()
      and (
        public.my_role() in ('owner', 'manager', 'rep')
        or exists (
          select 1 from jobs j
          where j.customer_id = c.id and j.scheduled_on = (now() at time zone 'America/Toronto')::date
            and auth.uid() = any (j.crew_ids)
        )
      )
  )
$$;

drop policy if exists "messages read" on public.messages;
create policy "messages read" on public.messages for select
  using (company_id = public.my_company_id()
         and (public.my_role() in ('owner', 'manager', 'rep') or (customer_id is not null and public.can_text_customer(customer_id))));
-- no insert/update/delete policies: only the Edge Functions (service role) write messages

-- mark a client's incoming texts as read
create or replace function public.mark_messages_read(p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_text_customer(p_customer) then raise exception 'not allowed'; end if;
  update messages set read_at = now()
  where customer_id = p_customer and direction = 'in' and read_at is null and company_id = public.my_company_id();
end $$;

-- record text consent (owners, managers, reps)
create or replace function public.set_sms_consent(p_customer uuid, p_consent text, p_how text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'not allowed'; end if;
  if p_consent not in ('yes', 'no', 'unknown') then raise exception 'bad consent'; end if;
  update customers set sms_consent = p_consent, sms_consent_how = coalesce(p_how, ''),
    sms_consent_at = case when p_consent = 'unknown' then null else now() end
  where id = p_customer and company_id = public.my_company_id();
end $$;

-- used by the webhook (service role): find a client by the last 10 digits of any of their phones
create or replace function public.find_customer_by_phone(p_company uuid, p_digits text) returns uuid
language sql stable security definer set search_path = public as $$
  select c.id from customers c
  where (p_company is null or c.company_id = p_company)
    and (
      right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) = right(p_digits, 10)
      or exists (
        select 1 from jsonb_array_elements(coalesce(c.extra_phones, '[]'::jsonb)) x
        where right(regexp_replace(coalesce(x->>'value', ''), '\D', '', 'g'), 10) = right(p_digits, 10)
      )
    )
  order by c.updated_at desc nulls last
  limit 1
$$;
revoke execute on function public.find_customer_by_phone(uuid, text) from public, anon, authenticated;

grant select on public.messages, public.sms_templates, public.sms_numbers to authenticated;
grant insert, update, delete on public.sms_templates, public.sms_numbers to authenticated;
grant execute on function public.can_text_customer(uuid), public.mark_messages_read(uuid), public.set_sms_consent(uuid, text, text) to authenticated;

-- live updates for the Messages tab
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;
