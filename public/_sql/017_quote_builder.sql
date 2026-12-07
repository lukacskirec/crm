-- 017_quote_builder.sql — the new quote builder: quote details, discounts, optional add-ons,
-- company quote settings, custom service types, and photos on line items.
-- Safe to run more than once. Run after 016_plans.sql.

-- ---------- more on each quote ----------
alter table public.quotes add column if not exists service text not null default '';
alter table public.quotes add column if not exists description text not null default '';      -- project description
alter table public.quotes add column if not exists salesperson_id uuid references auth.users(id) on delete set null;
alter table public.quotes add column if not exists salesperson_name text not null default '';
alter table public.quotes add column if not exists valid_until date;
alter table public.quotes add column if not exists currency text not null default 'CAD';
alter table public.quotes add column if not exists discount_type text not null default 'amount';  -- amount | percent
alter table public.quotes add column if not exists discount_value numeric(12, 2) not null default 0;
alter table public.quotes add column if not exists discount numeric(12, 2) not null default 0;    -- in dollars
alter table public.quotes add column if not exists deposit_type text not null default 'percent';  -- percent | amount
alter table public.quotes add column if not exists deposit_amount numeric(12, 2) not null default 0;
alter table public.quotes add column if not exists deposit numeric(12, 2) not null default 0;     -- in dollars
alter table public.quotes add column if not exists balance numeric(12, 2) not null default 0;
alter table public.quotes add column if not exists start_date date;                               -- next available start
alter table public.quotes add column if not exists approve_within_days integer;
alter table public.quotes add column if not exists columns jsonb not null default '{"details": true, "qty": true, "unit": true}'::jsonb;
do $$ begin
  alter table public.quotes add constraint quotes_currency_check check (currency in ('CAD', 'USD'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.quotes add constraint quotes_discount_type_check check (discount_type in ('amount', 'percent'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.quotes add constraint quotes_deposit_type_check check (deposit_type in ('amount', 'percent'));
exception when duplicate_object then null; end $$;

-- ---------- company quote settings (one row per company) ----------
create table if not exists public.company_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  quote jsonb not null default '{}'::jsonb,   -- {validDays, approveDays, currency, hst, depositPercent, salespeople:[names]}
  updated_at timestamptz not null default now()
);
alter table public.company_settings enable row level security;
drop policy if exists "company settings read" on public.company_settings;
create policy "company settings read" on public.company_settings for select
  using (company_id = public.my_company_id());
drop policy if exists "company settings write" on public.company_settings;
create policy "company settings write" on public.company_settings for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.company_settings to authenticated;

-- ---------- service types a company adds itself ("+ Add new service type") ----------
create table if not exists public.company_services (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 40),
  created_at timestamptz not null default now()
);
create unique index if not exists company_services_label_idx on public.company_services(company_id, lower(label));
alter table public.company_services enable row level security;
drop policy if exists "company services read" on public.company_services;
create policy "company services read" on public.company_services for select
  using (company_id = public.my_company_id());
drop policy if exists "company services add" on public.company_services;
create policy "company services add" on public.company_services for insert
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
drop policy if exists "company services remove" on public.company_services;
create policy "company services remove" on public.company_services for delete
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, delete on public.company_services to authenticated;

-- ---------- photos clients can see (line item photos; past-project galleries later) ----------
-- Public bucket: files are readable by link (so the client's quote page can show them), but
-- paths are random and only your team can upload or delete, in your company's own folder.
insert into storage.buckets (id, name, public)
values ('quote-media', 'quote-media', true)
on conflict (id) do update set public = true;
drop policy if exists "quote media add" on storage.objects;
create policy "quote media add" on storage.objects for insert to authenticated
  with check (bucket_id = 'quote-media' and (storage.foldername(name))[1] = public.my_company_id()::text
              and public.my_role() in ('owner', 'manager', 'rep'));
drop policy if exists "quote media remove" on storage.objects;
create policy "quote media remove" on storage.objects for delete to authenticated
  using (bucket_id = 'quote-media' and (storage.foldername(name))[1] = public.my_company_id()::text
         and public.my_role() in ('owner', 'manager', 'rep'));

-- ---------- the client's quote page gets the new details ----------
create or replace function public.get_public_quote(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare q quotes; c companies;
begin
  select * into q from quotes where token = p_token and status in ('sent', 'accepted', 'declined');
  if q.id is null then return null; end if;
  select * into c from companies where id = q.company_id;
  if q.viewed_at is null then update quotes set viewed_at = now() where id = q.id; end if;
  return json_build_object(
    'company', c.name, 'client_name', q.client_name, 'address', q.address, 'title', q.title,
    'items', q.items, 'subtotal', q.subtotal, 'tax_rate', q.tax_rate, 'tax', q.tax, 'total', q.total,
    'deposit_percent', q.deposit_percent, 'notes', q.notes, 'status', q.status, 'sent_at', q.sent_at,
    'signed_name', q.signed_name, 'approved_at', q.approved_at, 'created_at', q.created_at,
    'description', q.description, 'salesperson_name', q.salesperson_name, 'valid_until', q.valid_until,
    'currency', q.currency, 'discount', q.discount, 'deposit', q.deposit, 'balance', q.balance,
    'start_date', q.start_date, 'approve_within_days', q.approve_within_days, 'columns', q.columns
  );
end $$;
grant execute on function public.get_public_quote(uuid) to anon, authenticated;
