-- 052: Automatic review requests with a private feedback option (Google-policy safe).
-- After a job is marked done, the client gets a text (or email) with a link to their own review page.
-- Everyone who opens it can reach the Google button, whatever they rate. 1–4 stars also see a feedback box.
-- Needs 050 (automatic follow-ups): reviews_tick() runs inside followups_tick() every 5 minutes.
-- Safe to run more than once.

-- { on, on_at, google, others: [{name, url}], delay_hours, off_services: [...], gap_months, text,
--   remind, remind_text, alert_text, alert_phone }
alter table public.company_settings add column if not exists reviews jsonb not null default '{}'::jsonb;

create table if not exists public.review_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  customer_id uuid references public.customers(id) on delete cascade,
  code text not null unique,
  service text not null default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  channel text,                      -- sms | email | phone
  opened_at timestamptz,
  stars int check (stars between 1 and 5),
  rated_at timestamptz,
  comment text not null default '',
  wants_call boolean not null default false,
  call_phone text not null default '',
  clicked_google_at timestamptz,
  clicked_other text,                -- the last other site they tapped (Facebook, HomeStars…)
  alerted_at timestamptz,
  handled_at timestamptz,
  handled_note text not null default '',
  handled_by uuid references public.profiles(id) on delete set null
);
create unique index if not exists review_requests_job_idx on public.review_requests(job_id) where job_id is not null;
create index if not exists review_requests_company_idx on public.review_requests(company_id, created_at desc);
create index if not exists review_requests_customer_idx on public.review_requests(customer_id, created_at desc);
alter table public.review_requests enable row level security;
drop policy if exists "review requests read" on public.review_requests;
create policy "review requests read" on public.review_requests for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select on public.review_requests to authenticated;

-- review requests live in the same follow-ups list ("Coming up", the client timeline, Skip / Send now)
alter table public.followups drop constraint if exists followups_kind_check;
alter table public.followups add constraint followups_kind_check check (kind in ('quote', 'invoice', 'rebook', 'appt', 'review'));
alter table public.message_queue drop constraint if exists message_queue_kind_check;
alter table public.message_queue add constraint message_queue_kind_check
  check (kind in ('booked', 'moved', 'reminder', 'onway', 'signed', 'team_alert', 'confirm', 'rain', 'quote_nudge', 'invoice_reminder', 'rebook', 'appt_reminder', 'review_request'));

-- ---------- planner + sender (called by followups_tick) ----------
create or replace function public.reviews_tick(p_company uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  co record;
  rv jsonb; s jsonb;
  site text; google text; ready_sms boolean; ready_email boolean;
  r record; f followups; c customers; rr review_requests;
  v_body text; subj text; first text; ch text; v_to text; svc text; link text;
  queued int := 0;
begin
  for co in select cs.company_id, cs.reviews, cs.followups, cs.sales, cp.name
            from company_settings cs join companies cp on cp.id = cs.company_id
            where (p_company is null or cs.company_id = p_company) and cs.reviews <> '{}'::jsonb loop
    rv := co.reviews; s := coalesce(co.followups, '{}'::jsonb);
    site := rtrim(coalesce(s->>'site', ''), '/');
    google := coalesce(nullif(rv->>'google', ''), co.sales->>'reviewLink', '');
    ready_sms := coalesce((s->'ready'->>'sms')::boolean, false); ready_email := coalesce((s->'ready'->>'email')::boolean, false);

    -- ===== plan: jobs marked done since reviews were switched on (and in the last 3 days) =====
    if coalesce((rv->>'on')::boolean, false) and google <> '' and site <> '' then
      for r in select j.* from jobs j join customers cu on cu.id = j.customer_id
               where j.company_id = co.company_id and j.status = 'done' and j.completed_at is not null
                 and j.completed_at > greatest(now() - interval '3 days', coalesce((rv->>'on_at')::timestamptz, now() - interval '3 days'))
                 and not coalesce((to_jsonb(j)->>'is_sample')::boolean, false) and to_jsonb(j)->>'import_id' is null
                 and not cu.no_auto
                 and not (coalesce(j.service, '') <> '' and coalesce(rv->'off_services', '[]'::jsonb) ? j.service)
                 and not exists (select 1 from review_requests x where x.job_id = j.id)
                 -- don't ask the same client again too soon (default 6 months; 0 = no limit)
                 and not exists (select 1 from review_requests x where x.customer_id = j.customer_id and x.sent_at is not null
                                 and coalesce((rv->>'gap_months')::int, 6) > 0
                                 and x.sent_at > now() - make_interval(months => coalesce((rv->>'gap_months')::int, 6)))
      loop
        -- one at a time per client: two jobs done the same day get one request
        continue when exists (select 1 from review_requests x where x.customer_id = r.customer_id and x.sent_at is null
                              and exists (select 1 from followups y where y.kind = 'review' and y.record_id = x.id and y.status in ('planned', 'manual')));
        rr := null;
        insert into review_requests (company_id, job_id, customer_id, code, service)
        values (co.company_id, r.id, r.customer_id, replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 8), coalesce(r.service, ''))
        on conflict do nothing returning * into rr;
        continue when rr.id is null;
        insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
        values (co.company_id, 'review', rr.id, r.customer_id, 'ask', 'Review request',
                public.followup_window(r.completed_at + make_interval(hours => least(72, greatest(1, coalesce((rv->>'delay_hours')::int, 2)))), false, s->>'start', s->>'end'))
        on conflict (company_id, kind, record_id, step) do nothing;
      end loop;
    end if;

    -- ===== one reminder 3 days later if they never opened it =====
    if coalesce((rv->>'on')::boolean, false) and coalesce((rv->>'remind')::boolean, true) then
      insert into followups (company_id, kind, record_id, customer_id, step, label, due_at)
      select co.company_id, 'review', x.id, x.customer_id, 'remind', 'Review reminder',
             public.followup_window(x.sent_at + interval '3 days', false, s->>'start', s->>'end')
      from review_requests x
      where x.company_id = co.company_id and x.sent_at is not null and x.opened_at is null and x.channel in ('sms', 'email')
        and x.sent_at > now() - interval '10 days'
      on conflict (company_id, kind, record_id, step) do nothing;
    end if;

    -- ===== 1–3 stars and they never pressed Send: tell the owner anyway =====
    perform public.review_alert(x.id) from review_requests x
    where x.company_id = co.company_id and x.alerted_at is null and x.stars <= 3 and x.rated_at < now() - interval '20 minutes';

    -- ===== drop what no longer applies =====
    update followups fu set status = 'skipped', reason = 'No longer needed'
    where fu.company_id = co.company_id and fu.kind = 'review' and fu.status in ('planned', 'manual') and (
      not coalesce((rv->>'on')::boolean, false)
      or (fu.step = 'remind' and not coalesce((rv->>'remind')::boolean, true))
      or exists (select 1 from review_requests x where x.id = fu.record_id and (x.opened_at is not null or x.stars is not null) and fu.step = 'remind')
      or exists (select 1 from customers cu where cu.id = fu.customer_id and cu.no_auto)
      or exists (select 1 from review_requests x join jobs j on j.id = x.job_id where x.id = fu.record_id and j.status <> 'done'));

    -- ===== send what's due =====
    for f in select * from followups x where x.company_id = co.company_id and x.kind = 'review' and x.status = 'planned' and x.due_at <= now() order by x.due_at loop
      select * into c from customers where id = f.customer_id;
      select * into rr from review_requests where id = f.record_id;
      if c.id is null or c.no_auto or rr.id is null then update followups set status = 'skipped', reason = 'No automatic messages for this client' where id = f.id; continue; end if;
      first := coalesce(nullif(split_part(trim(coalesce(c.name, '')), ' ', 1), ''), 'there');
      svc := case when rr.service <> '' then public.followup_service_label(co.company_id, rr.service) else 'job' end;
      link := site || '/review/' || rr.code;
      v_body := public.followup_fill(
        case when f.step = 'remind'
          then coalesce(nullif(rv->>'remind_text', ''), 'Hi {first}, a quick follow-up from {company}: we''d love to hear how your {service} went. {link}')
          else coalesce(nullif(rv->>'text', ''), 'Hi {first}, thanks for choosing {company}! How did we do? {link}') end,
        jsonb_build_object('first', first, 'company', co.name, 'service', lower(svc), 'link', link));
      if position(link in v_body) = 0 then v_body := v_body || ' ' || link; end if;
      subj := 'How did we do? ' || co.name;

      ch := null; v_to := '';
      if ready_sms and public.followup_can_text(c, true) then ch := 'sms'; v_to := c.phone;
      elsif ready_email and coalesce(c.email, '') like '%@%' then ch := 'email'; v_to := c.email;
      elsif f.step = 'remind' then update followups set status = 'skipped', reason = 'Reminders only go out by text or email' where id = f.id; continue;
      elsif length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 10 and coalesce(c.sms_consent, 'unknown') <> 'no' then ch := 'phone'; v_to := c.phone;
      elsif coalesce(c.email, '') like '%@%' then ch := 'phone'; v_to := c.email;
      end if;
      if ch is null then update followups set status = 'skipped', reason = 'No way to reach this client (no phone or email, or they opted out)', body = v_body where id = f.id; continue; end if;
      if ch = 'phone' then
        update followups set status = 'manual', channel = 'phone', to_addr = v_to, body = v_body, subject = subj, reason = 'Texting and email aren''t connected: send it from your phone' where id = f.id;
        update review_requests set channel = 'phone' where id = rr.id;
        continue;
      end if;
      insert into message_queue (company_id, job_id, customer_id, kind, channel, to_addr, subject, body, send_after, followup_id)
      values (co.company_id, rr.job_id, c.id, 'review_request', ch, v_to, subj, v_body, now(), f.id);
      update followups set status = 'sent', channel = ch, to_addr = v_to, body = v_body, subject = subj, sent_at = now() where id = f.id;
      if f.step = 'ask' then
        update review_requests set sent_at = now(), channel = ch where id = rr.id;
        update jobs set review_requested_at = coalesce(review_requested_at, now()) where id = rr.job_id;
      end if;
      queued := queued + 1;
    end loop;
  end loop;
  return queued;
end $$;
revoke execute on function public.reviews_tick(uuid) from public, anon, authenticated;

-- sent from my phone (the "send it yourself" list): the request counts as sent
create or replace function public.review_sent_by_phone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'review' and new.step = 'ask' and new.status = 'sent' and old.status = 'manual' then
    update review_requests set sent_at = coalesce(sent_at, now()), channel = 'phone' where id = new.record_id;
    update jobs set review_requested_at = coalesce(review_requested_at, now())
    where id = (select job_id from review_requests where id = new.record_id);
  end if;
  return null;
end $$;
drop trigger if exists followups_review_sent on public.followups;
create trigger followups_review_sent after update of status on public.followups
  for each row when (new.kind = 'review') execute function public.review_sent_by_phone();

-- ---------- the client's review page: /review/<code> (no sign-in) ----------
create or replace function public.review_page(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare rr review_requests; c customers; co companies; rv jsonb; sales jsonb; t quote_templates;
begin
  if length(coalesce(p_code, '')) < 16 then return null; end if;
  select * into rr from review_requests where code = p_code;
  if rr.id is null or rr.created_at < now() - interval '60 days' then return null; end if;
  select * into c from customers where id = rr.customer_id;
  select * into co from companies where id = rr.company_id;
  select cs.reviews, cs.sales into rv, sales from company_settings cs where cs.company_id = rr.company_id;
  select * into t from quote_templates where company_id = rr.company_id and is_default limit 1;
  if rr.opened_at is null then update review_requests set opened_at = now() where id = rr.id; end if;
  return json_build_object(
    'company', co.name,
    'first', coalesce(nullif(split_part(trim(coalesce(c.name, '')), ' ', 1), ''), ''),
    'phone', coalesce(c.phone, ''),
    'service', case when rr.service <> '' then public.followup_service_label(rr.company_id, rr.service) else '' end,
    'google', coalesce(nullif(rv->>'google', ''), sales->>'reviewLink', ''),
    'others', coalesce(rv->'others', '[]'::jsonb),
    'stars', rr.stars, 'comment', rr.comment, 'wants_call', rr.wants_call, 'clicked_google', rr.clicked_google_at is not null,
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent) end);
end $$;

-- tell the owners and managers about 1–3 stars or "call me" (once): a red alert in the app, and a text if switched on
create or replace function public.review_alert(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare rr review_requests; rv jsonb; co companies; who text;
begin
  select * into rr from review_requests where id = p_id;
  if rr.id is null or rr.alerted_at is not null or not (rr.stars <= 3 or rr.wants_call) then return; end if;
  select * into co from companies where id = rr.company_id;
  select cs.reviews into rv from company_settings cs where cs.company_id = rr.company_id;
  select coalesce(nullif(name, ''), 'A client') into who from customers where id = rr.customer_id;
  who := coalesce(who, 'A client');
  insert into app_alerts (company_id, user_id, kind, title, body, link)
  select rr.company_id, p.id, 'review', who || ' left ' || rr.stars || '-star feedback',
         case when rr.wants_call then 'They''d like a call. ' else '' end || left(coalesce(rr.comment, ''), 140), '/settings?s=reviews'
  from profiles p where p.company_id = rr.company_id and p.role in ('owner', 'manager');
  if coalesce((rv->>'alert_text')::boolean, false) and length(regexp_replace(coalesce(rv->>'alert_phone', ''), '\D', '', 'g')) >= 10 then
    insert into message_queue (company_id, kind, channel, to_addr, subject, body, send_after)
    values (rr.company_id, 'team_alert', 'sms', rv->>'alert_phone', 'Review feedback',
            'Crewly: ' || who || ' rated ' || co.name || ' ' || rr.stars || '/5' || case when rr.wants_call then ' and wants a call' else '' end
            || case when rr.comment <> '' then ': "' || left(rr.comment, 120) || '"' else '' end, now());
  end if;
  update review_requests set alerted_at = now() where id = rr.id;
end $$;
revoke execute on function public.review_alert(uuid) from public, anon, authenticated;

-- stars first, then (for 1–4) the comment. The alert goes when they press Send, or 20 minutes after a
-- 1–3 star tap if they never write anything (reviews_tick).
create or replace function public.review_submit(p_code text, p_stars int, p_comment text default null, p_wants_call boolean default null, p_phone text default null) returns json
language plpgsql security definer set search_path = public as $$
declare rr review_requests;
begin
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'Pick 1 to 5 stars'; end if;
  select * into rr from review_requests where code = p_code and length(coalesce(p_code, '')) >= 16;
  if rr.id is null or rr.created_at < now() - interval '60 days' then raise exception 'This link has expired'; end if;
  update review_requests set stars = p_stars, rated_at = now(), opened_at = coalesce(opened_at, now()),
    comment = coalesce(left(p_comment, 2000), comment),
    wants_call = coalesce(p_wants_call, wants_call),
    call_phone = coalesce(left(p_phone, 30), call_phone),
    -- changed feedback after it was handled needs a fresh look
    handled_at = case when p_comment is not null and left(p_comment, 2000) <> comment then null else handled_at end,
    alerted_at = case when p_comment is not null and left(p_comment, 2000) <> comment then null else alerted_at end
  where id = rr.id returning * into rr;
  if p_comment is not null or p_wants_call is not null then perform public.review_alert(rr.id); end if;
  return json_build_object('ok', true, 'stars', rr.stars);
end $$;

-- they tapped "Leave a Google review" (or another site). We never see or copy what they write there.
create or replace function public.review_click(p_code text, p_site text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(coalesce(p_code, '')) < 16 then return; end if;
  update review_requests set
    clicked_google_at = case when p_site = 'google' then coalesce(clicked_google_at, now()) else clicked_google_at end,
    clicked_other = case when p_site <> 'google' then left(p_site, 40) else clicked_other end,
    opened_at = coalesce(opened_at, now())
  where code = p_code and created_at > now() - interval '60 days';
end $$;
grant execute on function public.review_page(text), public.review_submit(text, int, text, boolean, text), public.review_click(text, text) to anon, authenticated;

-- ---------- for the app ----------
create or replace function public.review_handle(p_id uuid, p_note text default '', p_undo boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can do this'; end if;
  update review_requests set
    handled_at = case when p_undo then null else now() end,
    handled_note = case when p_undo then handled_note else left(coalesce(p_note, ''), 500) end,
    handled_by = case when p_undo then null else auth.uid() end
  where id = p_id and company_id = public.my_company_id();
  if not found then raise exception 'Not found'; end if;
end $$;

-- counts for Settings → Reviews and the dashboard: this month and all time
create or replace function public.review_stats() returns json
language sql stable security definer set search_path = public as $$
  with x as (select * from review_requests where company_id = public.my_company_id() and public.my_role() in ('owner', 'manager')),
  m as (select * from x where coalesce(sent_at, created_at) >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto')
  select json_build_object(
    'month', (select json_build_object('sent', count(*) filter (where sent_at is not null), 'opened', count(*) filter (where opened_at is not null),
              'rated', count(stars), 'avg', round(avg(stars)::numeric, 1), 'google', count(clicked_google_at)) from m),
    'all', (select json_build_object('sent', count(*) filter (where sent_at is not null), 'opened', count(*) filter (where opened_at is not null),
            'rated', count(stars), 'avg', round(avg(stars)::numeric, 1), 'google', count(clicked_google_at)) from x),
    'attention', (select count(*) from x where handled_at is null and (stars <= 3 or wants_call)))
$$;
grant execute on function public.review_handle(uuid, text, boolean), public.review_stats() to authenticated;

notify pgrst, 'reload schema';
