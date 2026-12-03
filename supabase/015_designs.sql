-- 015_designs.sql — sprinkler layouts drawn on a property photo or satellite view.
-- Safe to run more than once. Run after 014_texting.sql.
-- Photos go in the existing private "property-photos" bucket, under <company id>/designs/,
-- so the same company-only storage rules from 011_clients.sql apply.

create table if not exists public.designs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete cascade,
  property_id uuid references public.properties(id) on delete set null,
  name text not null default 'Sprinkler layout',
  base jsonb not null default '{}'::jsonb,     -- {source:'photo', path, w, h} or {source:'satellite', lng, lat, zoom, w, h, ftPerPx}
  data jsonb not null default '{}'::jsonb,     -- {zones, heads, parts, pipes}
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists designs_customer_idx on public.designs(customer_id, updated_at desc);
alter table public.designs enable row level security;

drop policy if exists "designs read" on public.designs;
create policy "designs read" on public.designs for select
  using (company_id = public.my_company_id());
drop policy if exists "designs write" on public.designs;
create policy "designs write" on public.designs for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select, insert, update, delete on public.designs to authenticated;
