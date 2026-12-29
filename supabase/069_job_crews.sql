-- 069: Crews on the schedule.
--  - The crews themselves (name, colour, who's on it) live in company_settings.calendar.crews, so no table is needed.
--  - Each job remembers which crew it's given to (crew_key) and its place in that crew's day (day_order).
--    crew_ids still holds the people, so crew members see their jobs exactly as before.
-- Safe to run more than once.

alter table public.jobs add column if not exists crew_key text;
alter table public.jobs add column if not exists day_order integer;
create index if not exists jobs_day_crew_idx on public.jobs(company_id, scheduled_on, crew_key);
