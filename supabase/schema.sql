-- CRM database setup. Paste this whole file into Supabase → SQL Editor → Run.
-- Safe to run more than once.

-- Companies: one row per business using the CRM
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  services text[] not null default '{}',
  team_size text,
  features text[] not null default '{}',
  owner_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Profiles: one row per user, says which company they belong to
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  full_name text,
  role text not null default 'owner', -- owner | manager | rep | crew
  created_at timestamptz not null default now()
);

-- Door-to-door pins
create table if not exists public.pins (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  lng double precision not null,
  lat double precision not null,
  address text,
  status text not null,
  name text default '',
  phone text default '',
  notes text default '',
  callback_at text default '',
  history jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pins_company_idx on public.pins(company_id);

-- Which company is the logged-in user in?
create or replace function public.my_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from public.profiles where id = auth.uid()
$$;

-- Onboarding: create a company and make the caller its owner
create or replace function public.create_company(
  p_name text, p_services text[], p_team_size text, p_features text[], p_full_name text
) returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Not logged in'; end if;
  insert into companies(name, services, team_size, features, owner_id)
    values (p_name, p_services, p_team_size, p_features, auth.uid())
    returning id into new_id;
  insert into profiles(id, company_id, full_name, role)
    values (auth.uid(), new_id, p_full_name, 'owner')
    on conflict (id) do update set company_id = new_id, full_name = excluded.full_name, role = 'owner';
  return new_id;
end $$;

-- Row level security: every company only ever sees its own data
alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.pins enable row level security;

drop policy if exists "company read" on public.companies;
create policy "company read" on public.companies for select using (id = public.my_company_id());
drop policy if exists "company update" on public.companies;
create policy "company update" on public.companies for update using (id = public.my_company_id() and owner_id = auth.uid());

drop policy if exists "profile read" on public.profiles;
create policy "profile read" on public.profiles for select using (id = auth.uid() or company_id = public.my_company_id());
drop policy if exists "profile update self" on public.profiles;
create policy "profile update self" on public.profiles for update using (id = auth.uid());

drop policy if exists "pins all" on public.pins;
create policy "pins all" on public.pins for all
  using (company_id = public.my_company_id())
  with check (company_id = public.my_company_id());

-- Live updates so the whole team sees new pins instantly
do $$ begin
  alter publication supabase_realtime add table public.pins;
exception when duplicate_object then null; end $$;
