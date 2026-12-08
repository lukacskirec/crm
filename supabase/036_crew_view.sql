-- 036: Crew view. Crew see the jobs they're on, with no prices anywhere, enforced in the database.
-- Safe to run more than once (re-running also picks up any job columns added since).
--
-- How: crew can no longer read the jobs table directly (it holds price and priced line items). They read
-- public.jobs_crew instead: the same columns, with money columns left empty and prices stripped from the
-- line items, and only the jobs they're on (or the whole team's when the owner allows it). The app
-- switches crew to the safe views automatically. Plans, quote starters and company settings (finance,
-- payments, quote prices) are owner/manager/office only; crew get public.company_settings_crew.

-- what the owner lets crew do (Settings → Team → Crew permissions)
alter table public.company_settings add column if not exists crew jsonb not null default '{}'::jsonb;

create or replace function public.crew_setting(p_key text, p_default boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (s.crew->>p_key)::boolean from company_settings s where s.company_id = public.my_company_id()), p_default)
$$;
grant execute on function public.crew_setting(text, boolean) to authenticated;

-- may this signed-in person see this job? (crew: only jobs they're on, unless "see the whole team's jobs")
create or replace function public.can_see_job(p_company uuid, p_crew uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select p_company = public.my_company_id()
    and (public.my_role() <> 'crew' or auth.uid() = any(coalesce(p_crew, '{}')) or public.crew_setting('all_jobs', false))
$$;
grant execute on function public.can_see_job(uuid, uuid[]) to authenticated;

-- line items without money: keep what to do (description, qty, unit, details…), drop every price/cost field
create or replace function public.strip_prices(p_items jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(it - 'price' - 'unit_price' - 'cost' - 'unit_cost' - 'total' - 'amount' - 'margin' - 'markup' - 'line_total'), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) it
$$;

-- jobs_crew: every jobs column, money columns empty. Built from the live column list.
do $$
declare cols text;
begin
  select string_agg(
    case
      when column_name = 'items' then 'public.strip_prices(j.items) as items'
      when column_name ~ '(^|_)(price|cost|costs|total|subtotal|tax|amount|profit|revenue|budget|deposit|margin|commission)(_|$)'
        then format('null::%s as %I', case when data_type = 'USER-DEFINED' then udt_name else data_type end, column_name)
      else format('j.%I', column_name)
    end, ', ' order by ordinal_position)
  into cols
  from information_schema.columns where table_schema = 'public' and table_name = 'jobs';
  execute 'drop view if exists public.jobs_crew';
  execute format('create view public.jobs_crew with (security_barrier = true) as select %s from public.jobs j where public.can_see_job(j.company_id, j.crew_ids)', cols);
end $$;
grant select on public.jobs_crew to authenticated;

-- company_settings_crew: only what crew need (checklists, calendar messages, crew permissions)
drop view if exists public.company_settings_crew;
create view public.company_settings_crew with (security_barrier = true) as
  select s.company_id, s.field, s.calendar - 'reminders_cost' as calendar, s.crew, s.updated_at
  from public.company_settings s where s.company_id = public.my_company_id();
grant select on public.company_settings_crew to authenticated;

-- tighten reads: crew no longer read these directly
drop policy if exists "jobs read" on public.jobs;
create policy "jobs read" on public.jobs for select
  using (company_id = public.my_company_id() and public.my_role() <> 'crew');

drop policy if exists "plans read" on public.service_plans;
create policy "plans read" on public.service_plans for select
  using (company_id = public.my_company_id() and public.my_role() <> 'crew');

drop policy if exists "quote starters read" on public.quote_starters;
create policy "quote starters read" on public.quote_starters for select
  using (company_id = public.my_company_id() and public.my_role() <> 'crew');

drop policy if exists "company settings read" on public.company_settings;
create policy "company settings read" on public.company_settings for select
  using (company_id = public.my_company_id() and public.my_role() <> 'crew');

create or replace function public.crew_on_client(p_customer uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from jobs j where j.customer_id = p_customer and j.company_id = public.my_company_id() and auth.uid() = any(j.crew_ids))
$$;
grant execute on function public.crew_on_client(uuid) to authenticated;

-- clients: crew see the clients on their jobs (or all, when they can see the whole team's jobs)
drop policy if exists "customers read" on public.customers;
create policy "customers read" on public.customers for select
  using (company_id = public.my_company_id() and (
    public.my_role() <> 'crew' or public.crew_setting('all_jobs', false)
    or public.crew_on_client(customers.id)
  ));

-- crew can start a job they're on (they can already mark it done with mark_job_done)
create or replace function public.start_job(p_job uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update jobs set status = 'in_progress', updated_at = now()
   where id = p_job and company_id = public.my_company_id() and status not in ('done', 'cancelled')
     and (auth.uid() = any(crew_ids) or public.my_role() in ('owner', 'manager', 'rep'));
  if not found then raise exception 'You can only start your own jobs'; end if;
end $$;
grant execute on function public.start_job(uuid) to authenticated;
