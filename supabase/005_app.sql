-- Settings, time clock, jobs and customers.
-- Run after 004_profit.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Personal settings: theme, pinned bottom-bar tabs, weather city
-- ---------------------------------------------------------------------------
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'default',
  bottom_tabs jsonb not null default '["dashboard","today","schedule","customers"]',
  weather_city text default '',
  updated_at timestamptz not null default now()
);
alter table public.user_settings enable row level security;
drop policy if exists "settings own" on public.user_settings;
create policy "settings own" on public.user_settings for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Time clock: punch in, lunch, punch out
-- ---------------------------------------------------------------------------
create table if not exists public.time_punches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('in', 'lunch_start', 'lunch_end', 'out')),
  at timestamptz not null default now()
);
create index if not exists time_punches_company_at_idx on public.time_punches(company_id, at);
alter table public.time_punches enable row level security;

-- Everyone in the company can see the company's punches (the app only shows
-- other people's to owners and managers).
drop policy if exists "punches read" on public.time_punches;
create policy "punches read" on public.time_punches for select
  using (company_id = public.my_company_id());
-- You can only punch for yourself, in your own company. Punches can't be edited or deleted.
drop policy if exists "punches insert own" on public.time_punches;
create policy "punches insert own" on public.time_punches for insert
  with check (user_id = auth.uid() and company_id = public.my_company_id());

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  name text not null,
  phone text default '',
  email text default '',
  address text default '',
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customers_company_idx on public.customers(company_id);
alter table public.customers enable row level security;

drop policy if exists "customers read" on public.customers;
create policy "customers read" on public.customers for select
  using (company_id = public.my_company_id());
drop policy if exists "customers write" on public.customers;
create policy "customers write" on public.customers for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));

-- ---------------------------------------------------------------------------
-- Jobs (the schedule)
-- ---------------------------------------------------------------------------
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null default '',
  address text default '',
  scheduled_on date not null,
  start_time time,
  crew_ids uuid[] not null default '{}',
  notes text default '',
  status text not null default 'scheduled'
    check (status in ('scheduled', 'in_progress', 'done', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jobs_company_date_idx on public.jobs(company_id, scheduled_on);
alter table public.jobs enable row level security;

drop policy if exists "jobs read" on public.jobs;
create policy "jobs read" on public.jobs for select
  using (company_id = public.my_company_id());
drop policy if exists "jobs write" on public.jobs;
create policy "jobs write" on public.jobs for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));

-- Crew can only mark their own jobs done (and can't change anything else).
create or replace function public.mark_job_done(p_job uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update jobs set status = 'done', updated_at = now()
   where id = p_job
     and company_id = public.my_company_id()
     and (auth.uid() = any(crew_ids) or public.my_role() in ('owner', 'manager', 'rep'));
  if not found then raise exception 'You can only mark your own jobs done'; end if;
end $$;
