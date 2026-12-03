-- Live map: where punched-in crew are, and map coordinates for jobs.
-- Run after 009_links.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Crew locations: ONE row per person, latest position only (no history).
-- Only written while someone is punched in; deleted when they punch out.
-- ---------------------------------------------------------------------------
create table if not exists public.crew_locations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy double precision,
  heading double precision,
  speed double precision,
  updated_at timestamptz not null default now()
);
create index if not exists crew_locations_company_idx on public.crew_locations(company_id);
alter table public.crew_locations enable row level security;

-- You can see your own row; owners and managers can see their company's crew.
drop policy if exists "crew locations read" on public.crew_locations;
create policy "crew locations read" on public.crew_locations for select
  using (
    user_id = auth.uid()
    or (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  );

-- You can only write (and clear) your own position, in your own company.
drop policy if exists "crew locations insert own" on public.crew_locations;
create policy "crew locations insert own" on public.crew_locations for insert
  with check (user_id = auth.uid() and company_id = public.my_company_id());
drop policy if exists "crew locations update own" on public.crew_locations;
create policy "crew locations update own" on public.crew_locations for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and company_id = public.my_company_id());
drop policy if exists "crew locations delete own" on public.crew_locations;
create policy "crew locations delete own" on public.crew_locations for delete
  using (user_id = auth.uid());

grant select, insert, update, delete on public.crew_locations to authenticated;

-- Live updates on the map (Supabase Realtime still applies the rules above).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'crew_locations'
  ) then
    alter publication supabase_realtime add table public.crew_locations;
  end if;
exception when undefined_object then
  raise notice 'No supabase_realtime publication found: turn on Realtime for crew_locations in the dashboard.';
end $$;

-- ---------------------------------------------------------------------------
-- Jobs get map coordinates. Filled from the linked door-to-door pin when there
-- is one; otherwise the app looks the address up once and saves it here.
-- ---------------------------------------------------------------------------
alter table public.jobs add column if not exists lat double precision;
alter table public.jobs add column if not exists lng double precision;

update public.jobs j
   set lat = p.lat, lng = p.lng
  from public.pins p
 where j.pin_id = p.id and j.lat is null;
