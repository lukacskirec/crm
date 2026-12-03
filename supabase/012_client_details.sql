-- 012_client_details.sql — extra phones/emails and "how did they hear about us" on clients.
-- Safe to run more than once.

alter table public.customers add column if not exists extra_phones jsonb not null default '[]'::jsonb;
alter table public.customers add column if not exists extra_emails jsonb not null default '[]'::jsonb;
alter table public.customers add column if not exists lead_source text not null default '';
alter table public.customers add column if not exists lead_source_detail text not null default '';

-- extra_phones / extra_emails look like: [{"label": "Work", "value": "905-555-0100"}]
do $$ begin
  alter table public.customers add constraint customers_extra_phones_array check (jsonb_typeof(extra_phones) = 'array');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.customers add constraint customers_extra_emails_array check (jsonb_typeof(extra_emails) = 'array');
exception when duplicate_object then null; end $$;

create index if not exists customers_lead_source_idx on public.customers(company_id, lead_source);

-- Client notes: a running list of dated notes on each client (Notes tab).
create table if not exists public.client_notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null default auth.uid(),
  author_name text not null default '',
  body text not null check (length(trim(body)) > 0),
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists client_notes_customer_idx on public.client_notes(customer_id, created_at desc);
alter table public.client_notes enable row level security;

-- everyone in the company can read; owners, managers and reps can add;
-- you can change or delete your own notes, and owners/managers can change or delete any
drop policy if exists "client notes read" on public.client_notes;
create policy "client notes read" on public.client_notes for select
  using (company_id = public.my_company_id());
drop policy if exists "client notes add" on public.client_notes;
create policy "client notes add" on public.client_notes for insert
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep')
              and author_id = auth.uid());
drop policy if exists "client notes change" on public.client_notes;
create policy "client notes change" on public.client_notes for update
  using (company_id = public.my_company_id() and (author_id = auth.uid() or public.my_role() in ('owner', 'manager')))
  with check (company_id = public.my_company_id());
drop policy if exists "client notes delete" on public.client_notes;
create policy "client notes delete" on public.client_notes for delete
  using (company_id = public.my_company_id() and (author_id = auth.uid() or public.my_role() in ('owner', 'manager')));
grant select, insert, update, delete on public.client_notes to authenticated;
