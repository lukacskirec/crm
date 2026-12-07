-- 034: "Send confirmation" from the calendar job popup. Safe to run more than once.
-- Records when a booking confirmation went to the client (text, email or both), who sent it, and for which
-- date and time, so the app can say "Date changed – resend confirmation?" after a job moves.

alter table public.jobs add column if not exists confirmation_sent_at timestamptz;
alter table public.jobs add column if not exists confirmation_sent_by uuid references public.profiles(id) on delete set null;
alter table public.jobs add column if not exists confirmation_channel text;        -- sms | email | both
alter table public.jobs add column if not exists confirmation_for text;            -- the date|time|end it confirmed

-- every confirmation sent, for the client's history
create table if not exists public.job_confirmations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  channel text not null check (channel in ('sms', 'email')),
  via text not null default 'device' check (via in ('device', 'queue')), -- device = opened in Messages/Mail on the phone
  to_addr text not null default '',
  subject text not null default '',
  body text not null default '',
  sent_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists job_confirmations_job_idx on public.job_confirmations(job_id);
create index if not exists job_confirmations_customer_idx on public.job_confirmations(customer_id, created_at desc);
alter table public.job_confirmations enable row level security;
drop policy if exists "job confirmations company read" on public.job_confirmations;
create policy "job confirmations company read" on public.job_confirmations for select
  using (company_id = public.my_company_id());
grant select on public.job_confirmations to authenticated;

-- the queue can carry confirmations too (sent straight away once texting is connected)
alter table public.message_queue drop constraint if exists message_queue_kind_check;
alter table public.message_queue add constraint message_queue_kind_check
  check (kind in ('booked', 'moved', 'reminder', 'onway', 'signed', 'team_alert', 'confirm'));

-- the key the app compares against, so a moved job shows "Date changed"
create or replace function public.job_confirm_key(j jobs) returns text language sql immutable as $$
  select coalesce(j.scheduled_on::text, '') || '|' || coalesce(j.start_time::text, '') || '|' || coalesce(j.end_on::text, '')
$$;

-- who may send: owners, managers and office staff (rep); the job's crew lead (first crew member)
-- when Settings → Calendar → "Crew can send confirmations" is on
create or replace function public.can_confirm_job(p_job uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  j jobs;
  r text := public.my_role();
  on_crew boolean;
begin
  select * into j from jobs where id = p_job and company_id = public.my_company_id();
  if not found then return false; end if;
  if r in ('owner', 'manager', 'rep') then return true; end if;
  if coalesce(j.crew_ids[1] = auth.uid(), false) then
    select coalesce((calendar->'confirm'->>'crew')::boolean, false) into on_crew from company_settings where company_id = j.company_id;
    return coalesce(on_crew, false);
  end if;
  return false;
end $$;
grant execute on function public.can_confirm_job(uuid) to authenticated;

-- p_send: [{ "channel": "sms"|"email", "to": "...", "subject": "...", "body": "..." }]
-- p_via: 'device' (opened in the phone's Messages/Mail) or 'queue' (send through texting/email once connected)
create or replace function public.record_job_confirmation(p_job uuid, p_send jsonb, p_via text default 'device')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  j jobs;
  m jsonb;
  ch text;
  chans text[] := '{}';
  key text;
  final_ch text;
begin
  if not public.can_confirm_job(p_job) then raise exception 'You can''t send confirmations for this job'; end if;
  if p_via not in ('device', 'queue') then raise exception 'Unknown way to send'; end if;
  select * into j from jobs where id = p_job;
  if j.scheduled_on is null then raise exception 'Book a date before confirming'; end if;
  key := public.job_confirm_key(j);

  for m in select * from jsonb_array_elements(coalesce(p_send, '[]'::jsonb)) loop
    ch := m->>'channel';
    if ch not in ('sms', 'email') or coalesce(m->>'body', '') = '' then continue; end if;
    insert into job_confirmations (company_id, job_id, customer_id, channel, via, to_addr, subject, body, sent_by)
    values (j.company_id, j.id, j.customer_id, ch, p_via, coalesce(m->>'to', ''), coalesce(m->>'subject', ''), m->>'body', auth.uid());
    if p_via = 'queue' then
      insert into message_queue (company_id, job_id, customer_id, kind, channel, to_addr, subject, body, send_after)
      values (j.company_id, j.id, j.customer_id, 'confirm', ch, coalesce(m->>'to', ''), coalesce(m->>'subject', ''), m->>'body', now());
    end if;
    chans := array_append(chans, ch);
  end loop;
  if array_length(chans, 1) is null then raise exception 'Nothing to send'; end if;

  -- text then email for the same date (two taps on the phone) adds up to "both"
  final_ch := case when 'sms' = any(chans) and 'email' = any(chans) then 'both' else chans[1] end;
  if j.confirmation_for = key and j.confirmation_channel is not null and j.confirmation_channel <> final_ch then final_ch := 'both'; end if;

  update jobs set confirmation_sent_at = now(), confirmation_sent_by = auth.uid(), confirmation_channel = final_ch, confirmation_for = key
  where id = j.id;
  return jsonb_build_object('sent_at', now(), 'channel', final_ch, 'for', key);
end $$;
grant execute on function public.record_job_confirmation(uuid, jsonb, text) to authenticated;
