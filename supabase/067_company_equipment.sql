-- 067: Design studio "My equipment": the company's brands and models (added ones, favourites, prices, hidden,
-- renamed), shared by everyone in the company. One json column on companies. Safe to run more than once.
alter table public.companies add column if not exists equipment jsonb not null default '{}'::jsonb;
