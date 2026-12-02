-- Dashboard: quotes, invoices and each person's dashboard layout.
-- Run after schema.sql and 002_team.sql. Safe to run more than once.

-- What role does the logged-in user have? (owner | manager | rep | crew)
create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

-- Quotes sent to customers
create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  pin_id uuid references public.pins(id) on delete set null,
  client_name text not null default '',
  address text default '',
  title text default '',
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'accepted', 'declined')),
  total numeric(12, 2) not null default 0 check (total >= 0),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists quotes_company_idx on public.quotes(company_id);

-- Invoices
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  quote_id uuid references public.quotes(id) on delete set null,
  client_name text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'overdue', 'paid', 'void')),
  total numeric(12, 2) not null default 0 check (total >= 0),
  amount_paid numeric(12, 2) not null default 0 check (amount_paid >= 0),
  issued_at timestamptz,
  due_date date,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists invoices_company_idx on public.invoices(company_id);

-- Each person's dashboard layout (which widgets, what size, what order)
create table if not exists public.dashboard_layouts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  layout jsonb not null default '[]',
  updated_at timestamptz not null default now()
);

alter table public.quotes enable row level security;
alter table public.invoices enable row level security;
alter table public.dashboard_layouts enable row level security;

-- Quotes: owners, managers and sales reps in the company. Crew don't see prices.
drop policy if exists "quotes all" on public.quotes;
create policy "quotes all" on public.quotes for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));

-- Invoices: owners and managers only.
drop policy if exists "invoices all" on public.invoices;
create policy "invoices all" on public.invoices for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));

-- Layouts: you only ever read and write your own.
drop policy if exists "layout own" on public.dashboard_layouts;
create policy "layout own" on public.dashboard_layouts for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
