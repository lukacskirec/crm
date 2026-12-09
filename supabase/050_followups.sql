-- 050: Automatic follow-ups: unanswered quotes, unpaid invoices, "time to book again", and appointment reminders.
-- followups_tick() plans what's due and hands it to the existing message queue (queue-send sends it).
-- Run it every 5 minutes with pg_cron (see the PR). Safe to run more than once.

-- ---------- switches and preferences ----------
alter table public.company_settings add column if not exists followups jsonb not null default '{}'::jsonb;
alter table public.quotes add column if not exists no_followup boolean not null default false;
alter table public.invoices add column if not exists reminders_paused boolean not null default false;
alter table public.customers add column if not exists no_auto boolean not null default false;
-- { mode: "default" | "custom" | "none", times: ["1w","3d",...], set_by: "client" | "team", at }
alter table public.customers add column if not exists reminder_prefs jsonb;
alter table public.customers add column if not exists remind_code text;
create unique index if not exists customers_remind_code_idx on public.customers(remind_code) where remind_code is not null;
-- "Wants to reschedule" / "Wants to rebook", shown in the Inbox until someone clears it
alter table public.customers add column if not exists followup_flag text;
alter table public.customers add column if not exists followup_flag_at timestamptz;

alter table public.message_queue drop constraint if exists message_queue_kind_check;
alter table public.message_queue add constraint message_queue_kind_check
  check (kind in ('booked', 'moved', 'reminder', 'onway', 'signed', 'team_alert', 'confirm', 'rain', 'quote_nudge', 'invoice_reminder', 'rebook', 'appt_reminder'));
alter table public.message_queue add column if not exists followup_id uuid;

-- ---------- what's planned, sent and skipped ----------
create table if not exists public.followups (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  kind text not null check (kind in ('quote', 'invoice', 'rebook', 'appt')),
  record_id uuid not null,              -- the quote, invoice or job
  customer_id uuid references public.customers(id) on delete cascade,
  step text not null,                   -- which nudge, tied to the version it's about (re-sent quote, moved job → new steps)
  label text not null default '',
  due_at timestamptz not null,
  status text not null default 'planned' check (status in ('planned', 'needs_ok', 'manual', 'queued', 'sent', 'skipped')),
  channel text,                         -- sms | email | phone (send it yourself)
  body text not null default '',
  subject text not null default '',
  to_addr text not null default '',
  reason text not null default '',
  amount numeric,                       -- invoice reminders: what was owing
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (company_id, kind, record_id, step)
);
create index if not exists followups_due_idx on public.followups(company_id, status, due_at);
create index if not exists followups_customer_idx on public.followups(customer_id, created_at desc);
alter table public.followups enable row level security;
drop policy if exists "followups read" on public.followups;
create policy "followups read" on public.followups for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select on public.followups to authenticated;

-- ---------- helpers ----------
-- Ontario holidays (no follow-ups those days)
create or replace function public.ontario_holiday(d date) returns boolean language plpgsql immutable as $$
declare
  y int := extract(year from d)::int;
  a int; b int; c int; dd int; e int; f int; g int; h int; i int; k int; l int; m int; mo int; dy int;
  easter date;
begin
  -- Easter Sunday (anonymous Gregorian algorithm)
  a := y % 19; b := y / 100; c := y % 100; dd := b / 4; e := b % 4; f := (b + 8) / 25; g := (b - f + 1) / 3;
  h := (19 * a + b - dd - g + 15) % 30; i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
  mo := (h + l - 7 * m + 114) / 31; dy := ((h + l - 7 * m + 114) % 31) + 1;
  easter := make_date(y, mo, dy);
  return d in (
    make_date(y, 1, 1),                                                             -- New Year's Day
    make_date(y, 2, 15) + ((1 - extract(dow from make_date(y, 2, 15))::int + 7) % 7), -- Family Day (3rd Monday of Feb)
    easter - 2,                                                                     -- Good Friday
    make_date(y, 5, 24) - ((extract(dow from make_date(y, 5, 24))::int + 6) % 7),    -- Victoria Day (Monday on or before May 24)
    make_date(y, 7, 1),                                                             -- Canada Day
    make_date(y, 8, 1) + ((1 - extract(dow from make_date(y, 8, 1))::int + 7) % 7),   -- Civic Holiday (1st Monday of Aug)
    make_date(y, 9, 1) + ((1 - extract(dow from make_date(y, 9, 1))::int + 7) % 7),   -- Labour Day
    make_date(y, 10, 8) + ((1 - extract(dow from make_date(y, 10, 8))::int + 7) % 7), -- Thanksgiving (2nd Monday of Oct)
    make_date(y, 12, 25), make_date(y, 12, 26)                                       -- Christmas, Boxing Day
  );
end $$;

-- the first moment at or after t that a follow-up may go out (Toronto time)
--  normal: Mon–Sat, start–end (default 9:00–18:00), not on holidays
--  appt:   any day 7:00–21:00
create or replace function public.followup_window(t timestamptz, p_appt boolean, p_start text default '09:00', p_end text default '18:00')
returns timestamptz language plpgsql stable as $$
declare
  lt timestamp := t at time zone 'America/Toronto';
  s time := case when p_appt then '07:00'::time else coalesce(nullif(p_start, ''), '09:00')::time end;
  e time := case when p_appt then '21:00'::time else coalesce(nullif(p_end, ''), '18:00')::time end;
  n int := 0;
begin
  loop
    n := n + 1;
    if n > 20 then return t; end if;
    if not p_appt and (extract(dow from lt) = 0 or public.ontario_holiday(lt::date)) then
      lt := (lt::date + 1) + s; continue;
    end if;
    if lt::time < s then lt := lt::date + s; end if;
    if lt::time >= e then lt := (lt::date + 1) + s; continue; end if;
    return lt at time zone 'America/Toronto';
  end loop;
end $$;

-- a service's name for messages: Pricing label, custom service, or the key made readable
create or replace function public.followup_service_label(p_company uuid, p_key text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select nullif(pricing->'services'->p_key->>'label', '') from company_settings where company_id = p_company),
    (select label from company_services where p_key like 'custom:%' and id::text = substr(p_key, 8) limit 1),
    lower(replace(coalesce(nullif(p_key, ''), 'job'), '_', ' ')))
$$;

create or replace function public.followup_fill(p_text text, v jsonb) returns text language plpgsql immutable as $$
declare
  k text; r text := coalesce(p_text, '');
begin
  for k in select jsonb_object_keys(v) loop
    r := replace(r, '{' || k || '}', coalesce(v->>k, ''));
  end loop;
  return regexp_replace(regexp_replace(r, '[ \t]+', ' ', 'g'), '\s+([.,!?])', '\1', 'g');
end $$;

-- appointment reminder times: "1m", "2w", "1w", "3d", "2d", "1d", "morning", "2h", or custom "c:<n><m|h|d|w>"
create or replace function public.appt_due(p_key text, p_day date, p_time time, s jsonb) returns timestamptz
language plpgsql stable as $$
declare
  st timestamp := p_day + coalesce(p_time, coalesce(s->>'morning_time', '07:00')::time);
  ten time := '10:00';
  n int; u text;
begin
  case p_key
    when '1m' then return ((p_day - interval '1 month')::date + ten) at time zone 'America/Toronto';
    when '2w' then return ((p_day - 14) + ten) at time zone 'America/Toronto';
    when '1w' then return ((p_day - 7) + ten) at time zone 'America/Toronto';
    when '3d' then return ((p_day - 3) + ten) at time zone 'America/Toronto';
    when '2d' then return ((p_day - 2) + ten) at time zone 'America/Toronto';
    when '1d' then return ((p_day - 1) + coalesce(s->>'day_before_time', '17:00')::time) at time zone 'America/Toronto';
    when 'morning' then return (p_day + coalesce(s->>'morning_time', '07:00')::time) at time zone 'America/Toronto';
    when '2h' then
      if p_time is null then return (p_day + coalesce(s->>'morning_time', '07:00')::time) at time zone 'America/Toronto'; end if;
      return (st - interval '2 hours') at time zone 'America/Toronto';
    else
      if p_key !~ '^c:\d+[mhdw]$' then return null; end if;
      n := substring(p_key from 'c:(\d+)')::int; u := right(p_key, 1);
      return (st - case u when 'm' then make_interval(mins => n) when 'h' then make_interval(hours => n) when 'd' then make_interval(days => n) else make_interval(days => 7 * n) end) at time zone 'America/Toronto';
  end case;
end $$;

-- may we text this client? (STOP = never; service messages need a reason; rebook needs consent or a recent relationship)
create or replace function public.followup_can_text(c customers, p_service boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(c.sms_consent, 'unknown') <> 'no' and length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 10
    and (c.sms_consent = 'yes' or p_service
         or exists (select 1 from jobs j where j.customer_id = c.id and j.status = 'done' and coalesce(j.completed_at, j.updated_at) > now() - interval '2 years'))
$$;

-- ---------- the planner + sender ----------
-- s = company_settings.followups (defaults below). Returns how many follow-ups were handed to the queue.
create or replace function public.followups_tick(p_company uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  co record;
  s jsonb; q jsonb; inv jsonb; rb jsonb; ap jsonb;
  site text; slug text; ready_sms boolean; ready_email boolean;
  r record; f followups;
  c customers;
  due timestamptz; v_body text; subj text; link text; first text; ch text; v_to text; svc text;
  lines text; total numeric; n int := 0; queued int := 0;
  rule jsonb; months int; next_due date; tok text;
  times jsonb; tk text; job_key text;
begin
  for co in select cs.company_id, cs.followups, cs.calendar, cp.name, cp.booking_slug
            from company_settings cs join companies cp on cp.id = cs.company_id
            where (p_company is null or cs.company_id = p_company)
              and (cs.followups <> '{}'::jsonb or coalesce((cs.calendar->'messages'->'reminder'->>'on')::boolean, true)) loop
    s := coalesce(co.followups, '{}'::jsonb);
    q := coalesce(s->'quotes', '{}'::jsonb); inv := coalesce(s->'invoices', '{}'::jsonb); rb := coalesce(s->'rebook', '{}'::jsonb); ap := coalesce(s->'appts', '{}'::jsonb);
    site := rtrim(coalesce(s->>'site', ''), '/'); slug := co.booking_slug;
    ready_sms := coalesce((s->'ready'->>'sms')::boolean, false); ready_email := coalesce((s->'ready'->>'email')::boolean, false);

    -- ===== 1. quotes waiting for an answer =====
    if coalesce((q->>'on')::boolean, false) then
      for r in select qu.* from quotes qu where qu.company_id = co.company_id and qu.status = 'sent' and qu.sent_at is not null
                 and qu.approved_at is null and qu.declined_at is null and not qu.no_followup and qu.customer_id is not null
                 and to_jsonb(qu)->>'import_id' is null loop  -- imported quotes (051) are never nudged
        -- they wrote back since it was sent: a person answers, not a robot
        continue when exists (select 1 from messages m where m.customer_id = r.customer_id and m.direction = 'in' and m.created_at > r.sent_at);
        continue when (select count(*) from followups x where x.kind = 'quote' and x.record_id = r.id and x.step like '%@' || extract(epoch from r.sent_at)::bigint and x.status = 'sent') >= coalesce((q->>'max')::int, 3);
        if r.viewed_at is null then
          insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
          values (co.company_id, 'quote', r.id, r.customer_id, 'unopened@' || extract(epoch from r.sent_at)::bigint, 'Quote not opened',
                  public.followup_window(r.sent_at + make_interval(days => coalesce((q->>'unopened_days')::int, 2)), false, s->>'start', s->>'end'))
          on conflict (company_id, kind, record_id, step) do update set status = 'planned', due_at = excluded.due_at, reason = ''
          where followups.status = 'skipped' and followups.reason in ('No longer needed', 'Reminder times changed', 'No automatic messages for this client')
            and excluded.due_at > now() - interval '1 hour';
        else
          insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
          values (co.company_id, 'quote', r.id, r.customer_id, 'opened@' || extract(epoch from r.sent_at)::bigint, 'Quote opened, no answer',
                  public.followup_window(r.viewed_at + make_interval(days => coalesce((q->>'opened_days')::int, 4)), false, s->>'start', s->>'end'))
          on conflict (company_id, kind, record_id, step) do update set status = 'planned', due_at = excluded.due_at, reason = ''
          where followups.status = 'skipped' and followups.reason in ('No longer needed', 'Reminder times changed', 'No automatic messages for this client')
            and excluded.due_at > now() - interval '1 hour';
        end if;
        if r.valid_until is not null and r.valid_until > (now() at time zone 'America/Toronto')::date then
          insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
          values (co.company_id, 'quote', r.id, r.customer_id, 'expiring@' || extract(epoch from r.sent_at)::bigint, 'Quote expiring',
                  public.followup_window(((r.valid_until - coalesce((q->>'expiring_days')::int, 1)) + time '10:00') at time zone 'America/Toronto', false, s->>'start', s->>'end'))
          on conflict (company_id, kind, record_id, step) do update set status = 'planned', due_at = excluded.due_at, reason = ''
          where followups.status = 'skipped' and followups.reason in ('No longer needed', 'Reminder times changed', 'No automatic messages for this client')
            and excluded.due_at > now() - interval '1 hour';
        end if;
      end loop;
    end if;

    -- ===== 2. invoices still owing =====
    if coalesce((inv->>'on')::boolean, false) then
      for r in select i.*, j.off from invoices i
                 cross join lateral jsonb_array_elements_text(coalesce(inv->'steps', '[-3,0,3,7,14]'::jsonb)) as j(off)
                 where i.company_id = co.company_id and i.status in ('sent', 'partially_paid', 'overdue') and i.due_date is not null
                   and not i.reminders_paused and i.customer_id is not null and coalesce(i.total, 0) - coalesce(i.amount_paid, 0) > 0.009 loop
        due := public.followup_window(((r.due_date + r.off::int) + time '10:00') at time zone 'America/Toronto', false, s->>'start', s->>'end');
        continue when due < now() - interval '2 days'; -- an old step: don't send a backlog
        insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
        values (co.company_id, 'invoice', r.id, r.customer_id, 'due' || r.off, case when r.off::int < 0 then 'Due in ' || abs(r.off::int) || ' days' when r.off::int = 0 then 'Due today' else r.off || ' days overdue' end, due)
        on conflict (company_id, kind, record_id, step) do update set status = 'planned', due_at = excluded.due_at, reason = ''
          where followups.status = 'skipped' and followups.reason in ('No longer needed', 'Reminder times changed', 'No automatic messages for this client')
            and excluded.due_at > now() - interval '1 hour';
      end loop;
    end if;

    -- ===== 3. time to book again =====
    if coalesce((rb->>'on')::boolean, false) then
      for r in select distinct on (j.customer_id, j.service) j.* from jobs j
                 where j.company_id = co.company_id and j.status = 'done' and j.customer_id is not null and coalesce(j.service, '') <> ''
                 order by j.customer_id, j.service, coalesce(j.completed_at, j.updated_at) desc loop
        rule := rb->'rules'->r.service;
        continue when rule is null or coalesce(rule->>'type', 'none') in ('none', '');
        if rule->>'type' = 'interval' then
          months := coalesce((rule->>'months')::int, 6);
          next_due := (coalesce(r.completed_at, r.updated_at) at time zone 'America/Toronto')::date + make_interval(months => months);
        elsif rule->>'type' = 'season' then
          -- the next listed month after the job was done (e.g. [4] = every April, [10,1] = October and January)
          select min(d) into next_due from (
            select make_date(extract(year from coalesce(r.completed_at, r.updated_at))::int + yy, (mm #>> '{}')::int, 1) d
            from jsonb_array_elements(coalesce(rule->'months', '[4]'::jsonb)) mm, generate_series(0, 1) yy) x
          where d > (coalesce(r.completed_at, r.updated_at) at time zone 'America/Toronto')::date + 30;
        elsif rule->>'type' = 'plan' then
          next_due := (coalesce(r.completed_at, r.updated_at) at time zone 'America/Toronto')::date + 21; -- offer a plan ~a week after the first visit
        else continue;
        end if;
        continue when next_due is null;
        -- already covered: a plan for this service, or a job for it still to come
        continue when exists (select 1 from service_plans p where p.customer_id = r.customer_id and p.active and (p.service = r.service or p.service = ''))
                 or exists (select 1 from jobs x where x.customer_id = r.customer_id and x.service = r.service and x.id <> r.id and x.status not in ('done', 'cancelled')
                            and (x.scheduled_on is null or x.scheduled_on >= (now() at time zone 'America/Toronto')::date));
        due := public.followup_window(((next_due - 7 * coalesce((rb->>'lead_weeks')::int, 2)) + time '10:00') at time zone 'America/Toronto', false, s->>'start', s->>'end');
        continue when due < now() - interval '3 days';
        insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
        values (co.company_id, 'rebook', r.id, r.customer_id, 'r1@' || next_due, case when rule->>'type' = 'plan' then 'Offer a maintenance plan' else 'Time to book again' end, due)
        on conflict (company_id, kind, record_id, step) do update set status = 'planned', due_at = excluded.due_at, reason = ''
          where followups.status = 'skipped' and followups.reason in ('No longer needed', 'Reminder times changed', 'No automatic messages for this client')
            and excluded.due_at > now() - interval '1 hour';
        if rule->>'type' <> 'plan' and coalesce((rb->>'second')::boolean, true) then
          insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
          values (co.company_id, 'rebook', r.id, r.customer_id, 'r2@' || next_due, 'Time to book again (2nd)', public.followup_window(due + interval '7 days', false, s->>'start', s->>'end'))
          on conflict (company_id, kind, record_id, step) do update set status = 'planned', due_at = excluded.due_at, reason = ''
          where followups.status = 'skipped' and followups.reason in ('No longer needed', 'Reminder times changed', 'No automatic messages for this client')
            and excluded.due_at > now() - interval '1 hour';
        end if;
      end loop;
    end if;

    -- ===== 4. appointment reminders =====
    if coalesce((ap->>'on')::boolean, true) then
      for r in select j.*, cu.reminder_prefs, cu.no_auto from jobs j join customers cu on cu.id = j.customer_id
                 where j.company_id = co.company_id and j.scheduled_on is not null and j.status not in ('done', 'cancelled')
                   and to_jsonb(j)->>'import_id' is null  -- imported visits (051) don't get reminders
                   and j.scheduled_on between (now() at time zone 'America/Toronto')::date and (now() at time zone 'America/Toronto')::date + 40 loop
        continue when r.no_auto or coalesce(r.reminder_prefs->>'mode', 'default') = 'none';
        job_key := r.scheduled_on::text || coalesce('T' || to_char(r.start_time, 'HH24MI'), '');
        times := case when coalesce(r.reminder_prefs->>'mode', 'default') = 'custom' and jsonb_typeof(r.reminder_prefs->'times') = 'array' then r.reminder_prefs->'times'
                      when jsonb_typeof(ap->'per_service'->r.service) = 'array' then ap->'per_service'->r.service
                      -- default 1 week + 3 days before; companies that had the old day-before reminder keep a day-before one too
                      else coalesce(ap->'times', case when coalesce((co.calendar->'messages'->'reminder'->>'on')::boolean, true) then '["1w","3d","1d"]'::jsonb else '["1w","3d"]'::jsonb end) end;
        -- times that were changed (company, service or client settings): drop the ones no longer wanted
        update followups set status = 'skipped', reason = 'Reminder times changed'
        where kind = 'appt' and record_id = r.id and status = 'planned'
          and split_part(step, '@', 1) <> all (array(select jsonb_array_elements_text(times)));
        for tk in select jsonb_array_elements_text(times) loop
          due := public.appt_due(tk, r.scheduled_on, r.start_time, ap);
          continue when due is null or due < now() - interval '10 minutes'; -- that time has passed (booked late): skip it
          due := public.followup_window(due, true); -- appointment reminders: any day, 7 am – 9 pm
          continue when due >= (r.scheduled_on + coalesce(r.start_time, '23:59'::time)) at time zone 'America/Toronto';
          insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
          values (co.company_id, 'appt', r.id, r.customer_id, tk || '@' || job_key, 'Reminder · ' || tk, due)
          on conflict (company_id, kind, record_id, step) do update set status = 'planned', due_at = excluded.due_at, reason = ''
          where followups.status = 'skipped' and followups.reason in ('No longer needed', 'Reminder times changed', 'No automatic messages for this client')
            and excluded.due_at > now() - interval '1 hour';
        end loop;
      end loop;
      -- the old "day before at 5 pm" calendar reminder is replaced by these
      update message_queue set status = 'skipped', error = 'Replaced by appointment reminders'
      where company_id = co.company_id and kind = 'reminder' and status = 'queued';
    end if;

    -- ===== things that changed: drop what no longer applies =====
    update followups fu set status = 'skipped', reason = 'No longer needed'
    where fu.company_id = co.company_id and fu.status in ('planned', 'needs_ok', 'manual') and (
      (fu.kind = 'quote' and not exists (select 1 from quotes x where x.id = fu.record_id and x.status = 'sent' and x.approved_at is null and x.declined_at is null and not x.no_followup
                                         and fu.step like '%@' || extract(epoch from x.sent_at)::bigint))
      or (fu.kind = 'quote' and exists (select 1 from quotes x join messages m on m.customer_id = x.customer_id and m.direction = 'in' and m.created_at > x.sent_at where x.id = fu.record_id))
      or (fu.kind = 'invoice' and not exists (select 1 from invoices x where x.id = fu.record_id and x.status in ('sent', 'partially_paid', 'overdue') and not x.reminders_paused
                                            and coalesce(x.total, 0) - coalesce(x.amount_paid, 0) > 0.009))
      or (fu.kind = 'appt' and not exists (select 1 from jobs x where x.id = fu.record_id and x.status not in ('done', 'cancelled') and x.scheduled_on is not null
                                          and fu.step like '%@' || x.scheduled_on::text || coalesce('T' || to_char(x.start_time, 'HH24MI'), '')))
      or (fu.kind = 'rebook' and exists (select 1 from jobs r2 join jobs x on x.customer_id = r2.customer_id and x.service = r2.service and x.id <> r2.id
                                         where r2.id = fu.record_id and (x.status not in ('cancelled') and coalesce(x.created_at, now()) > fu.created_at)))
      or exists (select 1 from customers cu where cu.id = fu.customer_id and cu.no_auto)
      or (not coalesce((q->>'on')::boolean, false) and fu.kind = 'quote')
      or (not coalesce((inv->>'on')::boolean, false) and fu.kind = 'invoice')
      or (not coalesce((rb->>'on')::boolean, false) and fu.kind = 'rebook')
      or (not coalesce((ap->>'on')::boolean, true) and fu.kind = 'appt'));

    -- ===== send what's due =====
    for f in select * from followups x where x.company_id = co.company_id and x.status = 'planned' and x.due_at <= now()
                 and x.kind in ('quote', 'invoice', 'rebook', 'appt') order by x.due_at loop
      select * into c from customers where id = f.customer_id;
      if c.id is null or c.no_auto then update followups set status = 'skipped', reason = 'No automatic messages for this client' where id = f.id; continue; end if;
      first := coalesce(nullif(split_part(trim(coalesce(c.name, '')), ' ', 1), ''), 'there');
      v_body := null; subj := '';
      if f.kind = 'quote' then
        select * into r from quotes where id = f.record_id;
        link := site || '/q/' || r.token;
        v_body := public.followup_fill(coalesce(nullif(q->'texts'->>split_part(f.step, '@', 1), ''),
                  case split_part(f.step, '@', 1)
                    when 'unopened' then 'Hi {first}, it''s {company}. Just making sure you got the quote for {title}: {link}'
                    when 'opened' then 'Hi {first}, any questions about the quote for {title}? Happy to help. You can approve it here: {link}'
                    else 'Hi {first}, a heads-up from {company}: your quote for {title} expires {expires}. {link}' end),
                  jsonb_build_object('first', first, 'company', co.name, 'title', coalesce(nullif(r.title, ''), 'your project'), 'link', link,
                    'expires', to_char(r.valid_until, 'FMDay, FMMonth FMDD')));
        subj := 'Your quote from ' || co.name;
      elsif f.kind = 'invoice' then
        -- one reminder a day per client: everything they owe in one message
        if exists (select 1 from followups y where y.company_id = co.company_id and y.kind = 'invoice' and y.customer_id = f.customer_id and y.status in ('queued', 'sent', 'manual', 'needs_ok')
                   and (y.sent_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date and y.id <> f.id) then
          update followups set status = 'skipped', reason = 'Combined with today''s reminder' where id = f.id; continue;
        end if;
        select string_agg(format('#%s: $%s%s', coalesce(i.number::text, left(i.id::text, 6)), to_char(i.total - coalesce(i.amount_paid, 0), 'FM999,999,990.00'),
                 case when i.due_date < (now() at time zone 'America/Toronto')::date then ' (overdue)' else ' (due ' || to_char(i.due_date, 'FMMon FMDD') || ')' end), ', ' order by i.due_date),
               sum(i.total - coalesce(i.amount_paid, 0)), count(*)
          into lines, total, n
        from invoices i where i.customer_id = f.customer_id and i.status in ('sent', 'partially_paid', 'overdue') and not i.reminders_paused and i.total - coalesce(i.amount_paid, 0) > 0.009;
        select * into r from invoices where id = f.record_id;
        link := site || '/i/' || r.token;
        v_body := public.followup_fill(coalesce(nullif(inv->'texts'->>(case when f.step = 'due' || (select max(v::int) from jsonb_array_elements_text(coalesce(inv->'steps', '[-3,0,3,7,14]'::jsonb)) v) then 'last' else 'normal' end), ''),
                  case when f.step = 'due' || (select max(v::int) from jsonb_array_elements_text(coalesce(inv->'steps', '[-3,0,3,7,14]'::jsonb)) v)
                    then 'Hi {first}, {company} here. Your balance of {balance} is now well past due. Please pay today or reply to set up a plan: {link}'
                    else 'Hi {first}, a friendly reminder from {company}: {balance} owing ({invoices}). Pay here: {link}' end),
                  jsonb_build_object('first', first, 'company', co.name, 'balance', '$' || to_char(total, 'FM999,999,990.00'), 'invoices', lines, 'link', link));
        subj := 'Invoice reminder from ' || co.name;
        update followups set amount = total where id = f.id;
        -- the last, firmer one waits for a yes unless the owner said to send it automatically
        if f.step = 'due' || (select max(v::int) from jsonb_array_elements_text(coalesce(inv->'steps', '[-3,0,3,7,14]'::jsonb)) v) and not coalesce((inv->>'auto_last')::boolean, false) then
          update followups set status = 'needs_ok', body = v_body, subject = subj, reason = 'Waiting for your OK' where id = f.id;
          continue;
        end if;
      elsif f.kind = 'rebook' then
        select * into r from jobs where id = f.record_id;
        svc := public.followup_service_label(co.company_id, r.service);
        link := '';
        if slug is not null and site <> '' then
          tok := replace(gen_random_uuid()::text, '-', '');
          insert into booking_links (token, company_id, phone, name, customer_id, answers)
          values (tok, co.company_id, coalesce(c.phone, ''), first, c.id, jsonb_build_object('service', r.service));
          link := site || '/book/' || slug || '?t=' || tok;
        end if;
        v_body := public.followup_fill(coalesce(nullif(rb->'texts'->>(case when f.label like 'Offer%' then 'plan' else 'normal' end), ''),
                  case when f.label like 'Offer%' then 'Hi {first}, thanks again for choosing {company}! Want us to keep your {service} on a regular schedule (weekly or every 2 weeks)? Just reply YES.'
                    else 'Hi {first}, it''s about time for your {service} again. Want us to book you in? {link}' end),
                  jsonb_build_object('first', first, 'company', co.name, 'service', svc, 'link', link));
        subj := 'Time for your ' || svc;
      elsif f.kind = 'appt' then
        select * into r from jobs where id = f.record_id;
        svc := public.followup_service_label(co.company_id, r.service);
        if c.remind_code is null then
          update customers set remind_code = replace(gen_random_uuid()::text, '-', '') where id = c.id returning * into c;
        end if;
        v_body := public.followup_fill(coalesce(nullif(ap->'texts'->>split_part(f.step, '@', 1), ''), nullif(ap->'texts'->>'default', ''),
                  case split_part(f.step, '@', 1)
                    when '2h' then 'Hi {first}, it''s {company}. We''ll be there around {time} today.'
                    when 'morning' then 'Hi {first}, it''s {company}. See you today{at_time} for your {service}.'
                    when '1d' then 'Hi {first}, a reminder from {company}: we''ll see you tomorrow{at_time} for your {service}.'
                    else 'Hi {first}, a reminder from {company}: we''re booked for your {service} on {date}{at_time}.' end)
                  || case when coalesce((ap->>'reply_codes')::boolean, true) then ' Reply C to confirm or R to reschedule.' else '' end
                  || case when site <> '' then ' Change how we remind you: ' || site || '/r/' || c.remind_code else '' end,
                  jsonb_build_object('first', first, 'company', co.name, 'service', svc, 'date', to_char(r.scheduled_on, 'FMDay, FMMonth FMDD'),
                    'time', coalesce(ltrim(to_char(r.start_time, 'HH12:MI AM'), '0'), 'the morning'),
                    'at_time', coalesce(' at ' || ltrim(to_char(r.start_time, 'HH12:MI AM'), '0'), '')));
        subj := 'Reminder: your ' || svc || ' on ' || to_char(r.scheduled_on, 'FMMon FMDD');
      end if;

      -- how it goes out: text if we can, else email, else it waits for you to send it from your phone
      ch := null; v_to := '';
      if ready_sms and public.followup_can_text(c, f.kind <> 'rebook') then ch := 'sms'; v_to := c.phone;
      elsif ready_email and coalesce(c.email, '') like '%@%' then ch := 'email'; v_to := c.email;
        v_body := v_body || case when site <> '' then E'\n\nDon''t want these emails? ' || site || '/r/' || coalesce(c.remind_code, '') else '' end;
      elsif length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 10 and coalesce(c.sms_consent, 'unknown') <> 'no' then ch := 'phone'; v_to := c.phone;
      elsif coalesce(c.email, '') like '%@%' then ch := 'phone'; v_to := c.email;
      end if;
      if ch is null then update followups set status = 'skipped', reason = 'No way to reach this client (no phone or email, or they opted out)', body = v_body where id = f.id; continue; end if;
      if ch = 'phone' then
        update followups set status = 'manual', channel = 'phone', to_addr = v_to, body = v_body, subject = subj, reason = 'Texting and email aren''t connected: send it from your phone' where id = f.id;
        continue;
      end if;
      insert into message_queue (company_id, job_id, customer_id, kind, channel, to_addr, subject, body, send_after, followup_id)
      values (co.company_id, case when f.kind in ('appt', 'rebook') then f.record_id end, c.id,
              case f.kind when 'quote' then 'quote_nudge' when 'invoice' then 'invoice_reminder' when 'rebook' then 'rebook' else 'appt_reminder' end,
              ch, v_to, subj, v_body, now(), f.id);
      update followups set status = 'sent', channel = ch, to_addr = v_to, body = v_body, subject = subj, sent_at = now() where id = f.id;
      queued := queued + 1;
    end loop;
  end loop;
  -- review requests (052) ride on the same 5-minute run, once that update is in
  if to_regprocedure('public.reviews_tick(uuid)') is not null then
    execute 'select public.reviews_tick($1)' into n using p_company;
    queued := queued + coalesce(n, 0);
  end if;
  return queued;
end $$;
revoke execute on function public.followups_tick(uuid) from public, anon, authenticated;

-- ---------- for the app (owners and managers) ----------
create or replace function public.followups_run_now() returns integer
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can run follow-ups'; end if;
  return public.followups_tick(public.my_company_id());
end $$;

create or replace function public.followup_act(p_id uuid, p_action text, p_body text default null) returns void
language plpgsql security definer set search_path = public as $$
declare f followups;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can change follow-ups'; end if;
  select * into f from followups where id = p_id and company_id = public.my_company_id();
  if not found then raise exception 'Not found'; end if;
  if p_action = 'skip' then
    update followups set status = 'skipped', reason = 'Skipped by ' || coalesce((select full_name from profiles where id = auth.uid()), 'you') where id = f.id and status in ('planned', 'needs_ok', 'manual');
  elsif p_action = 'send_now' then
    if f.status = 'needs_ok' then
      insert into message_queue (company_id, customer_id, kind, channel, to_addr, subject, body, send_after, followup_id)
      select f.company_id, f.customer_id, 'invoice_reminder', case when (cs.followups->'ready'->>'sms')::boolean and coalesce(c.phone, '') <> '' and coalesce(c.sms_consent, 'unknown') <> 'no' then 'sms' else 'email' end,
             case when (cs.followups->'ready'->>'sms')::boolean and coalesce(c.phone, '') <> '' and coalesce(c.sms_consent, 'unknown') <> 'no' then c.phone else c.email end,
             f.subject, coalesce(nullif(p_body, ''), f.body), now(), f.id
      from customers c, company_settings cs where c.id = f.customer_id and cs.company_id = f.company_id;
      update followups set status = 'sent', sent_at = now(), body = coalesce(nullif(p_body, ''), body) where id = f.id;
    elsif f.status = 'planned' then
      update followups set due_at = now() where id = f.id;
      perform public.followups_tick(f.company_id);
    end if;
  elsif p_action = 'sent_by_phone' then
    update followups set status = 'sent', channel = 'phone', sent_at = now() where id = f.id and status = 'manual';
  elsif p_action = 'edit' then
    update followups set body = coalesce(nullif(p_body, ''), body) where id = f.id and status in ('needs_ok', 'manual');
  else raise exception 'Unknown action';
  end if;
end $$;

-- clear "Wants to reschedule / rebook"
create or replace function public.followup_flag_clear(p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'not allowed'; end if;
  update customers set followup_flag = null, followup_flag_at = null where id = p_customer and company_id = public.my_company_id();
end $$;

grant execute on function public.followups_run_now(), public.followup_act(uuid, text, text), public.followup_flag_clear(uuid) to authenticated;

-- ---------- the client's own page: /r/<code> ----------
create or replace function public.remind_page(p_code text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('company', co.name, 'first', split_part(trim(c.name), ' ', 1), 'prefs', c.reminder_prefs, 'no_auto', c.no_auto,
    'next', (select json_build_object('date', j.scheduled_on, 'time', to_char(j.start_time, 'HH24:MI')) from jobs j
             where j.customer_id = c.id and j.scheduled_on >= (now() at time zone 'America/Toronto')::date and j.status not in ('done', 'cancelled') order by j.scheduled_on limit 1))
  from customers c join companies co on co.id = c.company_id
  where c.remind_code = p_code and length(coalesce(p_code, '')) >= 12
$$;
-- p: { mode: "custom"|"none"|"default", times: [...], stop_all: bool }
create or replace function public.remind_set(p_code text, p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  c customers;
  ok text[] := array['1m', '2w', '1w', '3d', '2d', '1d', 'morning', '2h'];
  t jsonb := '[]'::jsonb;
  x text;
begin
  select * into c from customers where remind_code = p_code and length(coalesce(p_code, '')) >= 12;
  if not found then raise exception 'This link has expired.'; end if;
  for x in select jsonb_array_elements_text(coalesce(p->'times', '[]'::jsonb)) loop
    if x = any(ok) then t := t || to_jsonb(x); end if;
  end loop;
  update customers set
    reminder_prefs = jsonb_build_object('mode', case when p->>'mode' in ('custom', 'none', 'default') then p->>'mode' else 'custom' end, 'times', t, 'set_by', 'client', 'at', now()),
    no_auto = coalesce((p->>'stop_all')::boolean, false)
  where id = c.id;
  return json_build_object('ok', true);
end $$;
grant execute on function public.remind_page(text), public.remind_set(text, jsonb) to anon, authenticated;

-- ---------- replies: C confirms, R wants to reschedule, YES wants to rebook ----------
-- called by sms-webhook (service role) for every text a client sends. Returns a short reply to send, or null.
create or replace function public.followup_reply(p_company uuid, p_customer uuid, p_body text) returns text
language plpgsql security definer set search_path = public as $$
declare
  w text := upper(regexp_replace(coalesce(p_body, ''), '[^A-Za-z]', '', 'g'));
  f followups;
  j jobs;
  slug text; site text;
begin
  if p_customer is null or w not in ('C', 'CONFIRM', 'CONFIRMED', 'R', 'RESCHEDULE', 'YES', 'Y') then return null; end if;
  select * into f from followups where company_id = p_company and customer_id = p_customer and status = 'sent' and sent_at > now() - interval '14 days'
    and kind in ('appt', 'rebook') order by sent_at desc limit 1;
  if not found then return null; end if;
  if f.kind = 'appt' and w in ('C', 'CONFIRM', 'CONFIRMED', 'YES', 'Y') then
    select * into j from jobs where id = f.record_id;
    if j.id is null or j.scheduled_on is null then return null; end if;
    update jobs set confirmation_sent_at = now(), confirmation_channel = 'sms', confirmation_for = public.job_confirm_key(j) where id = j.id;
    return 'Thanks, you''re confirmed! See you ' || to_char(j.scheduled_on, 'FMDay, FMMonth FMDD') || coalesce(' at ' || ltrim(to_char(j.start_time, 'HH12:MI AM'), '0'), '') || '.';
  elsif f.kind = 'appt' and w in ('R', 'RESCHEDULE') then
    update customers set followup_flag = 'reschedule', followup_flag_at = now() where id = p_customer;
    select booking_slug into slug from companies where id = p_company;
    select rtrim(coalesce(followups->>'site', ''), '/') into site from company_settings where company_id = p_company;
    return 'No problem, we''ll reach out to find a new time.' || case when slug is not null and coalesce(site, '') <> '' then ' You can also pick one here: ' || site || '/book/' || slug else '' end;
  elsif f.kind = 'rebook' and w in ('YES', 'Y') then
    update customers set followup_flag = 'rebook', followup_flag_at = now() where id = p_customer;
    return 'Great! We''ll be in touch shortly to set it up.';
  end if;
  return null;
end $$;
revoke execute on function public.followup_reply(uuid, uuid, text) from public, anon, authenticated;

-- money owed that came in within 7 days of a reminder this month (for the dashboard)
create or replace function public.followups_recovered() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(i.amount_paid), 0) from invoices i
  where i.company_id = public.my_company_id() and i.paid_at >= date_trunc('month', now())
    and exists (select 1 from followups f where f.kind = 'invoice' and f.record_id = i.id and f.status = 'sent' and f.sent_at <= i.paid_at and f.sent_at > i.paid_at - interval '7 days')
$$;
grant execute on function public.followups_recovered() to authenticated;

notify pgrst, 'reload schema';
