-- 041: Goals for employees. Owners/managers set goals (e.g. "10 Google reviews → $50 bonus") that reset
-- every month, week or pay period. Progress is counted from real records (jobs done, hours, doors, quotes
-- won, review requests) or from "+1"s the employee logs and a manager approves. Reaching the target earns
-- the reward, which shows on that pay period's payroll summary.
-- Safe to run more than once. Run after 039.

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  metric text not null check (metric in ('jobs_done', 'hours', 'doors_knocked', 'doors_sold', 'quotes_won', 'reviews_asked', 'logged')),
  target numeric(10, 2) not null check (target > 0),
  reward_amount numeric(10, 2) not null default 0 check (reward_amount >= 0),
  reward_text text not null default '',
  assign jsonb not null default '{"mode": "all"}'::jsonb,   -- {mode: all | role | people, roles: [], people: []}
  repeat text not null default 'month' check (repeat in ('month', 'week', 'pay_period', 'once')),
  start_on date,
  end_on date,
  active boolean not null default true,
  leaderboard boolean not null default false,
  deleted_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists goals_company_idx on public.goals(company_id);

create table if not exists public.goal_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  goal_id uuid not null references public.goals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  note text not null default '' check (length(note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists goal_entries_goal_idx on public.goal_entries(goal_id, user_id, created_at);

create table if not exists public.goal_awards (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  goal_id uuid references public.goals(id) on delete set null,
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_name text not null default '',
  period_start date not null,
  period_end date not null,
  earned_on date not null,
  amount numeric(10, 2) not null default 0,
  reward_text text not null default '',
  revoked boolean not null default false,
  revoked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (goal_id, user_id, period_start)
);
create index if not exists goal_awards_company_idx on public.goal_awards(company_id, earned_on);

-- door knocks/sales say who did them from now on (older ones count for whoever dropped the pin)
-- (the app adds "by" to each pins.history entry)

-- ---------- helpers ----------
create or replace function public.goal_assigned(p_assign jsonb, p_user uuid, p_role text)
returns boolean language sql immutable as $$
  select case coalesce(p_assign ->> 'mode', 'all')
    when 'all' then true
    when 'role' then coalesce(p_assign -> 'roles', '[]'::jsonb) ? coalesce(p_role, '')
    when 'people' then coalesce(p_assign -> 'people', '[]'::jsonb) ? p_user::text
    else false end;
$$;

create or replace function public.goal_is_mine(p_goal uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from goals g where g.id = p_goal and g.company_id = public.my_company_id() and g.deleted_at is null
    and public.goal_assigned(g.assign, auth.uid(), public.my_role()));
$$;

-- the period a day falls in, for a goal (company time zone; pay periods follow the payroll settings)
create or replace function public.goal_period(g public.goals, p_day date, out p_from date, out p_to date)
language plpgsql stable security definer set search_path = public as $$
declare pr jsonb; per text; anchor date; len int; ws int; k int;
begin
  if g.repeat = 'once' then p_from := coalesce(g.start_on, g.created_at::date); p_to := coalesce(g.end_on, p_from + 30); return; end if;
  if g.repeat = 'month' then p_from := date_trunc('month', p_day)::date; p_to := (date_trunc('month', p_day) + interval '1 month - 1 day')::date; return; end if;
  select coalesce(payroll, '{}'::jsonb) into pr from company_settings where company_id = g.company_id;
  pr := coalesce(pr, '{}'::jsonb);
  if g.repeat = 'week' then
    ws := coalesce((pr ->> 'week_start')::int, 0);
    p_from := p_day - ((extract(dow from p_day)::int - ws + 7) % 7);
    p_to := p_from + 6; return;
  end if;
  per := coalesce(pr ->> 'period', 'biweekly');
  if per = 'monthly' then p_from := date_trunc('month', p_day)::date; p_to := (date_trunc('month', p_day) + interval '1 month - 1 day')::date; return; end if;
  if per = 'semimonthly' then
    if extract(day from p_day) <= 15 then p_from := date_trunc('month', p_day)::date; p_to := p_from + 14;
    else p_from := date_trunc('month', p_day)::date + 15; p_to := (date_trunc('month', p_day) + interval '1 month - 1 day')::date; end if;
    return;
  end if;
  anchor := coalesce((pr ->> 'anchor')::date, '2026-01-04'::date);
  len := case when per = 'weekly' then 7 else 14 end;
  k := floor((p_day - anchor)::numeric / len);
  p_from := anchor + k * len; p_to := p_from + len - 1;
end $$;

-- how much one person has done towards a goal between two days (company time zone)
create or replace function public.goal_count(g public.goals, p_user uuid, p_from date, p_to date)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare tz text := public.company_tz(g.company_id); a timestamptz; b timestamptz; n numeric := 0;
begin
  a := (p_from::timestamp) at time zone tz;
  b := ((p_to + 1)::timestamp) at time zone tz;
  if g.metric = 'jobs_done' then
    select count(*) into n from jobs where company_id = g.company_id and status = 'done' and p_user = any(crew_ids) and completed_at >= a and completed_at < b;
  elsif g.metric = 'hours' then
    select coalesce(sum(extract(epoch from (least(ended_at, b) - greatest(started_at, a))) / 3600.0), 0) into n
      from time_entries where user_id = p_user and company_id = g.company_id and kind = 'work' and ended_at is not null and ended_at > a and started_at < b;
    n := round(n, 2);
  elsif g.metric in ('doors_knocked', 'doors_sold') then
    select count(*) into n from pins p, jsonb_array_elements(p.history) h
      where p.company_id = g.company_id
        and coalesce(h ->> 'by', p.created_by::text) = p_user::text
        and (g.metric = 'doors_knocked' or h ->> 'status' = 'sold')
        and (h ->> 'at') ~ '^[0-9]+$'
        and to_timestamp((h ->> 'at')::bigint / 1000.0) >= a and to_timestamp((h ->> 'at')::bigint / 1000.0) < b;
  elsif g.metric = 'quotes_won' then
    select count(*) into n from quotes where company_id = g.company_id and salesperson_id = p_user and approved_at >= a and approved_at < b;
  elsif g.metric = 'reviews_asked' then
    select count(*) into n from jobs where company_id = g.company_id and p_user = any(crew_ids) and review_requested_at >= a and review_requested_at < b;
  elsif g.metric = 'logged' then
    select count(*) into n from goal_entries where goal_id = g.id and user_id = p_user and status = 'approved' and created_at >= a and created_at < b;
  end if;
  return coalesce(n, 0);
end $$;

-- Everything the Goals screens need for the period containing p_day. Earns rewards when a target is hit.
-- Owners/managers get everyone; others get only their own goals and their own progress (everyone's
-- counts on goals the owner set as a leaderboard).
create or replace function public.goal_board(p_day date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cid uuid := public.my_company_id(); me uuid := auth.uid(); myrole text := public.my_role();
  mgr boolean := public.my_role() in ('owner', 'manager');
  day date; g goals; per record; prof record; cnt numeric; out jsonb := '[]'::jsonb; people jsonb; aw goal_awards; pend int;
begin
  if cid is null then return '[]'::jsonb; end if;
  day := coalesce(p_day, (now() at time zone public.company_tz(cid))::date);
  for g in select * from goals where company_id = cid and deleted_at is null and (mgr or active) order by created_at loop
    if not mgr and not public.goal_assigned(g.assign, me, myrole) then continue; end if;
    select * into per from public.goal_period(g, day);
    people := '[]'::jsonb;
    for prof in select pp.id, pp.full_name, pp.role as prole from profiles pp where pp.company_id = cid order by pp.full_name loop
      if not public.goal_assigned(g.assign, prof.id, prof.prole) then continue; end if;
      if not mgr and not g.leaderboard and prof.id <> me then continue; end if;
      cnt := public.goal_count(g, prof.id, per.p_from, per.p_to);
      if g.active and cnt >= g.target then
        insert into goal_awards (company_id, goal_id, user_id, goal_name, period_start, period_end, earned_on, amount, reward_text)
          values (cid, g.id, prof.id, g.name, per.p_from, per.p_to, least(day, per.p_to), g.reward_amount, g.reward_text)
          on conflict (goal_id, user_id, period_start) do nothing;
      end if;
      select * into aw from goal_awards where goal_id = g.id and user_id = prof.id and period_start = per.p_from;
      people := people || jsonb_build_object('user_id', prof.id, 'name', prof.full_name, 'count', cnt,
        'award_id', aw.id, 'earned', aw.id is not null and not aw.revoked, 'revoked', coalesce(aw.revoked, false),
        'pending', (select count(*) from goal_entries e where e.goal_id = g.id and e.user_id = prof.id and e.status = 'pending'));
    end loop;
    select count(*) into pend from goal_entries e where e.goal_id = g.id and e.status = 'pending' and (mgr or e.user_id = me);
    out := out || jsonb_build_object(
      'id', g.id, 'name', g.name, 'metric', g.metric, 'target', g.target, 'reward_amount', g.reward_amount, 'reward_text', g.reward_text,
      'assign', case when mgr then g.assign else null end, 'repeat', g.repeat, 'start_on', g.start_on, 'end_on', g.end_on,
      'active', g.active, 'leaderboard', g.leaderboard, 'from', per.p_from, 'to', per.p_to, 'people', people, 'pending', pend);
  end loop;
  return out;
end $$;

-- ---------- access ----------
alter table public.goals enable row level security;
alter table public.goal_entries enable row level security;
alter table public.goal_awards enable row level security;

drop policy if exists "goals read" on public.goals;
create policy "goals read" on public.goals for select
  using (company_id = public.my_company_id() and (public.my_role() in ('owner', 'manager')
    or (deleted_at is null and public.goal_assigned(assign, auth.uid(), public.my_role()))));
drop policy if exists "goals manage" on public.goals;
create policy "goals manage" on public.goals for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.goals to authenticated;

drop policy if exists "goal entries read" on public.goal_entries;
create policy "goal entries read" on public.goal_entries for select
  using (company_id = public.my_company_id() and (user_id = auth.uid() or public.my_role() in ('owner', 'manager')));
drop policy if exists "goal entries log" on public.goal_entries;
create policy "goal entries log" on public.goal_entries for insert
  with check (company_id = public.my_company_id() and user_id = auth.uid() and status = 'pending' and decided_by is null
    and exists (select 1 from goals g where g.id = goal_id and g.metric = 'logged' and g.active) and public.goal_is_mine(goal_id));
drop policy if exists "goal entries take back" on public.goal_entries;
create policy "goal entries take back" on public.goal_entries for delete
  using (company_id = public.my_company_id() and ((user_id = auth.uid() and status = 'pending') or public.my_role() in ('owner', 'manager')));
drop policy if exists "goal entries decide" on public.goal_entries;
create policy "goal entries decide" on public.goal_entries for update
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.goal_entries to authenticated;

drop policy if exists "goal awards read" on public.goal_awards;
create policy "goal awards read" on public.goal_awards for select
  using (company_id = public.my_company_id() and (user_id = auth.uid() or public.my_role() in ('owner', 'manager')));
drop policy if exists "goal awards untick" on public.goal_awards;
create policy "goal awards untick" on public.goal_awards for update
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
revoke insert, delete on public.goal_awards from authenticated;
grant select, update on public.goal_awards to authenticated;

grant execute on function public.goal_board(date) to authenticated;
grant execute on function public.goal_is_mine(uuid) to authenticated;
revoke execute on function public.goal_count(public.goals, uuid, date, date) from public, anon, authenticated;
revoke execute on function public.goal_period(public.goals, date) from public, anon, authenticated;
