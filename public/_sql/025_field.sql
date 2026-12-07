-- 025: before/after photos on jobs and crew checklists. Safe to run more than once.

-- ---------- job photos ----------
-- Files go in the quote-media bucket at <company>/jobs/<job id>/<file>, so a photo can be added to a
-- past-projects gallery without copying it. Paths are random; only your team can upload or delete.
create table if not exists public.job_photos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  path text not null,
  kind text not null default 'after' check (kind in ('before', 'during', 'after')),
  caption text not null default '',
  taken_by uuid references auth.users(id) on delete set null default auth.uid(),
  taken_by_name text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists job_photos_job_idx on public.job_photos(job_id, created_at);
alter table public.job_photos enable row level security;

-- on the job: owners, managers and sales reps, or anyone in the job's crew
create or replace function public.on_job(p_job uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from jobs j where j.id = p_job and j.company_id = public.my_company_id()
      and (public.my_role() in ('owner', 'manager', 'rep') or auth.uid() = any (coalesce(j.crew_ids, '{}')))
  )
$$;

drop policy if exists "job photos read" on public.job_photos;
create policy "job photos read" on public.job_photos for select using (company_id = public.my_company_id());
drop policy if exists "job photos add" on public.job_photos;
create policy "job photos add" on public.job_photos for insert
  with check (company_id = public.my_company_id() and taken_by = auth.uid() and public.on_job(job_id));
drop policy if exists "job photos change" on public.job_photos;
create policy "job photos change" on public.job_photos for update
  using (company_id = public.my_company_id() and (taken_by = auth.uid() or public.my_role() in ('owner', 'manager')))
  with check (company_id = public.my_company_id());
drop policy if exists "job photos remove" on public.job_photos;
create policy "job photos remove" on public.job_photos for delete
  using (company_id = public.my_company_id() and (taken_by = auth.uid() or public.my_role() in ('owner', 'manager')));

-- crew can upload into the folder of a job they're on
drop policy if exists "job photo files add" on storage.objects;
create policy "job photo files add" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'quote-media'
    and (storage.foldername(name))[1] = public.my_company_id()::text
    and (storage.foldername(name))[2] = 'jobs'
    and (storage.foldername(name))[3] ~ '^[0-9a-f-]{36}$'
    and public.on_job(((storage.foldername(name))[3])::uuid)
  );

-- ---------- checklists ----------
-- The list for each kind of work lives in company_settings.field.checklists (Settings → Job checklists).
-- Per job: extra items a manager adds, and what's been ticked (by whom, when).
alter table public.jobs add column if not exists checklist_extra text[] not null default '{}';
alter table public.jobs add column if not exists checklist_done jsonb not null default '{}'::jsonb;
alter table public.company_settings add column if not exists field jsonb not null default '{}'::jsonb;

-- Crew can't edit jobs, so ticking goes through this: only for someone on the job.
create or replace function public.tick_job_check(p_job uuid, p_item text, p_done boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  who text;
  out jsonb;
begin
  if not public.on_job(p_job) then raise exception 'Not on this job'; end if;
  if p_item is null or length(trim(p_item)) = 0 or length(p_item) > 200 then raise exception 'Bad item'; end if;
  select coalesce(nullif(full_name, ''), 'Teammate') into who from profiles where id = auth.uid();
  update jobs set checklist_done = case when p_done
      then checklist_done || jsonb_build_object(p_item, jsonb_build_object('by', who, 'at', now()))
      else checklist_done - p_item end
    where id = p_job
    returning checklist_done into out;
  return out;
end $$;
grant execute on function public.tick_job_check(uuid, text, boolean) to authenticated;
grant execute on function public.on_job(uuid) to authenticated;
