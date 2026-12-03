-- Profit: expenses and a saved summary for every finished year.
-- Run after 003_dashboard.sql. Safe to run more than once.

-- Money going out
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  amount numeric(12, 2) not null check (amount > 0),
  category text not null default 'other'
    check (category in ('fuel', 'materials', 'equipment', 'labour', 'insurance', 'other')),
  description text default '',
  spent_on date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists expenses_company_date_idx on public.expenses(company_id, spent_on);

-- Final totals for each finished year. Nothing is ever deleted; this is a snapshot
-- saved the first time an owner or manager opens the dashboard in a new year.
create table if not exists public.year_summaries (
  company_id uuid not null references public.companies(id) on delete cascade,
  year int not null check (year between 2000 and 2200),
  revenue numeric(14, 2) not null default 0,
  expenses numeric(14, 2) not null default 0,
  profit numeric(14, 2) not null default 0,
  saved_at timestamptz not null default now(),
  primary key (company_id, year)
);

alter table public.expenses enable row level security;
alter table public.year_summaries enable row level security;

-- Owners and managers in the same company only.
drop policy if exists "expenses all" on public.expenses;
create policy "expenses all" on public.expenses for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));

drop policy if exists "year summaries all" on public.year_summaries;
create policy "year summaries all" on public.year_summaries for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
