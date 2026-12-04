-- 027: quote follow-ups and Google review requests. Safe to run more than once.
-- Both are sent from your own phone (the app opens Messages or Mail with the text ready); these columns
-- just remember that you did, so the reminder goes away.
alter table public.quotes add column if not exists followed_up_at timestamptz;
alter table public.quotes add column if not exists follow_ups integer not null default 0;
alter table public.jobs add column if not exists review_requested_at timestamptz;
-- company_settings.sales = { "reviewLink": "https://g.page/r/...", "reviewText": "...", "followText": "...",
--                            "followAfterDays": 2, "followViewedDays": 4 }
alter table public.company_settings add column if not exists sales jsonb not null default '{}'::jsonb;

-- Crew can't edit jobs, but whoever finished a job may record that they asked for a review.
create or replace function public.mark_review_asked(p_job uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.on_job(p_job) then raise exception 'Not on this job'; end if;
  update jobs set review_requested_at = now() where id = p_job;
end $$;
grant execute on function public.mark_review_asked(uuid) to authenticated;
