-- 049: Holiday lighting module. One row per client per season: install and takedown dates
-- (linked to jobs on the calendar), house measurements, the client's lights in storage, and price.
-- Safe to run more than once.
create table if not exists public.holiday_lights (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  customer_id uuid references public.customers(id) on delete cascade,
  season int not null,                               -- the year the lights go up (2026 = 2026–27 season)
  status text not null default 'planned' check (status in ('planned', 'installed', 'taken_down', 'cancelled')),
  install_on date,
  takedown_on date,
  install_job_id uuid references public.jobs(id) on delete set null,
  takedown_job_id uuid references public.jobs(id) on delete set null,
  price numeric(12, 2),
  measure jsonb not null default '{}'::jsonb,        -- { roofline_ft, trees, bushes, windows, stakes, clips, notes }
  storage jsonb not null default '{}'::jsonb,        -- { stored, bin, shelf, strands, colors, notes }
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists holiday_lights_client_season on public.holiday_lights(company_id, customer_id, season);
create index if not exists holiday_lights_company_season on public.holiday_lights(company_id, season);
alter table public.holiday_lights enable row level security;
drop policy if exists "holiday lights read" on public.holiday_lights;
create policy "holiday lights read" on public.holiday_lights for select using (company_id = public.my_company_id());
drop policy if exists "holiday lights write" on public.holiday_lights;
create policy "holiday lights write" on public.holiday_lights for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select, insert, update, delete on public.holiday_lights to authenticated;
notify pgrst, 'reload schema';
