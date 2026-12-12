-- 061: Design studio "Find driveway & lawn" counts toward the daily AI limit.
-- design_ai_uses: one row each time the AI is asked to outline a property (no picture is saved for it).
-- design_renders_today(): renders + outline requests in the last 24 hours. Safe to run more than once.

create table if not exists public.design_ai_uses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  design_id uuid references public.designs(id) on delete set null,
  kind text not null default 'find_areas',
  model text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists design_ai_uses_company_day_idx on public.design_ai_uses(company_id, created_at desc);
alter table public.design_ai_uses enable row level security;

drop policy if exists "design ai uses read" on public.design_ai_uses;
create policy "design ai uses read" on public.design_ai_uses for select
  using (company_id = public.my_company_id());
drop policy if exists "design ai uses add" on public.design_ai_uses;
create policy "design ai uses add" on public.design_ai_uses for insert
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));

grant select, insert on public.design_ai_uses to authenticated;

-- the AI limit: renders and outline requests together
create or replace function public.design_renders_today() returns integer
language sql stable security definer set search_path = public as $$
  select (select count(*) from design_renders where company_id = public.my_company_id() and created_at > now() - interval '24 hours')::int
       + (select count(*) from design_ai_uses where company_id = public.my_company_id() and created_at > now() - interval '24 hours')::int
$$;
grant execute on function public.design_renders_today() to authenticated;
