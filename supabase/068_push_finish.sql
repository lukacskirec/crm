-- 068: Finish push notifications.
--  - Keys and delivery are set up from the app (Settings → Notifications → "Set up notifications for Crewly"),
--    by the push-setup function: no keys to copy by hand. The private key never leaves the server.
--  - The push-send function delivers notifications: straight away when one is made (pg_net), and every minute
--    from pg_cron (retries + job reminders).
--  - Each person picks what they're notified about (notify_prefs), with quiet hours.
--  - New notifications: quote viewed, design opened by the client, job reminders (tomorrow's jobs, starting in
--    30 min), crew clock in / out (managers).
-- Safe to run more than once.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------- server-only settings: the push keys and how to reach push-send ----------
create table if not exists public.push_server (
  id int primary key default 1 check (id = 1),
  public_key text,
  private_key text,
  subject text not null default 'mailto:notifications@crewly.app',
  send_url text,
  send_secret text,
  gateway_key text, -- the project's public (anon) key, so the database can reach push-send through the gateway
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.push_server add column if not exists gateway_key text;
alter table public.push_server enable row level security; -- no policies: only the server (service role) reads it
revoke all on public.push_server from anon, authenticated;

-- ---------- what each person wants ----------
create table if not exists public.notify_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  tz text not null default 'America/Toronto',
  updated_at timestamptz not null default now()
);
alter table public.notify_prefs enable row level security;
drop policy if exists "notify prefs own" on public.notify_prefs;
create policy "notify prefs own" on public.notify_prefs for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.notify_prefs to authenticated;

-- ---------- the queue: a topic, and a key so a reminder is only sent once ----------
alter table public.push_queue add column if not exists topic text not null default 'other';
alter table public.push_queue add column if not exists dedupe text;
create unique index if not exists push_queue_dedupe_idx on public.push_queue(dedupe) where dedupe is not null;
alter table public.push_queue drop constraint if exists push_queue_status_check;
alter table public.push_queue add constraint push_queue_status_check check (status in ('queued', 'sent', 'failed', 'skipped', 'quiet', 'off'));

-- an alert's kind → the switch that controls it
create or replace function public.push_topic(p_kind text) returns text language sql immutable as $$
  select case
    when p_kind = 'booking' then 'booking'
    when p_kind in ('quote_viewed', 'quote_approved', 'quote_declined', 'quote_changes', 'quote') then 'quotes'
    when p_kind in ('design_opened', 'design_render') then 'designs'
    when p_kind in ('text', 'email', 'message') then 'messages'
    when p_kind in ('invoice_paid_claim', 'invoice_paid') then 'invoices'
    when p_kind = 'job_tomorrow' then 'job_tomorrow'
    when p_kind = 'job_soon' then 'job_soon'
    when p_kind in ('clock_in', 'clock_out') then 'clock'
    when p_kind = 'test' then 'test'
    else 'other' end
$$;

-- does this person want this topic? (everything is on until they turn it off)
create or replace function public.push_wants(p_user uuid, p_topic text) returns boolean language sql stable security definer set search_path = public as $$
  select p_topic = 'test' or coalesce((select (prefs -> p_topic ->> 'on')::boolean from notify_prefs where user_id = p_user), true)
$$;

-- poke push-send so a notification goes out now (never blocks or breaks what made it)
create or replace function public.push_kick() returns void language plpgsql security definer set search_path = public as $$
declare s push_server;
begin
  select * into s from push_server where id = 1;
  if s.send_url is null or s.send_secret is null or s.private_key is null then return; end if;
  if not exists (select 1 from push_queue where status = 'queued') then return; end if;
  perform net.http_post(url := s.send_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', s.send_secret)
      || case when s.gateway_key is not null then jsonb_build_object('Authorization', 'Bearer ' || s.gateway_key, 'apikey', s.gateway_key) else '{}'::jsonb end,
    body := '{}'::jsonb);
exception when others then null;
end $$;
revoke all on function public.push_kick() from public, anon, authenticated;

-- queue a notification for one person, if they have a device on and want this kind
create or replace function public.push_enqueue(p_user uuid, p_kind text, p_title text, p_body text, p_url text, p_dedupe text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t text := public.push_topic(p_kind);
begin
  if p_user is null or not exists (select 1 from push_subscriptions where user_id = p_user) then return; end if;
  if not public.push_wants(p_user, t) then return; end if;
  insert into push_queue(user_id, title, body, url, tag, topic, dedupe)
  values (p_user, left(coalesce(p_title, 'Crewly'), 120), left(coalesce(p_body, ''), 240), coalesce(nullif(p_url, ''), '/dashboard'), p_kind, t, p_dedupe)
  on conflict do nothing;
  perform public.push_kick();
end $$;
revoke all on function public.push_enqueue(uuid, text, text, text, text, text) from public, anon, authenticated;

-- every in-app alert → a notification (same list as the bell and "New for you")
create or replace function public.alert_to_push() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform public.push_enqueue(new.user_id, new.kind, new.title, new.body, coalesce(nullif(new.link, ''), '/dashboard'));
  exception when others then null; -- a notification problem must never stop the alert
  end;
  return new;
end $$;
drop trigger if exists alert_to_push on public.app_alerts;
create trigger alert_to_push after insert on public.app_alerts for each row execute function public.alert_to_push();

-- texts from clients → owners and managers
do $$ begin
  if to_regclass('public.messages') is not null then
    execute $f$
      create or replace function public.inbound_text_to_push() returns trigger language plpgsql security definer set search_path = public as $g$
      declare who record; nm text;
      begin
        if coalesce(to_jsonb(new) ->> 'direction', '') <> 'in' then return new; end if;
        begin
          select name into nm from customers where id = (to_jsonb(new) ->> 'customer_id')::uuid;
          for who in select p.id from profiles p where p.company_id = new.company_id and p.role in ('owner', 'manager') loop
            perform public.push_enqueue(who.id, 'text', 'Text from ' || coalesce(nm, nullif(to_jsonb(new) ->> 'from_phone', ''), 'a client'), left(coalesce(to_jsonb(new) ->> 'body', ''), 200),
              case when coalesce(to_jsonb(new) ->> 'thread_key', '') <> '' then '/inbox?t=' || (to_jsonb(new) ->> 'thread_key') else '/inbox' end);
          end loop;
        exception when others then null;
        end;
        return new;
      end $g$;
    $f$;
    execute 'drop trigger if exists inbound_text_to_push on public.messages';
    execute 'create trigger inbound_text_to_push after insert on public.messages for each row execute function public.inbound_text_to_push()';
  end if;
end $$;

-- a client opened a quote for the first time → alert the owners / managers and its salesperson
create or replace function public.quote_viewed_alert() returns trigger language plpgsql security definer set search_path = public as $$
declare who record; nm text;
begin
  if old.viewed_at is not null or new.viewed_at is null then return new; end if;
  begin
    nm := coalesce(nullif(new.client_name, ''), 'A client');
    for who in select p.id from profiles p where p.company_id = new.company_id and (p.role in ('owner', 'manager') or p.id = new.salesperson_id) loop
      insert into app_alerts (company_id, user_id, kind, title, body, link, quote_id)
      values (new.company_id, who.id, 'quote_viewed', nm || ' opened your quote', coalesce(nullif(new.title, ''), 'Quote'), '/quotes/' || new.id, new.id);
    end loop;
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists quote_viewed_alert on public.quotes;
create trigger quote_viewed_alert after update of viewed_at on public.quotes for each row execute function public.quote_viewed_alert();

-- a client opened a design link for the first time → alert the owners / managers
do $$ begin
  if to_regclass('public.designs') is not null then
    execute $f$
      create or replace function public.design_opened_alert() returns trigger language plpgsql security definer set search_path = public as $g$
      declare who record; nm text;
      begin
        if old.client_opened_at is not null or new.client_opened_at is null then return new; end if;
        begin
          select name into nm from customers where id = new.customer_id;
          for who in select p.id from profiles p where p.company_id = new.company_id and p.role in ('owner', 'manager') loop
            insert into app_alerts (company_id, user_id, kind, title, body, link)
            values (new.company_id, who.id, 'design_opened', coalesce(nm, 'A client') || ' opened your design', coalesce(nullif(new.name, ''), 'Design'), '/designs/' || new.id);
          end loop;
        exception when others then null;
        end;
        return new;
      end $g$;
    $f$;
    execute 'drop trigger if exists design_opened_alert on public.designs';
    execute 'create trigger design_opened_alert after update of client_opened_at on public.designs for each row execute function public.design_opened_alert()';
  end if;
end $$;

-- crew clock in / out → owners and managers (not to themselves). A notification only, not an alert.
do $$ begin
  if to_regclass('public.time_entries') is not null then
    execute $f$
      create or replace function public.clock_to_push() returns trigger language plpgsql security definer set search_path = public as $g$
      declare who record; nm text; what text; jn text;
      begin
        if new.kind <> 'work' or new.source <> 'clock' then return new; end if;
        if tg_op = 'INSERT' then what := 'clock_in';
        elsif old.ended_at is null and new.ended_at is not null then what := 'clock_out';
        else return new; end if;
        begin
          select coalesce(nullif(full_name, ''), 'Someone') into nm from profiles where id = new.user_id;
          if new.job_id is not null then select coalesce(nullif(customer_name, ''), nullif(service, '')) into jn from jobs where id = new.job_id; end if;
          for who in select p.id from profiles p where p.company_id = new.company_id and p.role in ('owner', 'manager') and p.id <> new.user_id loop
            perform public.push_enqueue(who.id, what,
              nm || case when what = 'clock_in' then ' clocked in' else ' clocked out' end,
              case when jn is not null then 'At ' || jn else to_char(now() at time zone coalesce((select tz from notify_prefs where user_id = who.id), 'America/Toronto'), 'FMHH12:MI am') end,
              '/team', what || ':' || new.id);
          end loop;
        exception when others then null;
        end;
        return new;
      end $g$;
    $f$;
    execute 'drop trigger if exists clock_to_push on public.time_entries';
    execute 'create trigger clock_to_push after insert or update of ended_at on public.time_entries for each row execute function public.clock_to_push()';
  end if;
end $$;

-- job reminders, run every minute: tomorrow's jobs at the time each person picked, and "starting in 30 min"
create or replace function public.push_reminders_tick() returns void language plpgsql security definer set search_path = public as $$
declare u record; loc timestamp; pick time; n int; lst text; j record;
begin
  for u in
    select p.id, p.company_id, p.role, coalesce(np.tz, 'America/Toronto') as tz, coalesce(np.prefs, '{}'::jsonb) as prefs
    from profiles p left join notify_prefs np on np.user_id = p.id
    where p.company_id is not null and exists (select 1 from push_subscriptions s where s.user_id = p.id)
  loop
    begin
      loc := now() at time zone u.tz;
      -- tomorrow's jobs, once a day at the picked time (default 6:00 pm)
      if coalesce((u.prefs -> 'job_tomorrow' ->> 'on')::boolean, true) then
        pick := coalesce(nullif(u.prefs -> 'job_tomorrow' ->> 'at', '')::time, '18:00'::time);
        if loc::time >= pick and loc::time < pick + interval '1 hour' then
          select count(*), string_agg(coalesce(nullif(customer_name, ''), nullif(service, ''), 'Job') || coalesce(' ' || to_char(start_time, 'FMHH12:MI am'), ''), ', ' order by start_time nulls last)
            into n, lst
          from (select * from jobs
                where company_id = u.company_id and scheduled_on = (loc::date + 1) and status in ('scheduled', 'in_progress')
                  and coalesce((to_jsonb(jobs.*) ->> 'is_sample')::boolean, false) = false
                  and (u.role in ('owner', 'manager') or u.id = any(crew_ids))
                order by start_time nulls last limit 6) t;
          if n > 0 then
            perform public.push_enqueue(u.id, 'job_tomorrow', 'Tomorrow: ' || n || case when n = 1 then ' job' else ' jobs' end, lst,
              '/schedule', 'tomorrow:' || u.id || ':' || to_char(loc::date, 'YYYY-MM-DD'));
          end if;
        end if;
      end if;
      -- a job starting in about 30 minutes: the crew on it (or owners / managers when nobody is assigned)
      if coalesce((u.prefs -> 'job_soon' ->> 'on')::boolean, true) then
        for j in
          select * from jobs
          where company_id = u.company_id and scheduled_on = loc::date and start_time is not null and status = 'scheduled'
            and coalesce((to_jsonb(jobs.*) ->> 'is_sample')::boolean, false) = false
            and start_time > loc::time + interval '20 minutes' and start_time <= loc::time + interval '35 minutes'
            and (u.id = any(crew_ids) or (cardinality(crew_ids) = 0 and u.role in ('owner', 'manager')))
        loop
          perform public.push_enqueue(u.id, 'job_soon', 'Starting at ' || to_char(j.start_time, 'FMHH12:MI am') || ': ' || coalesce(nullif(j.customer_name, ''), nullif(j.service, ''), 'a job'),
            coalesce(nullif(j.address, ''), coalesce(j.service, '')), '/jobs/' || j.id, 'soon:' || j.id || ':' || u.id);
        end loop;
      end if;
    exception when others then null;
    end;
  end loop;
end $$;
revoke all on function public.push_reminders_tick() from public, anon, authenticated;

-- called by the push-setup function (service role only): remember how to reach push-send, and run it every minute
create or replace function public.push_setup_delivery(p_url text, p_gateway_key text default null) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into push_server(id) values (1) on conflict (id) do nothing;
  update push_server set send_url = p_url, gateway_key = coalesce(p_gateway_key, gateway_key),
    send_secret = coalesce(send_secret, encode(gen_random_bytes(24), 'hex')), updated_at = now() where id = 1;
  perform cron.schedule('crewly-push', '* * * * *', 'select public.push_reminders_tick(); select public.push_kick();');
end $$;
revoke all on function public.push_setup_delivery(text, text) from public, anon, authenticated;
grant execute on function public.push_setup_delivery(text, text) to service_role;

-- is everything set up? (for Settings) — no secrets, just yes / no
create or replace function public.push_ready() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'keys', exists (select 1 from push_server where id = 1 and public_key is not null and private_key is not null),
    'delivery', exists (select 1 from push_server where id = 1 and send_url is not null and send_secret is not null),
    'last_ok', (select max(last_ok_at) from push_subscriptions where user_id = auth.uid()),
    'last_sent', (select max(sent_at) from push_queue where user_id = auth.uid() and status = 'sent'))
$$;
grant execute on function public.push_ready() to authenticated;

-- the public key the app subscribes with: from push_server now (falls back to the old app_settings row)
create or replace function public.get_push_public_key() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select public_key from push_server where id = 1), (select value from app_settings where key = 'vapid_public_key'))
$$;
grant execute on function public.get_push_public_key() to authenticated;

-- send a test to yourself (ignores your switches and quiet hours)
create or replace function public.push_test() returns void language plpgsql security definer set search_path = public as $$
begin
  insert into push_queue(user_id, title, body, url, tag, topic)
  values (auth.uid(), 'Crewly notifications are on 🎉', 'This is a test. Tap it to open Crewly.', '/settings?s=notifications', 'test', 'test');
  perform public.push_kick();
end $$;
grant execute on function public.push_test() to authenticated;

notify pgrst, 'reload schema';
