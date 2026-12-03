-- More detail on each door-to-door pin. Safe to run more than once.
alter table public.pins add column if not exists email text default '';
alter table public.pins add column if not exists price numeric(12, 2);
alter table public.pins add column if not exists service text default '';
alter table public.pins add column if not exists scheduled_at text default '';
