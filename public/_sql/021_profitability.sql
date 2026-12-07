-- 021_profitability.sql — job profitability: staff cost rates, labour on jobs, recurring overhead,
-- salesperson commissions, estimates vs actuals, and finalizing a job's numbers.
-- Everything here is owners/managers only. Safe to run more than once. Run after 020_expenses.sql.

-- what each team member costs per hour (wage + burden). Owners/managers only.
create table if not exists public.employee_rates (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  hourly_cost numeric(10, 2) not null default 0 check (hourly_cost >= 0),
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

-- labour on a job: hours × cost rate (from the time clock or typed in)
create table if not exists public.labour_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  worker_name text not null default '',
  work_date date not null default current_date,
  hours numeric(8, 2) not null check (hours > 0 and hours <= 24),
  rate numeric(10, 2) not null default 0 check (rate >= 0),
  source text not null default 'manual' check (source in ('manual', 'timeclock')),
  note text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists labour_job_idx on public.labour_entries(job_id);
create index if not exists labour_date_idx on public.labour_entries(company_id, work_date);

-- recurring overhead: truck payments, insurance, rent, software, equipment financing…
create table if not exists public.overhead_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  category text not null default 'other' check (category in ('vehicle', 'insurance', 'rent', 'software', 'equipment', 'phone', 'office', 'other')),
  amount numeric(12, 2) not null check (amount >= 0),
  frequency text not null default 'monthly' check (frequency in ('weekly', 'monthly', 'yearly')),
  starts_on date not null default current_date,
  ends_on date,
  created_at timestamptz not null default now()
);

-- commission per salesperson: % of revenue, gross profit, or job profit before commission
create table if not exists public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  salesperson_id uuid references auth.users(id) on delete cascade,
  salesperson_name text not null default '',
  basis text not null default 'revenue' check (basis in ('revenue', 'gross_profit', 'profit_before_commission')),
  percent numeric(6, 3) not null check (percent >= 0 and percent <= 100),
  created_at timestamptz not null default now()
);

-- per job: cost estimate, and the locked-in numbers once finalized
create table if not exists public.job_profit (
  job_id uuid primary key references public.jobs(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  estimate jsonb not null default '{}'::jsonb,      -- {materials, labour, subcontractors, equipment, other}
  finalized_at timestamptz,
  finalized_by uuid references auth.users(id) on delete set null,
  snapshot jsonb,                                   -- every number at the moment it was finalized
  commission numeric(12, 2),
  commission_to text not null default '',
  updated_at timestamptz not null default now()
);

-- how overhead is shared out to jobs: hours | days | revenue
alter table public.company_settings add column if not exists finance jsonb not null default '{"method": "days"}'::jsonb;

do $$
declare t text;
begin
  foreach t in array array['employee_rates', 'labour_entries', 'overhead_items', 'commission_rules', 'job_profit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s managers" on public.%I', t, t);
    execute format('create policy "%s managers" on public.%I for all
      using (company_id = public.my_company_id() and public.my_role() in (''owner'', ''manager''))
      with check (company_id = public.my_company_id() and public.my_role() in (''owner'', ''manager''))', t, t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- overhead payments recorded as expenses point at their recurring item, so they aren't counted twice
do $$ begin
  alter table public.expenses add constraint expenses_overhead_item_fk foreign key (overhead_item_id) references public.overhead_items(id) on delete set null;
exception when duplicate_object then null; end $$;

-- the finance settings live in company_settings, which everyone can read: only owners/managers can change them (017)

do $$ begin alter publication supabase_realtime add table public.labour_entries;
exception when duplicate_object then null; when undefined_object then null; end $$;
