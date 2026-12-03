-- Link door-to-door pins to quotes, and remember where a quote came from. Safe to run more than once.
alter table public.pins add column if not exists quote_id uuid references public.quotes(id) on delete set null;
alter table public.quotes add column if not exists source text not null default 'manual';
