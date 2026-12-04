-- 024: mileage log (personal vehicles used for work). Safe to run more than once.
-- Employees log their own trips; the rate is set by the database from Settings → Finances
-- (CRA 2026: 73¢/km for each person's first 5,000 km in the year, 67¢ after), so nobody can type their own rate.
-- Company trucks: don't log mileage, their fuel is already an expense.

create table if not exists public.mileage_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null default auth.uid(),
  worker_name text not null default '',
  job_id uuid references public.jobs(id) on delete set null,
  trip_date date not null default current_date,
  km numeric(8, 1) not null check (km > 0 and km <= 2000),
  rate numeric(6, 3) not null default 0,
  from_place text not null default '',
  to_place text not null default '',
  note text not null default '',
  reimbursed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mileage_company_date_idx on public.mileage_entries(company_id, trip_date);
create index if not exists mileage_job_idx on public.mileage_entries(job_id);
alter table public.mileage_entries enable row level security;

drop policy if exists "mileage managers" on public.mileage_entries;
create policy "mileage managers" on public.mileage_entries for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
drop policy if exists "mileage own read" on public.mileage_entries;
create policy "mileage own read" on public.mileage_entries for select
  using (company_id = public.my_company_id() and user_id = auth.uid());
drop policy if exists "mileage own add" on public.mileage_entries;
create policy "mileage own add" on public.mileage_entries for insert
  with check (company_id = public.my_company_id() and user_id = auth.uid() and reimbursed_at is null);
-- employees can fix or remove their own trip until it's been paid back
drop policy if exists "mileage own change" on public.mileage_entries;
create policy "mileage own change" on public.mileage_entries for update
  using (company_id = public.my_company_id() and user_id = auth.uid() and reimbursed_at is null)
  with check (company_id = public.my_company_id() and user_id = auth.uid() and reimbursed_at is null);
drop policy if exists "mileage own delete" on public.mileage_entries;
create policy "mileage own delete" on public.mileage_entries for delete
  using (company_id = public.my_company_id() and user_id = auth.uid() and reimbursed_at is null);

-- the rate: tiered by how far this person has driven for work this calendar year
create or replace function public.mileage_rate() returns trigger language plpgsql security definer set search_path = public as $$
declare
  f jsonb;
  r1 numeric;
  r2 numeric;
  done numeric;
begin
  if tg_op = 'UPDATE' and new.km = old.km and new.trip_date = old.trip_date and new.user_id is not distinct from old.user_id then
    new.rate := old.rate;
    return new;
  end if;
  select finance into f from company_settings where company_id = new.company_id;
  r1 := coalesce((f->>'kmRate1')::numeric, 0.73);
  r2 := coalesce((f->>'kmRate2')::numeric, 0.67);
  select coalesce(sum(km), 0) into done from mileage_entries
    where company_id = new.company_id and user_id is not distinct from new.user_id
      and date_trunc('year', trip_date) = date_trunc('year', new.trip_date) and id <> new.id;
  -- blended rate when this trip crosses the 5,000 km line
  new.rate := round(((least(new.km, greatest(0, 5000 - done)) * r1) + (greatest(0, new.km - greatest(0, 5000 - done)) * r2)) / new.km, 3);
  if public.my_role() not in ('owner', 'manager') then
    new.reimbursed_at := case when tg_op = 'UPDATE' then old.reimbursed_at else null end;
  end if;
  return new;
end $$;
drop trigger if exists mileage_rate on public.mileage_entries;
create trigger mileage_rate before insert or update on public.mileage_entries for each row execute function public.mileage_rate();
