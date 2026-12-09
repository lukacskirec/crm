-- 044: Territories drawn on the door-to-door map and assigned to reps. Safe to run more than once.
create table if not exists public.territories (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  name text not null default 'Territory',
  color text not null default '#3b82f6',
  rep_id uuid references auth.users(id) on delete set null,
  points jsonb not null default '[]'::jsonb,   -- [[lng, lat], ...]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists territories_company_idx on public.territories(company_id);
alter table public.territories enable row level security;
drop policy if exists "territories read" on public.territories;
create policy "territories read" on public.territories for select using (company_id = public.my_company_id());
drop policy if exists "territories write" on public.territories;
create policy "territories write" on public.territories for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.territories to authenticated;
notify pgrst, 'reload schema';
