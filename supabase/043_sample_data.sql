-- 043: "Try it with sample data" for new accounts. Rows marked is_sample can be cleared in one tap.
-- Safe to run more than once.
alter table public.customers add column if not exists is_sample boolean not null default false;
alter table public.pins add column if not exists is_sample boolean not null default false;
alter table public.quotes add column if not exists is_sample boolean not null default false;
alter table public.jobs add column if not exists is_sample boolean not null default false;
alter table public.invoices add column if not exists is_sample boolean not null default false;
alter table public.expenses add column if not exists is_sample boolean not null default false;
notify pgrst, 'reload schema';
