-- 013_tags_rebook.sql — client tags, custom company tags, and when jobs were completed.
-- Safe to run more than once. Run after 012_client_details.sql.

-- tags on each client, stored by name (e.g. {"VIP","Fall closing"})
alter table public.customers add column if not exists tags text[] not null default '{}';
create index if not exists customers_tags_idx on public.customers using gin (tags);

-- extra tags a company adds in Settings (the starter tags live in the app)
create table if not exists public.company_tags (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 30),
  color text not null default '#60a5fa',
  created_at timestamptz not null default now()
);
create unique index if not exists company_tags_name_idx on public.company_tags(company_id, lower(name));
alter table public.company_tags enable row level security;
drop policy if exists "company tags read" on public.company_tags;
create policy "company tags read" on public.company_tags for select
  using (company_id = public.my_company_id());
drop policy if exists "company tags write" on public.company_tags;
create policy "company tags write" on public.company_tags for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.company_tags to authenticated;

-- when a job was completed (for "Rebook" and the client timeline)
alter table public.jobs add column if not exists completed_at timestamptz;
update public.jobs set completed_at = coalesce(updated_at, created_at) where status = 'done' and completed_at is null;

create or replace function public.stamp_job_completed() returns trigger language plpgsql as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    new.completed_at := coalesce(new.completed_at, now());
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists jobs_completed_at on public.jobs;
create trigger jobs_completed_at before insert or update of status on public.jobs
  for each row execute function public.stamp_job_completed();
