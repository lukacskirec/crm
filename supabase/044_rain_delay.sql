-- 044: Rain delay. Move a day's jobs (and bump the ones after them), text the clients, undo it all in one tap.
-- Safe to run more than once.

-- every reschedule worth remembering on the job itself: [{ kind, batch, at, by, from: {...}, to_on, bumped }]
alter table public.jobs add column if not exists schedule_log jsonb not null default '[]'::jsonb;

-- rain delay messages live in the client's history next to booking confirmations
alter table public.job_confirmations add column if not exists kind text not null default 'confirm';
do $$ begin
  alter table public.job_confirmations add constraint job_confirmations_kind_check check (kind in ('confirm', 'rain'));
exception when duplicate_object then null; end $$;
alter table public.job_confirmations add column if not exists batch uuid;
create index if not exists job_confirmations_batch_idx on public.job_confirmations(batch);

alter table public.message_queue add column if not exists batch uuid;
create index if not exists message_queue_batch_idx on public.message_queue(batch);
alter table public.message_queue drop constraint if exists message_queue_kind_check;
alter table public.message_queue add constraint message_queue_kind_check
  check (kind in ('booked', 'moved', 'reminder', 'onway', 'signed', 'team_alert', 'confirm', 'rain'));

-- record (and queue) the rain delay messages for a batch.
-- p_send: [{ "channel": "sms"|"email", "to": "...", "subject": "...", "body": "...", "jobs": ["<job id>", ...] }]
-- p_via: 'device' (opened in Messages / Mail, or emailed from the app) | 'queue' (sent by Twilio)
create or replace function public.rain_delay_record(p_batch uuid, p_send jsonb, p_via text default 'device')
returns integer language plpgsql security definer set search_path = public as $$
declare
  s jsonb;
  jid uuid;
  j jobs;
  ch text;
  key text;
  n integer := 0;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can send rain delays'; end if;
  if p_via not in ('device', 'queue') then raise exception 'Unknown way to send'; end if;
  for s in select * from jsonb_array_elements(coalesce(p_send, '[]'::jsonb)) loop
    ch := s->>'channel';
    if ch not in ('sms', 'email') or coalesce(s->>'body', '') = '' then continue; end if;
    jid := (s->'jobs'->>0)::uuid;
    select * into j from jobs where id = jid and company_id = public.my_company_id();
    if not found then continue; end if;
    insert into job_confirmations (company_id, job_id, customer_id, channel, via, to_addr, subject, body, sent_by, kind, batch)
    values (j.company_id, j.id, j.customer_id, ch, p_via, coalesce(s->>'to', ''), coalesce(s->>'subject', ''), s->>'body', auth.uid(), 'rain', p_batch);
    if p_via = 'queue' then
      -- held a minute so Undo can still stop it
      insert into message_queue (company_id, job_id, customer_id, kind, channel, to_addr, subject, body, send_after, batch)
      values (j.company_id, j.id, j.customer_id, 'rain', ch, coalesce(s->>'to', ''), coalesce(s->>'subject', ''), s->>'body', now() + interval '1 minute', p_batch);
    end if;
    -- the client now knows the new date, so the job counts as confirmed for it
    for jid in select (t.v #>> '{}')::uuid from jsonb_array_elements(coalesce(s->'jobs', '[]'::jsonb)) as t(v) loop
      select * into j from jobs where id = jid and company_id = public.my_company_id();
      if not found or j.scheduled_on is null then continue; end if;
      key := public.job_confirm_key(j);
      update jobs set confirmation_sent_at = now(), confirmation_sent_by = auth.uid(), confirmation_for = key,
        confirmation_channel = case when j.confirmation_for = key and j.confirmation_channel is not null and j.confirmation_channel <> ch then 'both' else ch end
      where id = j.id;
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.rain_delay_record(uuid, jsonb, text) to authenticated;

-- move the jobs in one go.
-- p_moves: [{ "job": "<id>", "scheduled_on": "YYYY-MM-DD"|null, "end_on", "start_time", "end_time", "status"?, "bumped": bool }]
create or replace function public.rain_delay(p_moves jsonb, p_send jsonb default '[]'::jsonb, p_via text default 'device')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b uuid := gen_random_uuid();
  m jsonb;
  j jobs;
  n integer := 0;
  sent integer := 0;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can move jobs for rain'; end if;
  for m in select * from jsonb_array_elements(coalesce(p_moves, '[]'::jsonb)) loop
    select * into j from jobs where id = (m->>'job')::uuid and company_id = public.my_company_id() for update;
    if not found then continue; end if;
    update jobs set
      scheduled_on = (m->>'scheduled_on')::date,
      end_on = (m->>'end_on')::date,
      start_time = (m->>'start_time')::time,
      end_time = (m->>'end_time')::time,
      status = coalesce(nullif(m->>'status', ''), j.status),
      updated_at = now(),
      schedule_log = coalesce(j.schedule_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'kind', 'rain', 'batch', b, 'at', now(), 'by', auth.uid(), 'to_on', m->>'scheduled_on',
        'bumped', coalesce((m->>'bumped')::boolean, false),
        'from', jsonb_build_object('scheduled_on', j.scheduled_on, 'end_on', j.end_on, 'start_time', j.start_time, 'end_time', j.end_time,
          'status', j.status, 'confirmation_sent_at', j.confirmation_sent_at, 'confirmation_sent_by', j.confirmation_sent_by,
          'confirmation_channel', j.confirmation_channel, 'confirmation_for', j.confirmation_for)))
    where id = j.id;
    -- the rain delay text replaces the automatic "your job has moved" message
    update message_queue set status = 'skipped' where job_id = j.id and status = 'queued' and kind in ('moved', 'booked');
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'No jobs to move'; end if;
  if jsonb_array_length(coalesce(p_send, '[]'::jsonb)) > 0 then sent := public.rain_delay_record(b, p_send, p_via); end if;
  return jsonb_build_object('batch', b, 'moved', n, 'sent', sent);
end $$;
grant execute on function public.rain_delay(jsonb, jsonb, text) to authenticated;

-- put every job in the batch back, and stop any rain texts that haven't gone out yet
create or replace function public.rain_delay_undo(p_batch uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  j jobs;
  e jsonb;
  f jsonb;
  n integer := 0;
  stopped integer := 0;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can undo a rain delay'; end if;
  for j in select * from jobs where company_id = public.my_company_id()
           and schedule_log @> jsonb_build_array(jsonb_build_object('batch', p_batch)) for update loop
    select t.v into e from jsonb_array_elements(j.schedule_log) as t(v) where t.v->>'batch' = p_batch::text limit 1;
    f := e->'from';
    update jobs set
      scheduled_on = (f->>'scheduled_on')::date, end_on = (f->>'end_on')::date,
      start_time = (f->>'start_time')::time, end_time = (f->>'end_time')::time,
      status = coalesce(f->>'status', j.status),
      confirmation_sent_at = (f->>'confirmation_sent_at')::timestamptz, confirmation_sent_by = (f->>'confirmation_sent_by')::uuid,
      confirmation_channel = f->>'confirmation_channel', confirmation_for = f->>'confirmation_for',
      updated_at = now(),
      schedule_log = coalesce((select jsonb_agg(t.v) from jsonb_array_elements(j.schedule_log) as t(v) where t.v->>'batch' is distinct from p_batch::text), '[]'::jsonb)
    where id = j.id;
    -- going back to the old date isn't news to the client
    update message_queue set status = 'skipped' where job_id = j.id and status = 'queued' and kind in ('moved', 'booked');
    n := n + 1;
  end loop;
  update message_queue set status = 'skipped' where batch = p_batch and status = 'queued' and company_id = public.my_company_id();
  get diagnostics stopped = row_count;
  -- texts that never went out come off the client's history
  delete from job_confirmations c where c.batch = p_batch and c.via = 'queue' and c.company_id = public.my_company_id()
    and not exists (select 1 from message_queue q where q.batch = p_batch and q.customer_id is not distinct from c.customer_id
                    and q.channel = c.channel and q.status <> 'skipped');
  return jsonb_build_object('restored', n, 'stopped', stopped);
end $$;
grant execute on function public.rain_delay_undo(uuid) to authenticated;

notify pgrst, 'reload schema';
