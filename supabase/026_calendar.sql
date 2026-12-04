-- 026: jobs calendar. Multi-day jobs, only owners/managers reschedule, and automatic client messages
-- that wait in a queue until texting (Twilio) or email is connected. Safe to run more than once.

-- ---------- multi-day jobs ----------
alter table public.jobs add column if not exists end_on date;
alter table public.jobs add column if not exists end_time time;
do $$ begin
  alter table public.jobs add constraint jobs_end_after_start check (end_on is null or scheduled_on is null or end_on >= scheduled_on);
exception when duplicate_object then null; end $$;
create index if not exists jobs_company_end_idx on public.jobs(company_id, end_on);

-- ---------- only owners and managers can move jobs ----------
-- Reps can still book a job when they create it (e.g. from an approved quote); after that, the date, time
-- and crew can only be changed by an owner or manager. Crew change status through mark_job_done as before.
create or replace function public.jobs_schedule_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() in ('owner', 'manager') or auth.uid() is null then return new; end if;
  if new.scheduled_on is distinct from old.scheduled_on or new.start_time is distinct from old.start_time
     or new.end_on is distinct from old.end_on or new.end_time is distinct from old.end_time
     or new.crew_ids is distinct from old.crew_ids then
    -- a rep may book a job that had no date yet
    if public.my_role() = 'rep' and old.scheduled_on is null then return new; end if;
    raise exception 'Only owners and managers can reschedule jobs.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists jobs_schedule_guard on public.jobs;
create trigger jobs_schedule_guard before update on public.jobs for each row execute function public.jobs_schedule_guard();

-- ---------- calendar settings ----------
-- company_settings.calendar = { "employees": false,
--   "messages": { "booked": { "on": true, "text": "..." }, "reminder": {...}, "onway": {...} } }
alter table public.company_settings add column if not exists calendar jsonb not null default '{}'::jsonb;

-- ---------- message queue ----------
-- Nothing here is sent by the app. A sender (the sms-send function once Twilio is connected, or an email
-- service) picks up rows where status = 'queued' and send_after <= now(), and marks them sent or failed.
create table if not exists public.message_queue (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  kind text not null check (kind in ('booked', 'moved', 'reminder', 'onway')),
  channel text not null check (channel in ('sms', 'email')),
  to_addr text not null default '',
  subject text not null default '',
  body text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  send_after timestamptz not null default now(),
  sent_at timestamptz,
  error text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists message_queue_due_idx on public.message_queue(status, send_after);
create index if not exists message_queue_job_idx on public.message_queue(job_id);
alter table public.message_queue enable row level security;
drop policy if exists "message queue managers read" on public.message_queue;
create policy "message queue managers read" on public.message_queue for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
-- managers can cancel a queued message (status -> skipped); the queue is otherwise written only by the database
drop policy if exists "message queue managers cancel" on public.message_queue;
create policy "message queue managers cancel" on public.message_queue for update
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and status in ('queued', 'skipped'));
grant select, update on public.message_queue to authenticated;

create or replace function public.cal_default(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'booked' then 'Hi {first}, it''s {company}. You''re booked for {dates}{time}. Address: {address}. Reply if anything changes.'
    when 'moved' then 'Hi {first}, it''s {company}. Your job has moved to {dates}{time}. Address: {address}. Reply if that doesn''t work.'
    when 'reminder' then 'Hi {first}, a reminder from {company}: we''ll see you tomorrow{time} at {address}.'
    when 'onway' then 'Hi {first}, it''s {company}. Our crew is on the way to {address} now.'
  end
$$;

create or replace function public.cal_fill(p_text text, j jobs, c customers, co companies) returns text language plpgsql stable as $$
declare
  dates text;
  t text := '';
begin
  dates := to_char(j.scheduled_on, 'FMDay, FMMonth FMDD');
  if j.end_on is not null and j.end_on > j.scheduled_on then
    dates := dates || ' to ' || to_char(j.end_on, 'FMDay, FMMonth FMDD');
  end if;
  if j.start_time is not null then
    t := ' starting at ' || ltrim(to_char(j.start_time, 'HH12:MI AM'), '0');
  end if;
  return replace(replace(replace(replace(replace(replace(p_text,
    '{first}', coalesce(nullif(split_part(trim(coalesce(c.name, j.customer_name, '')), ' ', 1), ''), 'there')),
    '{name}', coalesce(c.name, j.customer_name, '')),
    '{company}', coalesce(co.name, 'us')),
    '{dates}', coalesce(dates, '')),
    '{time}', t),
    '{address}', coalesce(nullif(j.address, ''), 'your property'));
end $$;

-- queue one kind of message for a job, by text and/or email, if switched on and the client can be reached
create or replace function public.cal_enqueue(j jobs, p_kind text, p_after timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare
  st jsonb;
  m jsonb;
  c customers;
  co companies;
  body text;
begin
  if j.customer_id is null then return; end if;
  select calendar into st from company_settings where company_id = j.company_id;
  m := coalesce(st->'messages'->p_kind, '{}'::jsonb);
  if coalesce((m->>'on')::boolean, true) = false then return; end if;
  select * into c from customers where id = j.customer_id;
  select * into co from companies where id = j.company_id;
  body := public.cal_fill(coalesce(nullif(m->>'text', ''), public.cal_default(p_kind)), j, c, co);
  -- texts only to clients who haven't opted out (CASL); the sender re-checks consent before sending
  if coalesce(c.phone, '') <> '' and coalesce(c.sms_consent, 'unknown') <> 'no' then
    insert into message_queue (company_id, job_id, customer_id, kind, channel, to_addr, body, send_after)
    values (j.company_id, j.id, c.id, p_kind, 'sms', c.phone, body, p_after);
  end if;
  if coalesce(c.email, '') <> '' then
    insert into message_queue (company_id, job_id, customer_id, kind, channel, to_addr, subject, body, send_after)
    values (j.company_id, j.id, c.id, p_kind, 'email', c.email,
            case p_kind when 'reminder' then 'Reminder: we''re coming tomorrow' when 'onway' then 'We''re on the way' else 'Your booking with ' || coalesce(co.name, 'us') end,
            body, p_after);
  end if;
end $$;

-- booked, moved, and the day-before reminder (5 pm Toronto time the day before)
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
  -- anything still waiting about the old date is out of date now
  if tg_op = 'UPDATE' then
    update message_queue set status = 'skipped' where job_id = new.id and status = 'queued' and kind in ('reminder', 'booked', 'moved');
  end if;
  if new.scheduled_on >= current_date then
    -- held 10 minutes, so a drag that's undone (or dragged again) only ever sends the final date
    perform public.cal_enqueue(new, case when tg_op = 'UPDATE' and old.scheduled_on is not null then 'moved' else 'booked' end, now() + interval '10 minutes');
    remind := ((new.scheduled_on - 1)::timestamp + time '17:00') at time zone 'America/Toronto';
    if remind > now() then perform public.cal_enqueue(new, 'reminder', remind); end if;
  end if;
  return new;
end $$;
drop trigger if exists jobs_queue_messages on public.jobs;
create trigger jobs_queue_messages after insert or update on public.jobs for each row execute function public.jobs_queue_messages();

-- crew taps "On my way"
create or replace function public.job_on_the_way(p_job uuid) returns integer language plpgsql security definer set search_path = public as $$
declare
  j jobs;
  n integer;
begin
  if not public.on_job(p_job) then raise exception 'Not on this job'; end if;
  select * into j from jobs where id = p_job;
  perform public.cal_enqueue(j, 'onway', now());
  select count(*) into n from message_queue where job_id = p_job and kind = 'onway' and created_at > now() - interval '5 seconds';
  return n;
end $$;
grant execute on function public.job_on_the_way(uuid) to authenticated;
