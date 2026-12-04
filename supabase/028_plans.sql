-- 028: maintenance plans (e.g. weekly mowing May–October, monthly fertilizer). Needs 026 first.
-- A plan creates its own visits on the calendar a few weeks ahead, and can create draft invoices by
-- itself (one per finished visit, or one per month). Drafts are never sent without you. Safe to run twice.

create table if not exists public.service_plans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  property_id uuid references public.properties(id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  service text not null default '',
  items jsonb not null default '[]'::jsonb,            -- what's done each visit: [{ description, qty, unit, price }]
  price numeric(12, 2) not null default 0 check (price >= 0), -- per visit, or per month (billing = 'monthly')
  every_weeks integer not null default 1 check (every_weeks between 1 and 12), -- 1 weekly, 2 every other week, 4 every 4 weeks
  start_time time,
  crew_ids uuid[] not null default '{}',
  starts_on date not null,
  ends_on date,                                        -- end of the season (empty = until stopped)
  billing text not null default 'per_visit' check (billing in ('per_visit', 'monthly', 'none')),
  active boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists service_plans_company_idx on public.service_plans(company_id, active);
alter table public.service_plans enable row level security;
drop policy if exists "plans read" on public.service_plans;
create policy "plans read" on public.service_plans for select using (company_id = public.my_company_id());
drop policy if exists "plans write" on public.service_plans;
create policy "plans write" on public.service_plans for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.service_plans to authenticated;

alter table public.jobs add column if not exists plan_id uuid references public.service_plans(id) on delete set null;
create unique index if not exists jobs_plan_day_idx on public.jobs(plan_id, scheduled_on) where plan_id is not null;
alter table public.invoices add column if not exists plan_id uuid references public.service_plans(id) on delete set null;
alter table public.invoices add column if not exists plan_month date;
create unique index if not exists invoices_plan_month_idx on public.invoices(plan_id, plan_month) where plan_month is not null;

-- Visits from plans don't text the client "you're booked" every week; moved visits and reminders still do
-- (turn reminders off in Settings → Calendar if you don't want them for regular visits).
create or replace function public.jobs_queue_messages() returns trigger language plpgsql security definer set search_path = public as $$
declare
  remind timestamptz;
begin
  if new.scheduled_on is null or new.status in ('done', 'cancelled') then
    if tg_op = 'UPDATE' then
      update message_queue set status = 'skipped' where job_id = new.id and status = 'queued' and kind in ('reminder', 'booked', 'moved');
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.scheduled_on is not distinct from old.scheduled_on and new.start_time is not distinct from old.start_time
     and new.end_on is not distinct from old.end_on then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    update message_queue set status = 'skipped' where job_id = new.id and status = 'queued' and kind in ('reminder', 'booked', 'moved');
  end if;
  if new.scheduled_on >= current_date then
    if not (tg_op = 'INSERT' and new.plan_id is not null) then
      perform public.cal_enqueue(new, case when tg_op = 'UPDATE' and old.scheduled_on is not null then 'moved' else 'booked' end, now() + interval '10 minutes');
    end if;
    remind := ((new.scheduled_on - 1)::timestamp + time '17:00') at time zone 'America/Toronto';
    if remind > now() then perform public.cal_enqueue(new, 'reminder', remind); end if;
  end if;
  return new;
end $$;

-- money helper: plan items (or the plan price) -> invoice lines and totals
create or replace function public.plan_invoice(p service_plans, p_job uuid, p_month date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  c customers;
  rate numeric;
  lines jsonb;
  sub numeric;
begin
  select * into c from customers where id = p.customer_id;
  select coalesce((quote->>'hst')::numeric, 0.13) into rate from company_settings where company_id = p.company_id;
  rate := coalesce(rate, 0.13);
  lines := case when jsonb_array_length(p.items) > 0 and p.billing = 'per_visit' then p.items
                else jsonb_build_array(jsonb_build_object('id', substr(md5(random()::text), 1, 8), 'description', p.name, 'qty', 1, 'unit', case when p.billing = 'monthly' then 'month' else 'visit' end, 'price', p.price)) end;
  select coalesce(sum(coalesce((l->>'qty')::numeric, 1) * coalesce((l->>'price')::numeric, 0)), 0) into sub from jsonb_array_elements(lines) l;
  if sub <= 0 then return; end if;
  insert into invoices (company_id, created_by, customer_id, job_id, property_id, plan_id, plan_month, client_name, phone, email, address,
                        items, subtotal, tax_rate, tax, total, status, notes)
  values (p.company_id, p.created_by, p.customer_id, p_job, p.property_id, p.id, p_month, coalesce(c.name, ''), coalesce(c.phone, ''), coalesce(c.email, ''), coalesce(c.address, ''),
          lines, round(sub, 2), rate, round(sub * rate, 2), round(sub * (1 + rate), 2), 'draft', p_note)
  on conflict do nothing;
end $$;

-- per-visit plans: a draft invoice when a visit is marked done
create or replace function public.plan_visit_done() returns trigger language plpgsql security definer set search_path = public as $$
declare
  p service_plans;
begin
  if new.plan_id is null or new.status <> 'done' or old.status = 'done' then return new; end if;
  select * into p from service_plans where id = new.plan_id;
  if p.id is null or p.billing <> 'per_visit' then return new; end if;
  if exists (select 1 from invoices where job_id = new.id) then return new; end if;
  perform public.plan_invoice(p, new.id, null, p.name || ' visit on ' || to_char(new.scheduled_on, 'FMMonth FMDD, YYYY'));
  return new;
end $$;
drop trigger if exists plan_visit_done on public.jobs;
create trigger plan_visit_done after update of status on public.jobs for each row execute function public.plan_visit_done();

-- Create the next visits (up to p_days ahead) and this month's draft invoices for monthly plans.
-- Called by the app when an owner/manager opens Plans or the Calendar; safe to call any number of times.
create or replace function public.generate_plan_visits(p_days integer default 21) returns integer
language plpgsql security definer set search_path = public as $$
declare
  p service_plans;
  d date;
  until date := current_date + least(greatest(p_days, 1), 90);
  n integer := 0;
  added integer;
  month date := date_trunc('month', current_date)::date;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can create plan visits.'; end if;
  for p in select * from service_plans where company_id = public.my_company_id() and active loop
    -- visits fall on the start date's weekday, every N weeks
    d := p.starts_on;
    if d < current_date then d := p.starts_on + (ceil((current_date - p.starts_on)::numeric / (7 * p.every_weeks)) * 7 * p.every_weeks)::integer; end if;
    while d <= until and (p.ends_on is null or d <= p.ends_on) loop
      insert into jobs (company_id, created_by, customer_id, customer_name, property_id, address, service, status, scheduled_on, start_time,
                        crew_ids, plan_id, items, price, notes)
      select p.company_id, p.created_by, p.customer_id, c.name, p.property_id, coalesce(pr.address, c.address, ''), p.service, 'scheduled', d, p.start_time,
             p.crew_ids, p.id, p.items, case when p.billing = 'monthly' then null else p.price end, p.name
        from customers c left join properties pr on pr.id = p.property_id
       where c.id = p.customer_id
      on conflict do nothing;
      get diagnostics added = row_count;
      n := n + added;
      d := d + 7 * p.every_weeks;
    end loop;
    if p.billing = 'monthly' and p.starts_on <= (month + interval '1 month - 1 day')::date and (p.ends_on is null or p.ends_on >= month) then
      perform public.plan_invoice(p, null, month, p.name || ' for ' || to_char(month, 'FMMonth YYYY'));
    end if;
  end loop;
  return n;
end $$;
grant execute on function public.generate_plan_visits(integer) to authenticated;
