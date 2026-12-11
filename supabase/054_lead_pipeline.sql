-- 054: Lead pipeline board (New · Quoted · Won · Lost) and leads from any website, Google Ads and Facebook ads.
-- The board fills and moves itself from clients, quotes and jobs. Website forms, webhooks (Wix, WordPress, Zapier,
-- Google lead form ads) and the paste-in Crewly form all come in through lead_intake / lead_form_submit.
-- Safe to run more than once.

-- { key (secret, for webhooks), form_code (public, for the paste-in form), reply_on, reply_text, thanks_text,
--   show_booking, services: [...] }
alter table public.company_settings add column if not exists lead_sources jsonb not null default '{}'::jsonb;

create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  stage text not null default 'new' check (stage in ('new', 'quoted', 'won', 'lost')),
  stage_set_by text not null default 'auto' check (stage_set_by in ('auto', 'manual')),
  title text not null default '',            -- what they want, in their words or the quote title
  services text[] not null default '{}',
  amount numeric(12, 2),
  source text not null default '',           -- website, google_ads, meta_ads, booking, referral, …
  source_detail text not null default '',    -- campaign name, form name, referrer…
  tracking jsonb not null default '{}'::jsonb, -- gclid, gbraid, wbraid, fbclid, utm_*
  owner_id uuid references public.profiles(id) on delete set null,
  quote_id uuid,
  job_id uuid,
  quote_drafted boolean not null default false,
  lost_reason text not null default '',
  lost_note text not null default '',
  conversion_pending boolean not null default false, -- won ad lead, to send back to Google / Meta later
  created_at timestamptz not null default now(),
  moved_at timestamptz not null default now(),
  won_at timestamptz,
  lost_at timestamptz
);
create index if not exists opportunities_board_idx on public.opportunities(company_id, stage, moved_at desc);
create index if not exists opportunities_customer_idx on public.opportunities(customer_id, stage);
create index if not exists opportunities_quote_idx on public.opportunities(quote_id) where quote_id is not null;
alter table public.opportunities enable row level security;
drop policy if exists "opportunities read" on public.opportunities;
create policy "opportunities read" on public.opportunities for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select on public.opportunities to authenticated;

create table if not exists public.lead_deliveries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  received_at timestamptz not null default now(),
  channel text not null default 'webhook',  -- webhook, form, google, test
  status text not null check (status in ('created', 'duplicate', 'rejected', 'test')),
  reason text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  name text not null default '',
  payload jsonb not null default '{}'::jsonb
);
create index if not exists lead_deliveries_company_idx on public.lead_deliveries(company_id, received_at desc);
alter table public.lead_deliveries enable row level security;
drop policy if exists "lead deliveries read" on public.lead_deliveries;
create policy "lead deliveries read" on public.lead_deliveries for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select on public.lead_deliveries to authenticated;

alter table public.message_queue drop constraint if exists message_queue_kind_check;
alter table public.message_queue add constraint message_queue_kind_check
  check (kind in ('booked', 'moved', 'reminder', 'onway', 'signed', 'team_alert', 'confirm', 'rain', 'quote_nudge', 'invoice_reminder', 'rebook',
                  'appt_reminder', 'review_request', 'referral_ask', 'referral_thanks', 'lead_reply'));

-- ---------- where a lead came from ----------
-- ad tracking wins over everything else. A Google click id (gclid/gbraid/wbraid) or a paid utm_medium means an ad;
-- utm_source alone (a link in an Instagram bio, a Facebook post, Google Business Profile) means free traffic from there.
create or replace function public.lead_source_from(p_source text, t jsonb) returns text language sql immutable as $$
  select case
    when coalesce(t->>'gclid', t->>'gbraid', t->>'wbraid', '') <> '' then 'google_ads'
    when lower(coalesce(t->>'utm_source', '')) in ('google', 'adwords', 'googleads', 'google_ads')
         and lower(coalesce(t->>'utm_medium', '')) in ('cpc', 'ppc', 'paid', 'paidsearch', 'paid_search', 'ads', 'display', 'pmax') then 'google_ads'
    when lower(coalesce(t->>'utm_source', '')) in ('adwords', 'googleads', 'google_ads') then 'google_ads'
    when lower(coalesce(t->>'utm_source', '')) in ('facebook', 'fb', 'instagram', 'ig', 'meta')
         and lower(coalesce(t->>'utm_medium', '')) in ('cpc', 'ppc', 'paid', 'paid_social', 'paidsocial', 'ads', 'ad') then 'meta_ads'
    when lower(coalesce(t->>'utm_source', '')) = 'meta' then 'meta_ads'
    when lower(coalesce(t->>'utm_source', '')) in ('instagram', 'ig') then 'instagram'
    when lower(coalesce(t->>'utm_source', '')) in ('facebook', 'fb') then 'facebook'
    -- Facebook adds fbclid to every link clicked on Facebook or Instagram, ads or not
    when coalesce(t->>'fbclid', '') <> '' then 'facebook'
    when lower(coalesce(t->>'utm_source', '')) in ('google', 'gbp', 'google_business', 'gmb') then 'organic'
    else coalesce(nullif(p_source, ''), 'other') end
$$;

-- the tracking a booking or form carried in (set for the length of one call by submit_booking_tracked)
create or replace function public.lead_tracking_now() returns jsonb language plpgsql stable as $$
begin
  return coalesce(nullif(current_setting('crewly.tracking', true), ''), '{}')::jsonb;
exception when others then return '{}'::jsonb;
end $$;

-- ---------- the board keeps itself up to date ----------
create or replace function public.opp_open(p_customer uuid) returns opportunities
language sql stable security definer set search_path = public as $$
  select * from opportunities where customer_id = p_customer and stage in ('new', 'quoted') order by created_at desc limit 1
$$;

create or replace function public.opp_customers_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare t jsonb := public.lead_tracking_now(); src text;
begin
  if (to_jsonb(new)->>'import_id') is not null or coalesce((to_jsonb(new)->>'is_sample')::boolean, false) then return null; end if;
  src := public.lead_source_from(new.lead_source, t);
  if src <> coalesce(new.lead_source, '') and src in ('google_ads', 'meta_ads', 'instagram', 'facebook', 'organic') then
    update customers set lead_source = src, lead_source_detail = coalesce(nullif(t->>'utm_campaign', ''), lead_source_detail) where id = new.id;
  end if;
  insert into opportunities (company_id, customer_id, stage, source, source_detail, tracking, title, owner_id)
  values (new.company_id, new.id, 'new', src, coalesce(nullif(t->>'utm_campaign', ''), nullif(new.lead_source_detail, ''), ''), t - '_title',
          left(coalesce(nullif(t->>'_title', ''), ''), 200), new.created_by);
  return null;
end $$;
drop trigger if exists opp_customers on public.customers;
create trigger opp_customers after insert on public.customers for each row execute function public.opp_customers_trg();

create or replace function public.opp_won(o opportunities, p_job uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  update opportunities set stage = 'won', stage_set_by = 'auto', moved_at = now(), won_at = now(), job_id = coalesce(p_job, job_id),
    amount = coalesce(amount, p_amount), lost_reason = '', lost_note = '', lost_at = null,
    conversion_pending = coalesce(tracking->>'gclid', tracking->>'gbraid', tracking->>'wbraid', tracking->>'fbclid', '') <> ''
  where id = o.id;
end $$;

create or replace function public.opp_quotes_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare o opportunities;
begin
  if new.customer_id is null or (to_jsonb(new)->>'import_id') is not null or coalesce((to_jsonb(new)->>'is_sample')::boolean, false) then return null; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  select * into o from opportunities where quote_id = new.id limit 1;
  if o.id is null then o := public.opp_open(new.customer_id); end if;
  if new.status = 'draft' then
    if o.id is null then
      insert into opportunities (company_id, customer_id, stage, title, services, amount, quote_id, quote_drafted, owner_id, source)
      select new.company_id, new.customer_id, 'new', coalesce(new.title, ''), case when coalesce(new.service, '') <> '' then array[new.service] else '{}' end,
             new.total, new.id, true, coalesce(new.salesperson_id, new.created_by), coalesce(nullif(cu.lead_source, ''), 'repeat')
      from customers cu where cu.id = new.customer_id;
    elsif o.stage in ('new', 'quoted') then
      update opportunities set quote_drafted = true, quote_id = coalesce(quote_id, new.id), amount = coalesce(new.total, amount),
        title = coalesce(nullif(title, ''), new.title, '') where id = o.id;
    end if;
  elsif new.status = 'sent' then
    if o.id is null or o.stage in ('won', 'lost') and o.quote_id is distinct from new.id then
      insert into opportunities (company_id, customer_id, stage, title, services, amount, quote_id, owner_id, source)
      select new.company_id, new.customer_id, 'quoted', coalesce(new.title, ''), case when coalesce(new.service, '') <> '' then array[new.service] else '{}' end,
             new.total, new.id, coalesce(new.salesperson_id, new.created_by), coalesce(nullif(cu.lead_source, ''), 'repeat')
      from customers cu where cu.id = new.customer_id;
    else
      update opportunities set stage = 'quoted', stage_set_by = 'auto', moved_at = now(), quote_id = new.id, amount = new.total, quote_drafted = false,
        title = coalesce(nullif(new.title, ''), title), owner_id = coalesce(owner_id, new.salesperson_id, new.created_by),
        services = case when coalesce(new.service, '') <> '' and not (new.service = any(services)) then services || new.service else services end,
        lost_reason = '', lost_note = '', lost_at = null
      where id = o.id;
    end if;
  elsif new.status = 'accepted' then
    if o.id is null then
      insert into opportunities (company_id, customer_id, stage, title, amount, quote_id, owner_id, source)
      select new.company_id, new.customer_id, 'quoted', coalesce(new.title, ''), new.total, new.id, coalesce(new.salesperson_id, new.created_by), coalesce(nullif(cu.lead_source, ''), 'repeat')
      from customers cu where cu.id = new.customer_id returning * into o;
    end if;
    update opportunities set quote_id = new.id, amount = new.total where id = o.id;
    perform public.opp_won(o, null, new.total);
  elsif new.status = 'declined' and o.id is not null and o.stage <> 'won' then
    update opportunities set stage = 'lost', stage_set_by = 'auto', moved_at = now(), lost_at = now(),
      lost_reason = coalesce(nullif(lost_reason, ''), 'Declined the quote') where id = o.id;
  end if;
  return null;
end $$;
drop trigger if exists opp_quotes on public.quotes;
create trigger opp_quotes after insert or update of status on public.quotes for each row execute function public.opp_quotes_trg();

-- a job booked for someone with an open card: won
create or replace function public.opp_jobs_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare o opportunities;
begin
  if new.customer_id is null or (to_jsonb(new)->>'import_id') is not null or coalesce((to_jsonb(new)->>'is_sample')::boolean, false) then return null; end if;
  o := public.opp_open(new.customer_id);
  if o.id is null then return null; end if;
  update opportunities set services = case when coalesce(new.service, '') <> '' and not (new.service = any(services)) then services || new.service else services end where id = o.id;
  perform public.opp_won(o, new.id, new.price);
  return null;
end $$;
drop trigger if exists opp_jobs on public.jobs;
create trigger opp_jobs after insert on public.jobs for each row execute function public.opp_jobs_trg();

-- ---------- from the board ----------
create or replace function public.opportunity_move(p_id uuid, p_stage text, p_reason text default '', p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'Not allowed'; end if;
  if p_stage not in ('new', 'quoted', 'won', 'lost') then raise exception 'Unknown stage'; end if;
  update opportunities set stage = p_stage, stage_set_by = 'manual', moved_at = now(),
    won_at = case when p_stage = 'won' then coalesce(won_at, now()) else null end,
    lost_at = case when p_stage = 'lost' then now() else null end,
    lost_reason = case when p_stage = 'lost' then left(coalesce(p_reason, ''), 60) else '' end,
    lost_note = case when p_stage = 'lost' then left(coalesce(p_note, ''), 300) else '' end,
    conversion_pending = case when p_stage = 'won' then coalesce(tracking->>'gclid', tracking->>'gbraid', tracking->>'wbraid', tracking->>'fbclid', '') <> '' else false end
  where id = p_id and company_id = public.my_company_id();
  if not found then raise exception 'Not found'; end if;
end $$;

create or replace function public.opportunity_update(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'Not allowed'; end if;
  update opportunities set
    owner_id = case when p ? 'owner_id' then nullif(p->>'owner_id', '')::uuid else owner_id end,
    amount = case when p ? 'amount' then nullif(p->>'amount', '')::numeric else amount end,
    title = case when p ? 'title' then left(p->>'title', 200) else title end
  where id = p_id and company_id = public.my_company_id();
  if not found then raise exception 'Not found'; end if;
end $$;

-- a new card for an existing client (e.g. lights in the fall after sprinklers in the spring)
create or replace function public.opportunity_add(p_customer uuid, p_title text, p_amount numeric default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare oid uuid; src text;
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'Not allowed'; end if;
  select coalesce(nullif(lead_source, ''), 'repeat') into src from customers where id = p_customer and company_id = public.my_company_id();
  if src is null then raise exception 'Not found'; end if;
  insert into opportunities (company_id, customer_id, stage, title, amount, owner_id, source)
  values (public.my_company_id(), p_customer, 'new', left(coalesce(p_title, ''), 200), p_amount, auth.uid(), src) returning id into oid;
  return oid;
end $$;
grant execute on function public.opportunity_move(uuid, text, text, text), public.opportunity_update(uuid, jsonb), public.opportunity_add(uuid, text, numeric) to authenticated;

-- ---------- leads coming in ----------
-- p: { name, first, last, phone, email, address, service, message, consent, tracking: {...}, extra: {...}, test }
create or replace function public.lead_create(p_company uuid, p jsonb, p_channel text, p_source text) returns json
language plpgsql security definer set search_path = public as $$
declare s jsonb; f jsonb; nm text; ph text; em text; addr text; svc text; msg text; t jsonb; src text;
  cust uuid; existing customers; o opportunities; st text := 'created'; why text := ''; extra text; body text; ch text; first text; cname text;
begin
  select cs.lead_sources, cs.followups into s, f from company_settings cs where cs.company_id = p_company;
  s := coalesce(s, '{}'::jsonb); f := coalesce(f, '{}'::jsonb);
  nm := left(trim(coalesce(nullif(p->>'name', ''), trim(coalesce(p->>'first', '') || ' ' || coalesce(p->>'last', '')))), 120);
  ph := left(trim(coalesce(p->>'phone', '')), 30);
  em := lower(left(trim(coalesce(p->>'email', '')), 160));
  addr := left(trim(coalesce(p->>'address', '')), 250);
  svc := left(trim(coalesce(p->>'service', '')), 120);
  msg := left(coalesce(p->>'message', ''), 2000);
  t := coalesce(p->'tracking', '{}'::jsonb);
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then em := ''; end if;
  if nm = '' then nm := coalesce(nullif(split_part(em, '@', 1), ''), nullif(ph, ''), ''); end if;
  -- test leads (Google's "send test data", our "Send a test lead"): logged, nothing created
  if coalesce((p->>'test')::boolean, false) then
    insert into lead_deliveries (company_id, channel, status, reason, name, payload) values (p_company, p_channel, 'test', 'Test lead received', nm, p);
    return json_build_object('ok', true, 'status', 'test');
  end if;
  if length(public.phone10(ph)) < 10 and em = '' then
    insert into lead_deliveries (company_id, channel, status, reason, name, payload) values (p_company, p_channel, 'rejected', 'No phone or email', nm, p);
    return json_build_object('ok', false, 'status', 'rejected', 'reason', 'Please add a phone number or email');
  end if;
  -- flood protection: 30 a minute per company, and the same person twice in 2 minutes
  if (select count(*) from lead_deliveries where company_id = p_company and received_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many requests. Try again in a minute.';
  end if;
  if exists (select 1 from lead_deliveries d join customers c on c.id = d.customer_id where d.company_id = p_company and d.received_at > now() - interval '2 minutes'
             and ((length(public.phone10(ph)) = 10 and public.phone10(c.phone) = public.phone10(ph)) or (em <> '' and lower(c.email) = em))) then
    insert into lead_deliveries (company_id, channel, status, reason, name, payload) values (p_company, p_channel, 'duplicate', 'Sent twice', nm, p);
    return json_build_object('ok', true, 'status', 'duplicate');
  end if;
  src := public.lead_source_from(p_source, t);
  extra := coalesce((select string_agg(key || ': ' || left(value::text, 200), E'\n') from jsonb_each_text(coalesce(p->'extra', '{}'::jsonb))), '');
  body := concat_ws(E'\n', nullif(case when svc <> '' then 'Wants: ' || svc end, ''), nullif(msg, ''), nullif(extra, ''));
  -- already a client?
  select * into existing from customers c where c.company_id = p_company
    and ((length(public.phone10(ph)) = 10 and public.phone10(c.phone) = public.phone10(ph)) or (em <> '' and lower(c.email) = em)) limit 1;
  if existing.id is not null then
    cust := existing.id; st := 'duplicate'; why := 'Already a client: new request added to their card';
    update customers set notes = left(concat_ws(E'\n\n', nullif(notes, ''), to_char(now() at time zone 'America/Toronto', 'Mon DD') || ' website request:' || E'\n' || body), 8000),
      email = coalesce(nullif(email, ''), nullif(em, '')), address = coalesce(nullif(address, ''), nullif(addr, ''))
    where id = cust;
    o := public.opp_open(cust);
    if o.id is null then
      insert into opportunities (company_id, customer_id, stage, title, source, source_detail, tracking)
      values (p_company, cust, 'new', left(coalesce(nullif(svc, ''), nullif(left(msg, 80), ''), 'Website request'), 200), src, coalesce(nullif(t->>'utm_campaign', ''), ''), t);
    else
      update opportunities set title = coalesce(nullif(title, ''), nullif(svc, ''), left(msg, 80)), moved_at = now() where id = o.id;
    end if;
  else
    perform set_config('crewly.tracking', (t || jsonb_build_object('_title', coalesce(nullif(svc, ''), left(msg, 80))))::text, true);
    insert into customers (company_id, name, phone, email, address, notes, lead_source, lead_source_detail)
    values (p_company, coalesce(nullif(nm, ''), 'Website lead'), ph, em, addr, body, src,
            coalesce(nullif(t->>'utm_campaign', ''), case when p_channel = 'form' then 'Website form' when p_channel = 'google' then 'Google lead form' else '' end))
    returning id into cust;
    perform set_config('crewly.tracking', '', true);
    update opportunities set source_detail = coalesce(nullif(source_detail, ''), case when p_channel = 'google' then 'Lead form' else '' end),
      services = case when svc <> '' then array[svc] else services end
    where customer_id = cust and stage = 'new';
  end if;
  -- they ticked "text me" on the form
  if coalesce((p->>'consent')::boolean, false) and length(public.phone10(ph)) = 10 then
    update customers set sms_consent = 'yes', sms_consent_at = now(), sms_consent_how = 'Website form' where id = cust and coalesce(sms_consent, 'unknown') <> 'no';
  end if;
  insert into lead_deliveries (company_id, channel, status, reason, customer_id, name, payload) values (p_company, p_channel, st, why, cust, nm, p);
  select name into cname from companies where id = p_company;
  insert into app_alerts (company_id, user_id, kind, title, body, link)
  select p_company, pr.id, 'lead', 'New lead: ' || coalesce(nullif(nm, ''), 'someone'),
         concat_ws(' · ', case src when 'google_ads' then 'Google ad' when 'meta_ads' then 'Facebook / Instagram ad' when 'instagram' then 'Instagram' when 'facebook' then 'Facebook' else 'Website' end, nullif(svc, ''), nullif(left(msg, 80), '')), '/pipeline'
  from profiles pr where pr.company_id = p_company and pr.role in ('owner', 'manager');
  -- "thanks, we got it" (a direct reply to their request)
  if coalesce((s->>'reply_on')::boolean, false) and st = 'created' then
    first := coalesce(nullif(split_part(nm, ' ', 1), ''), 'there');
    body := public.followup_fill(coalesce(nullif(s->>'reply_text', ''), 'Thanks {first}! {company} got your request{for_service}. We''ll be in touch soon.'),
      jsonb_build_object('first', first, 'company', cname, 'for_service', case when svc <> '' then ' for ' || lower(svc) else '' end, 'service', lower(svc)));
    if coalesce((f->'ready'->>'sms')::boolean, false) and coalesce((p->>'consent')::boolean, false) and length(public.phone10(ph)) = 10 then ch := 'sms';
    elsif coalesce((f->'ready'->>'email')::boolean, false) and em <> '' then ch := 'email';
    end if;
    if ch is not null then
      insert into message_queue (company_id, customer_id, kind, channel, to_addr, subject, body, send_after)
      values (p_company, cust, 'lead_reply', ch, case when ch = 'sms' then ph else em end, 'We got your request', body, now());
    end if;
  end if;
  return json_build_object('ok', true, 'status', st);
end $$;
revoke execute on function public.lead_create(uuid, jsonb, text, text) from public, anon, authenticated;

-- webhooks (Wix, WordPress, Zapier, Make, Google lead form ads): the secret key is the password
create or replace function public.lead_intake(p_key text, p jsonb, p_channel text default 'webhook', p_source text default 'website') returns json
language plpgsql security definer set search_path = public as $$
declare co uuid;
begin
  if length(coalesce(p_key, '')) < 24 then raise exception 'Unknown key'; end if;
  select company_id into co from company_settings where lead_sources->>'key' = p_key;
  if co is null then raise exception 'Unknown key'; end if;
  return public.lead_create(co, p, case when p_channel in ('webhook', 'google') then p_channel else 'webhook' end,
                            case when p_source in ('website', 'google_ads', 'meta_ads', 'facebook', 'instagram', 'other') then p_source else 'website' end);
end $$;

-- the paste-in Crewly form (/f/<form code>): the form code is public, so it only creates leads
create or replace function public.lead_form_page(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare cs company_settings; co companies; t quote_templates; s jsonb;
begin
  select * into cs from company_settings where lead_sources->>'form_code' = p_code and length(coalesce(p_code, '')) >= 10;
  if cs.company_id is null then return null; end if;
  select * into co from companies where id = cs.company_id;
  select * into t from quote_templates where company_id = cs.company_id and is_default limit 1;
  s := cs.lead_sources;
  return json_build_object('company', co.name,
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color) end,
    'services', coalesce(s->'services', '[]'::jsonb), 'thanks', coalesce(s->>'thanks_text', ''),
    'booking_url', case when coalesce((s->>'show_booking')::boolean, true) and co.booking_slug is not null and coalesce((cs.pricing->'booking'->>'on')::boolean, false)
                        then '/book/' || co.booking_slug end);
end $$;
create or replace function public.lead_form_submit(p_code text, p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare co uuid;
begin
  if coalesce(p->>'website_url', '') <> '' then return json_build_object('ok', true); end if; -- honeypot: bots fill every box
  select company_id into co from company_settings where lead_sources->>'form_code' = p_code and length(coalesce(p_code, '')) >= 10;
  if co is null then raise exception 'This form is not active'; end if;
  if coalesce(p->>'name', '') = '' then raise exception 'Please add your name'; end if;
  if length(public.phone10(p->>'phone')) < 10 and coalesce(p->>'email', '') = '' then raise exception 'Please add a phone number or email'; end if;
  return public.lead_create(co, p - 'test', 'form', 'website');
end $$;

-- online booking with the ad tracking it arrived with
create or replace function public.submit_booking_tracked(p_slug text, p jsonb, p_tracking jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare res json;
begin
  perform set_config('crewly.tracking', coalesce(p_tracking, '{}'::jsonb)::text, true);
  res := public.submit_booking_checked(p_slug, p);
  perform set_config('crewly.tracking', '', true);
  return res;
end $$;
grant execute on function public.lead_intake(text, jsonb, text, text), public.lead_form_page(text), public.lead_form_submit(text, jsonb),
  public.submit_booking_tracked(text, jsonb, jsonb) to anon, authenticated;

-- Settings → Lead sources: make or reset the keys
create or replace function public.lead_keys(p_reset text default null) returns json
language plpgsql security definer set search_path = public as $$
declare co uuid := public.my_company_id(); s jsonb;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can see these'; end if;
  insert into company_settings (company_id) values (co) on conflict (company_id) do nothing;
  select lead_sources into s from company_settings where company_id = co;
  s := coalesce(s, '{}'::jsonb);
  if s->>'key' is null or p_reset = 'key' then s := s || jsonb_build_object('key', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')); end if;
  if s->>'form_code' is null or p_reset = 'form' then s := s || jsonb_build_object('form_code', left(replace(gen_random_uuid()::text, '-', ''), 14)); end if;
  update company_settings set lead_sources = s where company_id = co;
  return json_build_object('key', s->>'key', 'form_code', s->>'form_code');
end $$;
create or replace function public.lead_test() returns json
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Not allowed'; end if;
  return public.lead_create(public.my_company_id(), '{"name": "Test Lead", "phone": "000-000-0000", "message": "This is a test", "test": true}'::jsonb, 'test', 'website');
end $$;
grant execute on function public.lead_keys(text), public.lead_test() to authenticated;

-- ---------- fill the board once, from what's already here ----------
do $$
declare co record;
begin
  for co in select id from companies c where not exists (select 1 from opportunities o where o.company_id = c.id) loop
    -- leads from the last 90 days with no quote or job yet
    insert into opportunities (company_id, customer_id, stage, source, source_detail, created_at, moved_at, owner_id)
    select cu.company_id, cu.id, 'new', coalesce(nullif(cu.lead_source, ''), 'other'), coalesce(cu.lead_source_detail, ''), cu.created_at, cu.created_at, cu.created_by
    from customers cu where cu.company_id = co.id and cu.created_at > now() - interval '90 days'
      and (to_jsonb(cu)->>'import_id') is null and not coalesce((to_jsonb(cu)->>'is_sample')::boolean, false)
      and not exists (select 1 from quotes q where q.customer_id = cu.id) and not exists (select 1 from jobs j where j.customer_id = cu.id);
    -- quotes out
    insert into opportunities (company_id, customer_id, stage, title, services, amount, quote_id, source, created_at, moved_at, owner_id)
    select distinct on (q.customer_id) q.company_id, q.customer_id, 'quoted', coalesce(q.title, ''), case when coalesce(q.service, '') <> '' then array[q.service] else '{}' end,
           q.total, q.id, coalesce(nullif(cu.lead_source, ''), 'repeat'), q.created_at, coalesce(q.sent_at, q.created_at), coalesce(q.salesperson_id, q.created_by)
    from quotes q join customers cu on cu.id = q.customer_id
    where q.company_id = co.id and q.status = 'sent' and (to_jsonb(q)->>'import_id') is null and not coalesce((to_jsonb(q)->>'is_sample')::boolean, false)
    order by q.customer_id, q.sent_at desc nulls last;
    -- won and lost in the last 30 days
    insert into opportunities (company_id, customer_id, stage, title, amount, quote_id, source, created_at, moved_at, won_at, lost_at, lost_reason, owner_id)
    select q.company_id, q.customer_id, case when q.status = 'accepted' then 'won' else 'lost' end, coalesce(q.title, ''), q.total, q.id,
           coalesce(nullif(cu.lead_source, ''), 'repeat'), q.created_at, coalesce(q.approved_at, q.declined_at, q.created_at),
           case when q.status = 'accepted' then q.approved_at end, case when q.status = 'declined' then q.declined_at end,
           case when q.status = 'declined' then 'Declined the quote' else '' end, coalesce(q.salesperson_id, q.created_by)
    from quotes q join customers cu on cu.id = q.customer_id
    where q.company_id = co.id and q.customer_id is not null and (to_jsonb(q)->>'import_id') is null and not coalesce((to_jsonb(q)->>'is_sample')::boolean, false)
      and ((q.status = 'accepted' and q.approved_at > now() - interval '30 days') or (q.status = 'declined' and q.declined_at > now() - interval '30 days'));
  end loop;
end $$;

notify pgrst, 'reload schema';
