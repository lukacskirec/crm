-- Clients area: properties (with photos), new job/invoice statuses, invoice line items,
-- payments, and the "celebration sounds" setting. Run after 010_live_map.sql.
-- Safe to run more than once.
--
-- STATUS NAMES (stored value → what the app shows)
--   quotes:   draft → Drafts · sent → Sent / Awaiting approval (opened by the client) ·
--             accepted → Approved · declined → Declined
--             ("accepted" is kept as the stored name because the client approval link and
--              door-to-door booking already use it; the app shows it as "Approved".)
--   jobs:     approved (from an approved quote, not scheduled yet) · unscheduled · scheduled ·
--             in_progress · done → Completed · on_hold · cancelled (hidden, kept for old rows)
--   invoices: draft · sent · partially_paid · paid · overdue · void (hidden)
--             "Overdue" is worked out automatically: past the due date and not fully paid.

-- ---------------------------------------------------------------------------
-- Statuses
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  -- drop the old status checks on jobs and invoices, whatever they were named
  for r in
    select conrelid::regclass as tbl, conname from pg_constraint
    where contype = 'c' and conrelid in ('public.jobs'::regclass, 'public.invoices'::regclass)
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end $$;

alter table public.jobs add constraint jobs_status_check
  check (status in ('approved', 'unscheduled', 'scheduled', 'in_progress', 'done', 'on_hold', 'cancelled'));
alter table public.invoices add constraint invoices_status_check
  check (status in ('draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void'));

-- Jobs don't need a date until they're scheduled.
alter table public.jobs alter column scheduled_on drop not null;

-- ---------------------------------------------------------------------------
-- Clients and properties
-- ---------------------------------------------------------------------------
alter table public.customers add column if not exists company text default '';

create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  label text default '',
  address text not null default '',
  property_type text not null default 'residential' check (property_type in ('residential', 'commercial')),
  lot_size text default '',
  lawn_sqft integer check (lawn_sqft is null or lawn_sqft >= 0),
  access_notes text default '',
  pets text default '',
  has_irrigation boolean not null default false,
  irrigation_zones integer check (irrigation_zones is null or irrigation_zones >= 0),
  controller_location text default '',
  notes text default '',
  photos text[] not null default '{}',
  lat double precision,
  lng double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists properties_customer_idx on public.properties(customer_id);
alter table public.properties enable row level security;
drop policy if exists "properties read" on public.properties;
create policy "properties read" on public.properties for select
  using (company_id = public.my_company_id());
drop policy if exists "properties write" on public.properties;
create policy "properties write" on public.properties for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));

alter table public.quotes add column if not exists property_id uuid references public.properties(id) on delete set null;
alter table public.jobs add column if not exists property_id uuid references public.properties(id) on delete set null;
alter table public.jobs add column if not exists items jsonb not null default '[]';

-- Property photos: private storage bucket, one folder per company.
insert into storage.buckets (id, name, public)
values ('property-photos', 'property-photos', false)
on conflict (id) do nothing;

drop policy if exists "property photos read" on storage.objects;
create policy "property photos read" on storage.objects for select to authenticated
  using (bucket_id = 'property-photos' and (storage.foldername(name))[1] = public.my_company_id()::text);
drop policy if exists "property photos add" on storage.objects;
create policy "property photos add" on storage.objects for insert to authenticated
  with check (bucket_id = 'property-photos' and (storage.foldername(name))[1] = public.my_company_id()::text
              and public.my_role() in ('owner', 'manager', 'rep'));
drop policy if exists "property photos remove" on storage.objects;
create policy "property photos remove" on storage.objects for delete to authenticated
  using (bucket_id = 'property-photos' and (storage.foldername(name))[1] = public.my_company_id()::text
         and public.my_role() in ('owner', 'manager', 'rep'));

-- ---------------------------------------------------------------------------
-- Invoices: line items, links, numbers
-- ---------------------------------------------------------------------------
alter table public.invoices add column if not exists customer_id uuid references public.customers(id) on delete set null;
alter table public.invoices add column if not exists job_id uuid references public.jobs(id) on delete set null;
alter table public.invoices add column if not exists property_id uuid references public.properties(id) on delete set null;
alter table public.invoices add column if not exists phone text default '';
alter table public.invoices add column if not exists email text default '';
alter table public.invoices add column if not exists address text default '';
alter table public.invoices add column if not exists items jsonb not null default '[]';
alter table public.invoices add column if not exists subtotal numeric(12, 2) not null default 0;
alter table public.invoices add column if not exists tax_rate numeric(6, 4) not null default 0.13;
alter table public.invoices add column if not exists tax numeric(12, 2) not null default 0;
alter table public.invoices add column if not exists notes text default '';
alter table public.invoices add column if not exists sent_at timestamptz;
alter table public.invoices add column if not exists number bigint generated by default as identity;

-- ---------------------------------------------------------------------------
-- Payments (owners and managers, like invoices)
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  amount numeric(12, 2) not null check (amount > 0),
  paid_on date not null default current_date,
  method text not null default 'etransfer' check (method in ('cash', 'etransfer', 'cheque', 'card', 'other')),
  note text default '',
  created_at timestamptz not null default now()
);
create index if not exists payments_invoice_idx on public.payments(invoice_id);
alter table public.payments enable row level security;
drop policy if exists "payments all" on public.payments;
create policy "payments all" on public.payments for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));

-- Keep each invoice's amount paid and status in step with its payments.
create or replace function public.sync_invoice_payments()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  inv_id uuid := coalesce(new.invoice_id, old.invoice_id);
  paid numeric(12, 2);
  last_paid date;
begin
  select coalesce(sum(amount), 0), max(paid_on) into paid, last_paid from payments where invoice_id = inv_id;
  update invoices set
    amount_paid = paid,
    status = case
      when status in ('draft', 'void') and paid = 0 then status
      when paid >= total and total > 0 then 'paid'
      when paid > 0 then 'partially_paid'
      when status in ('paid', 'partially_paid') then 'sent'
      else status
    end,
    paid_at = case when paid >= total and total > 0 then coalesce(last_paid::timestamptz, now()) else null end,
    updated_at = now()
  where id = inv_id;
  return null;
end $$;

drop trigger if exists payments_sync on public.payments;
create trigger payments_sync after insert or update or delete on public.payments
  for each row execute function public.sync_invoice_payments();

-- ---------------------------------------------------------------------------
-- Settings: celebration sounds (on by default)
-- ---------------------------------------------------------------------------
alter table public.user_settings add column if not exists celebration_sounds boolean not null default true;

-- ---------------------------------------------------------------------------
-- Live updates for quote approvals (the celebration)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'quotes'
  ) then
    alter publication supabase_realtime add table public.quotes;
  end if;
exception when undefined_object then
  raise notice 'No supabase_realtime publication found: turn on Realtime for quotes in the dashboard.';
end $$;

grant select, insert, update, delete on public.properties, public.payments to authenticated;
grant execute on function public.sync_invoice_payments() to authenticated;
