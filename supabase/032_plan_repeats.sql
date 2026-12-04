-- 032: maintenance plans that repeat monthly, every few months, or once a year in a season window
-- (e.g. quarterly windows, fall gutters, spring start-up + fall winterization). Needs 028. Safe to run twice.

alter table public.service_plans add column if not exists repeat_unit text not null default 'week';
alter table public.service_plans add column if not exists repeat_every integer not null default 1;
-- season windows for yearly plans: [{ "label": "Fall", "from": "10-15", "to": "11-30" }, …]
alter table public.service_plans add column if not exists windows jsonb not null default '[]'::jsonb;
do $$ begin
  alter table public.service_plans add constraint service_plans_repeat_unit_check check (repeat_unit in ('week', 'month', 'year'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.service_plans add constraint service_plans_repeat_every_check check (repeat_every between 1 and 24);
exception when duplicate_object then null; end $$;

-- a season-window visit is created once per window per year ("2027:Fall")
alter table public.jobs add column if not exists plan_window text;
create unique index if not exists jobs_plan_window_idx on public.jobs(plan_id, plan_window) where plan_window is not null;

-- Creates upcoming visits:
--   weekly plans: the next 3 weeks (on the first visit's weekday)
--   monthly / every N months / yearly without windows: up to the next visit, on the first visit's day of the month
--   yearly with season windows: an unscheduled visit in "To book" when a window is 30 days away (drag it onto a day)
-- Plus this month's draft invoice for monthly-billed plans. Safe to call any number of times.
create or replace function public.generate_plan_visits(p_days integer default 21) returns integer
language plpgsql security definer set search_path = public as $$
declare
  p service_plans;
  d date;
  k integer;
  until date;
  n integer := 0;
  added integer;
  month date := date_trunc('month', current_date)::date;
  w jsonb;
  y integer;
  ws date;
  we date;
  step interval;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can create plan visits.'; end if;
  for p in select * from service_plans where company_id = public.my_company_id() and active loop
    if p.repeat_unit = 'year' and jsonb_array_length(p.windows) > 0 then
      -- season windows: this year's and next year's
      for y in select generate_series(extract(year from current_date)::integer, extract(year from current_date)::integer + 1) loop
        for w in select * from jsonb_array_elements(p.windows) loop
          begin
            ws := make_date(y, split_part(w->>'from', '-', 1)::integer, split_part(w->>'from', '-', 2)::integer);
            we := make_date(y, split_part(w->>'to', '-', 1)::integer, split_part(w->>'to', '-', 2)::integer);
          exception when others then continue; end;
          if we < ws then we := (we + interval '1 year')::date; end if;
          if ws > current_date + 30 or we < current_date or we < p.starts_on or (p.ends_on is not null and ws > p.ends_on) then continue; end if;
          insert into jobs (company_id, created_by, customer_id, customer_name, property_id, address, service, status, scheduled_on, crew_ids,
                            plan_id, plan_window, items, price, notes)
          select p.company_id, p.created_by, p.customer_id, c.name, p.property_id, coalesce(pr.address, c.address, ''), p.service, 'unscheduled', null,
                 p.crew_ids, p.id, y || ':' || coalesce(nullif(w->>'label', ''), w->>'from'), p.items, case when p.billing = 'monthly' then null else p.price end,
                 p.name || ' · ' || coalesce(nullif(w->>'label', ''), 'Season') || ' window ' || to_char(ws, 'FMMon FMDD') || ' – ' || to_char(we, 'FMMon FMDD')
            from customers c left join properties pr on pr.id = p.property_id
           where c.id = p.customer_id
          on conflict do nothing;
          get diagnostics added = row_count;
          n := n + added;
        end loop;
      end loop;
    else
      if p.repeat_unit = 'week' then
        step := make_interval(weeks => p.every_weeks);
        until := current_date + least(greatest(p_days, 1), 90);
      else
        step := make_interval(months => case when p.repeat_unit = 'year' then 12 else 1 end * p.repeat_every);
        until := (current_date + step)::date;   -- always the next visit, however far out
      end if;
      k := 0;
      loop
        d := (p.starts_on + step * k)::date;
        exit when d > until or (p.ends_on is not null and d > p.ends_on) or k > 600;
        k := k + 1;
        continue when d < current_date;
        insert into jobs (company_id, created_by, customer_id, customer_name, property_id, address, service, status, scheduled_on, start_time,
                          crew_ids, plan_id, items, price, notes)
        select p.company_id, p.created_by, p.customer_id, c.name, p.property_id, coalesce(pr.address, c.address, ''), p.service, 'scheduled', d, p.start_time,
               p.crew_ids, p.id, p.items, case when p.billing = 'monthly' then null else p.price end, p.name
          from customers c left join properties pr on pr.id = p.property_id
         where c.id = p.customer_id
        on conflict do nothing;
        get diagnostics added = row_count;
        n := n + added;
      end loop;
    end if;
    if p.billing = 'monthly' and p.starts_on <= (month + interval '1 month - 1 day')::date and (p.ends_on is null or p.ends_on >= month) then
      perform public.plan_invoice(p, null, month, p.name || ' for ' || to_char(month, 'FMMonth YYYY'));
    end if;
  end loop;
  return n;
end $$;
grant execute on function public.generate_plan_visits(integer) to authenticated;

-- the company's own plan types (Plans → Plan types). Empty = the built-in starters for their services.
alter table public.company_settings add column if not exists plan_presets jsonb;
