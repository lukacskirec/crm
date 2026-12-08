-- 039: Payroll prep. Time clock (clock in/out, breaks, time on each job), timesheets with an edit log and
-- approvals, pay rates, and paid pay periods. Crewly gets hours and gross pay ready; the payroll service
-- (Wagepoint, QuickBooks Payroll) does deductions, remittances, T4s and direct deposit.
-- Safe to run more than once. Run after 038.
--
-- Who sees what:
--  - everyone reads their own time entries; owners/managers read the whole company's
--  - nobody writes time entries directly: clocking goes through clock_event(), fixes through the
--    edit_/add_/delete_time_entry functions (owners/managers only, every change logged)
--  - pay rates, approvals, pay periods and the edit log: owners/managers only. Crew never get pay amounts,
--    except their own wage through my_pay() when the owner turns that on.

-- ---------- time entries: one row per stretch of work or break ----------
create table if not exists public.time_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'work' check (kind in ('work', 'break')),
  job_id uuid references public.jobs(id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz,
  start_lat double precision, start_lng double precision, start_acc real,
  end_lat double precision, end_lng double precision, end_acc real,
  source text not null default 'clock' check (source in ('clock', 'manual', 'edited')),
  note text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint time_entries_order check (ended_at is null or ended_at >= started_at)
);
create index if not exists time_entries_company_idx on public.time_entries(company_id, started_at);
create index if not exists time_entries_user_idx on public.time_entries(user_id, started_at);
create unique index if not exists time_entries_one_open on public.time_entries(user_id) where ended_at is null;

-- every clock tap, so a tap saved offline and sent twice only counts once
create table if not exists public.time_clock_events (
  client_id text primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  at timestamptz not null,
  job_id uuid,
  lat double precision, lng double precision, acc real,
  received_at timestamptz not null default now()
);

-- ---------- pay ----------
create table if not exists public.pay_rates (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  pay_type text not null default 'hourly' check (pay_type in ('hourly', 'salary')),
  hourly_wage numeric(10, 2) not null default 0 check (hourly_wage >= 0),
  salary_per_period numeric(12, 2) not null default 0 check (salary_per_period >= 0),
  job_rates jsonb not null default '{}'::jsonb,       -- {"Sprinkler install": 28}: a different rate for a type of job
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

create table if not exists public.timesheet_approvals (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  approved_at timestamptz not null default now(),
  approved_by uuid references auth.users(id) on delete set null,
  primary key (company_id, user_id, period_start)
);

create table if not exists public.pay_periods (
  company_id uuid not null references public.companies(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  paid_at timestamptz,
  paid_by uuid references auth.users(id) on delete set null,
  totals jsonb not null default '{}'::jsonb,          -- the numbers at the moment it was marked paid
  primary key (company_id, period_start)
);

create table if not exists public.timesheet_edits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  entry_id uuid,
  worker_id uuid references auth.users(id) on delete cascade,
  edited_by uuid references auth.users(id) on delete set null,
  edited_at timestamptz not null default now(),
  action text not null check (action in ('edit', 'add', 'delete')),
  before jsonb,
  after jsonb,
  reason text not null default ''
);
create index if not exists timesheet_edits_company_idx on public.timesheet_edits(company_id, edited_at);

-- payroll settings: {period, anchor, ot_after, ot_mult, vacation_pct, gps, near_m, show_pay, tz, week_start}
alter table public.company_settings add column if not exists payroll jsonb not null default '{}'::jsonb;

-- time clock hours land on the job's labour automatically
alter table public.labour_entries add column if not exists time_entry_id uuid references public.time_entries(id) on delete cascade;
create unique index if not exists labour_time_entry_idx on public.labour_entries(time_entry_id) where time_entry_id is not null;

-- ---------- access ----------
alter table public.time_entries enable row level security;
alter table public.time_clock_events enable row level security;
alter table public.pay_rates enable row level security;
alter table public.timesheet_approvals enable row level security;
alter table public.pay_periods enable row level security;
alter table public.timesheet_edits enable row level security;

drop policy if exists "time entries read" on public.time_entries;
create policy "time entries read" on public.time_entries for select
  using (company_id = public.my_company_id() and (user_id = auth.uid() or public.my_role() in ('owner', 'manager')));
revoke insert, update, delete on public.time_entries from authenticated, anon;
grant select on public.time_entries to authenticated;

revoke all on public.time_clock_events from authenticated, anon;

drop policy if exists "pay rates managers" on public.pay_rates;
create policy "pay rates managers" on public.pay_rates for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.pay_rates to authenticated;

drop policy if exists "approvals read" on public.timesheet_approvals;
create policy "approvals read" on public.timesheet_approvals for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
drop policy if exists "approvals add" on public.timesheet_approvals;
create policy "approvals add" on public.timesheet_approvals for insert
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
-- unlocking an approved timesheet: owners only
drop policy if exists "approvals unlock" on public.timesheet_approvals;
create policy "approvals unlock" on public.timesheet_approvals for delete
  using (company_id = public.my_company_id() and public.my_role() = 'owner');
revoke update on public.timesheet_approvals from authenticated;
grant select, insert, delete on public.timesheet_approvals to authenticated;

drop policy if exists "pay periods managers" on public.pay_periods;
create policy "pay periods managers" on public.pay_periods for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.pay_periods to authenticated;

drop policy if exists "timesheet edits read" on public.timesheet_edits;
create policy "timesheet edits read" on public.timesheet_edits for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
revoke insert, update, delete on public.timesheet_edits from authenticated, anon;
grant select on public.timesheet_edits to authenticated;

-- ---------- helpers ----------
create or replace function public.payroll_setting(p_company uuid, p_key text, p_default text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select payroll ->> p_key from company_settings where company_id = p_company), p_default);
$$;

create or replace function public.company_tz(p_company uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare tz text := public.payroll_setting(p_company, 'tz', 'America/Toronto');
begin
  perform now() at time zone tz;
  return tz;
exception when others then return 'America/Toronto';
end $$;

-- is this moment inside an approved (locked) timesheet for this person?
create or replace function public.time_locked(p_company uuid, p_user uuid, p_at timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from timesheet_approvals a
    where a.company_id = p_company and a.user_id = p_user
      and (p_at at time zone public.company_tz(p_company))::date between a.period_start and a.period_end);
$$;

create or replace function public.metres_between(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(b_lat - a_lat) / 2), 2) + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2)));
$$;

-- what the clock and "My hours" need on the phone: pay period rules, GPS, reminders (no pay amounts)
create or replace function public.clock_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select payroll from company_settings where company_id = public.my_company_id()), '{}'::jsonb)
    || jsonb_build_object(
      'gps', public.payroll_setting(public.my_company_id(), 'gps', 'off'),
      'near_m', coalesce(public.payroll_setting(public.my_company_id(), 'near_m', '300')::int, 300),
      'show_pay', coalesce(public.payroll_setting(public.my_company_id(), 'show_pay', 'false')::boolean, false),
      'tz', public.company_tz(public.my_company_id()));
$$;

-- a person's own wage, only when the owner lets crew see their pay
create or replace function public.my_pay()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when coalesce(public.payroll_setting(public.my_company_id(), 'show_pay', 'false')::boolean, false)
              or public.my_role() in ('owner', 'manager')
    then (select jsonb_build_object('pay_type', pay_type, 'hourly_wage', hourly_wage, 'job_rates', job_rates)
            from pay_rates where company_id = public.my_company_id() and user_id = auth.uid())
    else null end;
$$;

-- ---------- labour on jobs follows the time clock ----------
create or replace function public.sync_time_labour()
returns trigger language plpgsql security definer set search_path = public as $$
declare e time_entries; hrs numeric; rate numeric; who text; fin boolean;
begin
  if tg_op = 'DELETE' then return old; end if;  -- the labour row goes with it (on delete cascade)
  e := new;
  delete from labour_entries l where l.time_entry_id = e.id
    and not exists (select 1 from job_profit p where p.job_id = l.job_id and p.finalized_at is not null);
  if e.kind <> 'work' or e.job_id is null or e.ended_at is null then return new; end if;
  select exists (select 1 from job_profit p where p.job_id = e.job_id and p.finalized_at is not null) into fin;
  if fin or exists (select 1 from labour_entries where time_entry_id = e.id) then return new; end if;
  hrs := round(extract(epoch from (e.ended_at - e.started_at)) / 3600.0, 2);
  if hrs < 0.01 then return new; end if;
  if hrs > 24 then hrs := 24; end if;
  select hourly_cost into rate from employee_rates where company_id = e.company_id and user_id = e.user_id;
  select full_name into who from profiles where id = e.user_id;
  insert into labour_entries (company_id, job_id, user_id, worker_name, work_date, hours, rate, source, note, created_by, time_entry_id)
  values (e.company_id, e.job_id, e.user_id, coalesce(who, ''), (e.started_at at time zone public.company_tz(e.company_id))::date,
          hrs, coalesce(rate, 0), 'timeclock', 'Time clock', e.user_id, e.id);
  return new;
end $$;
drop trigger if exists time_entries_labour on public.time_entries;
create trigger time_entries_labour after insert or update on public.time_entries
  for each row execute function public.sync_time_labour();

-- ---------- the clock ----------
-- p_kind: in | job (switch job; p_job null = not on a job) | break | resume | out
-- p_at: when it happened on the phone (taps saved offline arrive later); p_client_id: makes resends harmless
create or replace function public.clock_event(p_kind text, p_at timestamptz default null, p_job uuid default null,
  p_lat double precision default null, p_lng double precision default null, p_acc real default null, p_client_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); cid uuid := public.my_company_id(); at timestamptz := coalesce(p_at, now());
  o time_entries; last_job uuid; gps text; near int; j record; d double precision; inserted int;
begin
  if uid is null or cid is null then raise exception 'Not signed in to a company'; end if;
  if p_kind not in ('in', 'job', 'break', 'resume', 'out') then raise exception 'Unknown clock action'; end if;
  if at > now() + interval '5 minutes' then at := now(); end if;
  if at < now() - interval '72 hours' then raise exception 'That clock tap is more than 3 days old. Ask your manager to add the time.'; end if;
  if p_job is not null and not exists (select 1 from jobs where id = p_job and company_id = cid) then
    raise exception 'That job is not in your company';
  end if;

  if p_client_id is not null then
    insert into time_clock_events (client_id, company_id, user_id, kind, at, job_id, lat, lng, acc)
      values (p_client_id, cid, uid, p_kind, at, p_job, p_lat, p_lng, p_acc) on conflict (client_id) do nothing;
    get diagnostics inserted = row_count;
    if inserted = 0 then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  end if;

  if public.time_locked(cid, uid, at) then
    raise exception 'That day is on an approved timesheet. Ask your manager to change it.';
  end if;

  -- "must be near the job": checked when clocking in or starting a job that has a map pin
  gps := public.payroll_setting(cid, 'gps', 'off');
  near := coalesce(public.payroll_setting(cid, 'near_m', '300')::int, 300);
  if gps = 'near' and p_kind in ('in', 'job') then
    for j in select lat, lng from jobs
      where company_id = cid and lat is not null and lng is not null
        and (id = p_job or (p_job is null and p_kind = 'in' and uid = any(crew_ids)
             and scheduled_on <= (at at time zone public.company_tz(cid))::date
             and coalesce(end_on, scheduled_on) >= (at at time zone public.company_tz(cid))::date))
    loop
      if p_lat is null or p_lng is null then
        raise exception 'Turn on location to clock in here. Your company asks for it.';
      end if;
      d := public.metres_between(p_lat, p_lng, j.lat, j.lng);
      if d <= near then exit; end if;
      if p_job is not null then
        raise exception 'You''re about % m from the job. Get within % m to start it.', round(d), near;
      end if;
      d := -1;  -- not near this one; keep looking at today's other jobs
    end loop;
    if d = -1 then raise exception 'You''re not near any of today''s jobs. Get within % m of one to clock in.', near; end if;
  end if;

  select * into o from time_entries where user_id = uid and ended_at is null for update;

  if p_kind = 'in' then
    if found then
      if o.kind = 'break' then p_kind := 'resume'; else return jsonb_build_object('ok', true, 'already', true); end if;
    else
      insert into time_entries (company_id, user_id, kind, job_id, started_at, start_lat, start_lng, start_acc, source, created_by)
        values (cid, uid, 'work', p_job, at, p_lat, p_lng, p_acc, 'clock', uid);
      insert into time_punches (company_id, user_id, kind, at) values (cid, uid, 'in', at);
      return jsonb_build_object('ok', true);
    end if;
  end if;

  if not found then
    if p_kind = 'out' then return jsonb_build_object('ok', true, 'already', true); end if;
    raise exception 'You''re not clocked in.';
  end if;
  if at < o.started_at then at := o.started_at; end if;

  if p_kind = 'job' then
    if o.kind = 'work' and o.job_id is not distinct from p_job then return jsonb_build_object('ok', true, 'already', true); end if;
    if o.kind = 'work' and at - o.started_at < interval '1 minute' then
      update time_entries set job_id = p_job, updated_at = now() where id = o.id;  -- switched straight away: same stretch
      return jsonb_build_object('ok', true);
    end if;
    update time_entries set ended_at = at, updated_at = now() where id = o.id;
    insert into time_entries (company_id, user_id, kind, job_id, started_at, start_lat, start_lng, start_acc, source, created_by)
      values (cid, uid, 'work', p_job, at, p_lat, p_lng, p_acc, 'clock', uid);
    if o.kind = 'break' then insert into time_punches (company_id, user_id, kind, at) values (cid, uid, 'lunch_end', at); end if;
  elsif p_kind = 'break' then
    if o.kind = 'break' then return jsonb_build_object('ok', true, 'already', true); end if;
    update time_entries set ended_at = at, end_lat = p_lat, end_lng = p_lng, end_acc = p_acc, updated_at = now() where id = o.id;
    insert into time_entries (company_id, user_id, kind, started_at, source, created_by) values (cid, uid, 'break', at, 'clock', uid);
    insert into time_punches (company_id, user_id, kind, at) values (cid, uid, 'lunch_start', at);
  elsif p_kind = 'resume' then
    if o.kind = 'work' then return jsonb_build_object('ok', true, 'already', true); end if;
    select job_id into last_job from time_entries where user_id = uid and kind = 'work' and started_at <= o.started_at
      order by started_at desc limit 1;
    update time_entries set ended_at = at, updated_at = now() where id = o.id;
    insert into time_entries (company_id, user_id, kind, job_id, started_at, start_lat, start_lng, start_acc, source, created_by)
      values (cid, uid, 'work', coalesce(p_job, last_job), at, p_lat, p_lng, p_acc, 'clock', uid);
    insert into time_punches (company_id, user_id, kind, at) values (cid, uid, 'lunch_end', at);
  elsif p_kind = 'out' then
    update time_entries set ended_at = at, end_lat = p_lat, end_lng = p_lng, end_acc = p_acc, updated_at = now() where id = o.id;
    insert into time_punches (company_id, user_id, kind, at) values (cid, uid, 'out', at);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- fixing timesheets (owners/managers; every change is logged) ----------
create or replace function public.check_time_entry(p_company uuid, p_user uuid, p_id uuid, p_start timestamptz, p_end timestamptz)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_start is null then raise exception 'Add a start time'; end if;
  if p_end is not null and p_end < p_start then raise exception 'The end is before the start'; end if;
  if p_end is not null and p_end - p_start > interval '24 hours' then raise exception 'One entry can''t be longer than 24 hours'; end if;
  if p_start > now() + interval '5 minutes' then raise exception 'That time is in the future'; end if;
  if public.time_locked(p_company, p_user, p_start) or (p_end is not null and public.time_locked(p_company, p_user, p_end)) then
    raise exception 'That day is on an approved timesheet. An owner can unlock it first.';
  end if;
  if exists (select 1 from time_entries t where t.user_id = p_user and t.id is distinct from p_id
      and tstzrange(t.started_at, coalesce(t.ended_at, 'infinity'::timestamptz), '[)')
          && tstzrange(p_start, coalesce(p_end, 'infinity'::timestamptz), '[)')) then
    raise exception 'That overlaps another entry for this person';
  end if;
end $$;

create or replace function public.edit_time_entry(p_id uuid, p_start timestamptz, p_end timestamptz, p_job uuid,
  p_kind text default 'work', p_note text default '', p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare o time_entries; cid uuid := public.my_company_id();
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can change timesheets'; end if;
  select * into o from time_entries where id = p_id and company_id = cid for update;
  if not found then raise exception 'That entry is gone'; end if;
  if p_kind not in ('work', 'break') then raise exception 'Unknown entry type'; end if;
  if p_job is not null and not exists (select 1 from jobs where id = p_job and company_id = cid) then raise exception 'Unknown job'; end if;
  if public.time_locked(cid, o.user_id, o.started_at) then raise exception 'That day is on an approved timesheet. An owner can unlock it first.'; end if;
  perform public.check_time_entry(cid, o.user_id, p_id, p_start, p_end);
  update time_entries set started_at = p_start, ended_at = p_end, job_id = case when p_kind = 'work' then p_job end, kind = p_kind,
    note = coalesce(p_note, ''), source = case when source = 'manual' then 'manual' else 'edited' end, updated_at = now()
    where id = p_id;
  insert into timesheet_edits (company_id, entry_id, worker_id, edited_by, action, before, after, reason)
    values (cid, p_id, o.user_id, auth.uid(), 'edit',
      jsonb_build_object('started_at', o.started_at, 'ended_at', o.ended_at, 'job_id', o.job_id, 'kind', o.kind, 'note', o.note),
      jsonb_build_object('started_at', p_start, 'ended_at', p_end, 'job_id', p_job, 'kind', p_kind, 'note', p_note), coalesce(p_reason, ''));
end $$;

create or replace function public.add_time_entry(p_user uuid, p_start timestamptz, p_end timestamptz, p_job uuid,
  p_kind text default 'work', p_note text default '', p_reason text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid := public.my_company_id(); nid uuid;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can change timesheets'; end if;
  if not exists (select 1 from profiles where id = p_user and company_id = cid) then raise exception 'That person isn''t on your team'; end if;
  if p_end is null then raise exception 'Add an end time'; end if;
  if p_kind not in ('work', 'break') then raise exception 'Unknown entry type'; end if;
  if p_job is not null and not exists (select 1 from jobs where id = p_job and company_id = cid) then raise exception 'Unknown job'; end if;
  perform public.check_time_entry(cid, p_user, null, p_start, p_end);
  insert into time_entries (company_id, user_id, kind, job_id, started_at, ended_at, source, note, created_by)
    values (cid, p_user, p_kind, case when p_kind = 'work' then p_job end, p_start, p_end, 'manual', coalesce(p_note, ''), auth.uid())
    returning id into nid;
  insert into timesheet_edits (company_id, entry_id, worker_id, edited_by, action, after, reason)
    values (cid, nid, p_user, auth.uid(), 'add',
      jsonb_build_object('started_at', p_start, 'ended_at', p_end, 'job_id', p_job, 'kind', p_kind, 'note', p_note), coalesce(p_reason, ''));
  return nid;
end $$;

create or replace function public.delete_time_entry(p_id uuid, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare o time_entries; cid uuid := public.my_company_id();
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can change timesheets'; end if;
  select * into o from time_entries where id = p_id and company_id = cid for update;
  if not found then return; end if;
  if public.time_locked(cid, o.user_id, o.started_at) then raise exception 'That day is on an approved timesheet. An owner can unlock it first.'; end if;
  delete from time_entries where id = p_id;
  insert into timesheet_edits (company_id, entry_id, worker_id, edited_by, action, before, reason)
    values (cid, p_id, o.user_id, auth.uid(), 'delete',
      jsonb_build_object('started_at', o.started_at, 'ended_at', o.ended_at, 'job_id', o.job_id, 'kind', o.kind, 'note', o.note), coalesce(p_reason, ''));
end $$;

grant execute on function public.clock_event(text, timestamptz, uuid, double precision, double precision, real, text) to authenticated;
grant execute on function public.clock_settings() to authenticated;
grant execute on function public.my_pay() to authenticated;
grant execute on function public.edit_time_entry(uuid, timestamptz, timestamptz, uuid, text, text, text) to authenticated;
grant execute on function public.add_time_entry(uuid, timestamptz, timestamptz, uuid, text, text, text) to authenticated;
grant execute on function public.delete_time_entry(uuid, text) to authenticated;
revoke execute on function public.sync_time_labour() from public, authenticated, anon;
revoke execute on function public.check_time_entry(uuid, uuid, uuid, timestamptz, timestamptz) from public, anon;
revoke execute on function public.payroll_setting(uuid, text, text) from public, anon;
revoke execute on function public.time_locked(uuid, uuid, timestamptz) from public, anon;

do $$ begin alter publication supabase_realtime add table public.time_entries;
exception when duplicate_object then null; when undefined_object then null; end $$;
