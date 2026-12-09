-- 053: Client referral program and each client's own page (/my/<code>).
-- A client shares their link (/ref/<code>); the friend books; when the friend pays their first invoice (or their
-- first job is done) the client earns a credit that comes off their next invoice automatically.
-- Needs 050 (follow-ups) and 052 (reviews). Safe to run more than once.

-- { on, reward_type: fixed|percent, reward, cap, friend_on, friend_type, friend_reward, earn_on: paid|done, min_job,
--   stack, ask_after_review, ask_text_on, ask_days, ask_text, thanks_text, blast_text, terms }
alter table public.company_settings add column if not exists referrals jsonb not null default '{}'::jsonb;

alter table public.customers add column if not exists portal_code text;
alter table public.customers add column if not exists ref_code text;
alter table public.customers add column if not exists referred_by uuid references public.customers(id) on delete set null;
alter table public.customers add column if not exists portal_last_seen timestamptz;
alter table public.customers add column if not exists referral_asked_at timestamptz;
create unique index if not exists customers_portal_code_idx on public.customers(portal_code) where portal_code is not null;
create unique index if not exists customers_ref_code_idx on public.customers(ref_code) where ref_code is not null;
create index if not exists customers_referred_by_idx on public.customers(referred_by) where referred_by is not null;

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  referrer_id uuid not null references public.customers(id) on delete cascade,
  new_customer_id uuid references public.customers(id) on delete set null,
  friend_name text not null default '',
  friend_phone text not null default '',
  friend_email text not null default '',
  -- clicked: filled in the form, on their way to booking · requested: client added, no job yet · booked · earned ·
  -- applied (the credit was used) · void · already_client (no reward)
  status text not null default 'clicked' check (status in ('clicked', 'requested', 'booked', 'earned', 'applied', 'void', 'already_client')),
  source text not null default 'link' check (source in ('link', 'manual')),
  first_job_id uuid,
  first_invoice_id uuid,
  note text not null default '',
  created_at timestamptz not null default now(),
  booked_at timestamptz,
  earned_at timestamptz,
  voided_at timestamptz
);
create index if not exists referrals_company_idx on public.referrals(company_id, created_at desc);
create index if not exists referrals_referrer_idx on public.referrals(referrer_id);
create index if not exists referrals_new_idx on public.referrals(new_customer_id) where new_customer_id is not null;
alter table public.referrals enable row level security;
drop policy if exists "referrals read" on public.referrals;
create policy "referrals read" on public.referrals for select using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select on public.referrals to authenticated;

create table if not exists public.referral_credits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  referral_id uuid references public.referrals(id) on delete set null,
  kind text not null check (kind in ('referrer', 'friend', 'manual')),
  value_type text not null default 'fixed' check (value_type in ('fixed', 'percent')),
  value numeric(12, 2) not null check (value > 0),
  amount numeric(12, 2),                 -- what actually came off, once used
  status text not null default 'available' check (status in ('available', 'applied', 'void')),
  invoice_id uuid,
  note text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);
create index if not exists referral_credits_customer_idx on public.referral_credits(customer_id, status, created_at);
create index if not exists referral_credits_invoice_idx on public.referral_credits(invoice_id) where invoice_id is not null;
alter table public.referral_credits enable row level security;
drop policy if exists "referral credits read" on public.referral_credits;
create policy "referral credits read" on public.referral_credits for select using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select on public.referral_credits to authenticated;

alter table public.message_queue drop constraint if exists message_queue_kind_check;
alter table public.message_queue add constraint message_queue_kind_check
  check (kind in ('booked', 'moved', 'reminder', 'onway', 'signed', 'team_alert', 'confirm', 'rain', 'quote_nudge', 'invoice_reminder', 'rebook', 'appt_reminder', 'review_request', 'referral_ask', 'referral_thanks'));

-- ---------- helpers ----------
create or replace function public.referral_money(p_type text, p_value numeric) returns text language sql immutable as $$
  select case when p_type = 'percent' then trim(to_char(p_value, 'FM990.##')) || '%'
              else '$' || case when p_value = round(p_value) then to_char(p_value, 'FM999,990') else to_char(p_value, 'FM999,990.00') end end
$$;

-- a client's codes, made the first time they're needed
create or replace function public.customer_codes(p_customer uuid, out portal_code text, out ref_code text)
language plpgsql security definer set search_path = public as $$
declare tries int := 0;
begin
  select c.portal_code, c.ref_code into portal_code, ref_code from customers c where c.id = p_customer;
  if portal_code is null then
    portal_code := replace(gen_random_uuid()::text, '-', '') || left(replace(gen_random_uuid()::text, '-', ''), 8);
    update customers set portal_code = customer_codes.portal_code where id = p_customer;
  end if;
  while ref_code is null and tries < 10 loop
    tries := tries + 1;
    ref_code := upper(translate(left(replace(gen_random_uuid()::text, '-', ''), 8), '01', 'ZY'));
    begin
      update customers set ref_code = customer_codes.ref_code where id = p_customer;
    exception when unique_violation then ref_code := null;
    end;
  end loop;
end $$;
revoke execute on function public.customer_codes(uuid) from public, anon, authenticated;

-- the site address the links use (saved by Settings → Automatic follow-ups / Reviews / Referrals)
create or replace function public.company_site(p_company uuid) returns text language sql stable security definer set search_path = public as $$
  select rtrim(coalesce(nullif(cs.followups->>'site', ''), nullif(cs.referrals->>'site', ''), ''), '/') from company_settings cs where cs.company_id = p_company
$$;

create or replace function public.referral_alert(p_company uuid, p_title text, p_body text, p_link text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into app_alerts (company_id, user_id, kind, title, body, link)
  select p_company, p.id, 'referral', p_title, left(coalesce(p_body, ''), 200), p_link
  from profiles p where p.company_id = p_company and p.role in ('owner', 'manager');
exception when others then null;
end $$;

-- may this promotional message (the referral ask) go by text? STOP never; otherwise text consent or a text from them in 30 days
create or replace function public.referral_can_text(c customers) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(c.sms_consent, 'unknown') <> 'no' and length(public.phone10(c.phone)) >= 10
    and (c.sms_consent = 'yes' or exists (select 1 from messages m where m.customer_id = c.id and m.direction = 'in' and m.created_at > now() - interval '30 days'))
$$;

-- queue a text or email to a client (sms when allowed, else email). Returns the channel, or null.
create or replace function public.referral_send(c customers, p_kind text, p_body text, p_subject text, p_promo boolean) returns text
language plpgsql security definer set search_path = public as $$
declare f jsonb; ch text;
begin
  if c.no_auto then return null; end if;
  select cs.followups into f from company_settings cs where cs.company_id = c.company_id;
  if coalesce((f->'ready'->>'sms')::boolean, false) and (case when p_promo then public.referral_can_text(c) else public.followup_can_text(c, true) end) then ch := 'sms';
  elsif coalesce((f->'ready'->>'email')::boolean, false) and coalesce(c.email, '') like '%@%' then ch := 'email';
  else return null;
  end if;
  insert into message_queue (company_id, customer_id, kind, channel, to_addr, subject, body, send_after)
  values (c.company_id, c.id, p_kind, ch, case when ch = 'sms' then c.phone else c.email end, p_subject, p_body, now());
  return ch;
end $$;
revoke execute on function public.referral_send(customers, text, text, text, boolean) from public, anon, authenticated;

-- {portal} in any text or email we send becomes the client's own page link
create or replace function public.fill_portal_link() returns trigger
language plpgsql security definer set search_path = public as $$
declare code text; site text;
begin
  if new.customer_id is null or position('{portal}' in coalesce(new.body, '')) = 0 then return new; end if;
  select portal_code into code from public.customer_codes(new.customer_id);
  site := public.company_site(new.company_id);
  new.body := replace(new.body, '{portal}', case when site <> '' then site || '/my/' || code else '' end);
  return new;
end $$;
drop trigger if exists message_queue_portal on public.message_queue;
create trigger message_queue_portal before insert on public.message_queue for each row execute function public.fill_portal_link();
drop trigger if exists followups_portal on public.followups;
create trigger followups_portal before insert or update of body on public.followups for each row execute function public.fill_portal_link();

-- ---------- a referral becomes a client, books, and earns ----------
create or replace function public.referral_link_client(p_ref uuid, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r referrals; s jsonb; who text;
begin
  select * into r from referrals where id = p_ref;
  select cs.referrals into s from company_settings cs where cs.company_id = r.company_id;
  select name into who from customers where id = r.referrer_id;
  update referrals set new_customer_id = p_customer, status = 'requested' where id = r.id and status = 'clicked';
  update customers set referred_by = r.referrer_id, lead_source = 'referral', lead_source_detail = coalesce(who, '') where id = p_customer and referred_by is null;
  if coalesce((s->>'friend_on')::boolean, false) and coalesce((s->>'friend_reward')::numeric, 0) > 0
     and not exists (select 1 from referral_credits x where x.referral_id = r.id and x.kind = 'friend') then
    insert into referral_credits (company_id, customer_id, referral_id, kind, value_type, value, note)
    values (r.company_id, p_customer, r.id, 'friend', coalesce(nullif(s->>'friend_type', ''), 'fixed'), (s->>'friend_reward')::numeric,
            'Welcome discount (referred by ' || coalesce(split_part(who, ' ', 1), 'a client') || ')');
  end if;
end $$;
revoke execute on function public.referral_link_client(uuid, uuid) from public, anon, authenticated;

create or replace function public.referral_earn(p_customer uuid, p_amount numeric, p_job uuid, p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r referrals; s jsonb; c customers; friend customers; amt numeric; used numeric; body text; site text; code text;
begin
  select * into r from referrals where new_customer_id = p_customer and status in ('requested', 'booked') order by created_at limit 1;
  if r.id is null then return; end if;
  select cs.referrals into s from company_settings cs where cs.company_id = r.company_id;
  if not coalesce((s->>'on')::boolean, false) then return; end if;
  if coalesce(p_amount, 0) < coalesce((s->>'min_job')::numeric, 0) then return; end if;
  amt := coalesce((s->>'reward')::numeric, 25);
  -- yearly cap (dollar rewards)
  if coalesce(s->>'reward_type', 'fixed') = 'fixed' and coalesce((s->>'cap')::numeric, 0) > 0 then
    select coalesce(sum(value), 0) into used from referral_credits
    where customer_id = r.referrer_id and kind = 'referrer' and status <> 'void' and created_at >= date_trunc('year', now());
    amt := least(amt, (s->>'cap')::numeric - used);
  end if;
  update referrals set status = 'earned', earned_at = now(), first_job_id = coalesce(first_job_id, p_job), first_invoice_id = coalesce(first_invoice_id, p_invoice),
    note = case when amt <= 0 then 'Yearly limit reached, no credit' else note end
  where id = r.id;
  if amt <= 0 then return; end if;
  insert into referral_credits (company_id, customer_id, referral_id, kind, value_type, value, note)
  values (r.company_id, r.referrer_id, r.id, 'referrer', coalesce(nullif(s->>'reward_type', ''), 'fixed'), amt, 'For referring a friend');
  -- thank-you to the referrer
  select * into c from customers where id = r.referrer_id;
  select * into friend from customers where id = p_customer;
  select portal_code into code from public.customer_codes(c.id);
  site := public.company_site(r.company_id);
  body := public.followup_fill(coalesce(nullif(s->>'thanks_text', ''), 'Thanks {first}! {friend} just booked with {company}, so you''ve got {reward} off your next invoice. {link}'),
    jsonb_build_object('first', coalesce(nullif(split_part(trim(c.name), ' ', 1), ''), 'there'), 'friend', coalesce(nullif(split_part(trim(friend.name), ' ', 1), ''), 'your friend'),
      'company', (select name from companies where id = r.company_id), 'reward', public.referral_money(coalesce(nullif(s->>'reward_type', ''), 'fixed'), amt),
      'link', case when site <> '' then site || '/my/' || code else '' end));
  perform public.referral_send(c, 'referral_thanks', body, 'Thank you for the referral', false);
end $$;
revoke execute on function public.referral_earn(uuid, numeric, uuid, uuid) from public, anon, authenticated;

create or replace function public.referral_jobs_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare r referrals; p text; s jsonb; who text; friend text;
begin
  if new.customer_id is null then return null; end if;
  if tg_op = 'INSERT' then
    -- booked online after tapping a referral link: match the friend by phone
    if coalesce(new.booked_online, false) and not exists (select 1 from referrals where new_customer_id = new.customer_id) then
      select public.phone10(phone) into p from customers where id = new.customer_id;
      if length(coalesce(p, '')) = 10 then
        select * into r from referrals where company_id = new.company_id and status = 'clicked' and public.phone10(friend_phone) = p
          and created_at > now() - interval '30 days' order by created_at desc limit 1;
        if r.id is not null then perform public.referral_link_client(r.id, new.customer_id); end if;
      end if;
    end if;
    select * into r from referrals where new_customer_id = new.customer_id and status = 'requested' limit 1;
    if r.id is not null then
      update referrals set status = 'booked', booked_at = now(), first_job_id = new.id where id = r.id;
      select name into who from customers where id = r.referrer_id;
      select name into friend from customers where id = new.customer_id;
      perform public.referral_alert(new.company_id, coalesce(split_part(who, ' ', 1), 'A client') || ' referred ' || coalesce(split_part(friend, ' ', 1), 'someone'),
        coalesce(split_part(friend, ' ', 1), 'They') || ' booked ' || coalesce(nullif(public.followup_service_label(new.company_id, new.service), ''), 'a job')
          || case when new.scheduled_on is not null then ' for ' || to_char(new.scheduled_on, 'Dy Mon DD') else '' end || '.', '/customers/' || new.customer_id);
    end if;
  elsif new.status = 'done' and old.status is distinct from 'done' then
    select cs.referrals into s from company_settings cs where cs.company_id = new.company_id;
    if coalesce(s->>'earn_on', 'paid') = 'done' then perform public.referral_earn(new.customer_id, coalesce(new.price, 0), new.id, null); end if;
  end if;
  return null;
end $$;
drop trigger if exists referral_jobs on public.jobs;
create trigger referral_jobs after insert or update of status on public.jobs for each row execute function public.referral_jobs_trg();

-- ---------- credits come off invoices by themselves ----------
create or replace function public.referral_invoice_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare cr referral_credits; amt numeric; s jsonb; n int := 0; label text;
begin
  if new.customer_id is null then return new; end if;
  -- void or a credit line removed by hand: the credit comes back
  if tg_op = 'UPDATE' then
    update referral_credits x set status = 'available', invoice_id = null, amount = null, applied_at = null
    where x.invoice_id = new.id and x.status = 'applied'
      and (new.status = 'void' or not exists (select 1 from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) it where it->>'credit_id' = x.id::text));
    update referrals rf set status = 'earned' where rf.status = 'applied'
      and exists (select 1 from referral_credits x where x.referral_id = rf.id and x.kind = 'referrer' and x.status = 'available');
  end if;
  -- apply when the invoice is created, or when a draft is sent
  if new.status in ('void', 'paid') or (to_jsonb(new)->>'import_id') is not null or coalesce((to_jsonb(new)->>'is_sample')::boolean, false) then return new; end if;
  if not (tg_op = 'INSERT' or (old.status = 'draft' and new.status <> 'draft')) then return new; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(new.items, '[]'::jsonb)) it where it ? 'credit_id') then return new; end if;
  select cs.referrals into s from company_settings cs where cs.company_id = new.company_id;
  for cr in select * from referral_credits where customer_id = new.customer_id and status = 'available' order by (kind = 'friend') desc, created_at loop
    exit when n >= 1 and not coalesce((s->>'stack')::boolean, false);
    exit when coalesce(new.subtotal, 0) <= 0;
    amt := case when cr.value_type = 'percent' then round(new.subtotal * cr.value / 100, 2) else cr.value end;
    amt := least(amt, new.subtotal);
    continue when amt <= 0;
    label := case cr.kind when 'friend' then 'Welcome discount' when 'referrer' then 'Referral credit' else 'Credit' end
             || case when cr.value_type = 'percent' then ' (' || public.referral_money('percent', cr.value) || ')' else '' end;
    new.items := coalesce(new.items, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('id', 'rc' || left(replace(cr.id::text, '-', ''), 8), 'description', label, 'qty', 1, 'price', -amt, 'credit_id', cr.id));
    new.tax := greatest(0, round(coalesce(new.tax, 0) - amt * coalesce(new.tax_rate, 0), 2));
    new.subtotal := round(new.subtotal - amt, 2);
    new.total := round(new.subtotal + new.tax, 2);
    update referral_credits set status = 'applied', amount = amt, invoice_id = new.id, applied_at = now() where id = cr.id;
    if cr.kind = 'referrer' then update referrals set status = 'applied' where id = cr.referral_id and status = 'earned'; end if;
    n := n + 1;
  end loop;
  return new;
end $$;
drop trigger if exists referral_invoice on public.invoices;
create trigger referral_invoice before insert or update on public.invoices for each row execute function public.referral_invoice_trg();

create or replace function public.referral_invoice_after_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare s jsonb;
begin
  if tg_op = 'DELETE' then
    update referral_credits set status = 'available', invoice_id = null, amount = null, applied_at = null where invoice_id = old.id and status = 'applied';
    return null;
  end if;
  -- the referred client paid: the person who referred them earns their reward
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status is distinct from 'paid') and new.customer_id is not null then
    select cs.referrals into s from company_settings cs where cs.company_id = new.company_id;
    if coalesce(s->>'earn_on', 'paid') = 'paid' then perform public.referral_earn(new.customer_id, coalesce(new.total, 0) + coalesce((select sum(amount) from referral_credits where invoice_id = new.id), 0), new.job_id, new.id); end if;
  end if;
  return null;
end $$;
drop trigger if exists referral_invoice_after on public.invoices;
create trigger referral_invoice_after after insert or update of status or delete on public.invoices for each row execute function public.referral_invoice_after_trg();

-- ---------- public pages ----------
-- /ref/<code>: who sent them and what they get
create or replace function public.ref_landing(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare c customers; co companies; cs company_settings; s jsonb; t quote_templates;
begin
  if length(coalesce(p_code, '')) < 6 then return null; end if;
  select * into c from customers where ref_code = upper(trim(p_code));
  if c.id is null then return null; end if;
  select * into co from companies where id = c.company_id;
  select * into cs from company_settings where company_id = c.company_id;
  s := coalesce(cs.referrals, '{}'::jsonb);
  if not coalesce((s->>'on')::boolean, false) then return json_build_object('closed', true, 'company', co.name); end if;
  select * into t from quote_templates where company_id = c.company_id and is_default limit 1;
  return json_build_object('company', co.name, 'referrer', coalesce(nullif(split_part(trim(c.name), ' ', 1), ''), 'A friend'),
    'friend_reward', case when coalesce((s->>'friend_on')::boolean, false) and coalesce((s->>'friend_reward')::numeric, 0) > 0
                          then public.referral_money(coalesce(nullif(s->>'friend_type', ''), 'fixed'), (s->>'friend_reward')::numeric) end,
    'booking', co.booking_slug is not null and coalesce((cs.pricing->'booking'->>'on')::boolean, false),
    'terms', coalesce(s->>'terms', ''),
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color) end);
end $$;

-- the friend fills in their details. Online booking on: off to the booking page with them filled in.
-- Off: they become a client with a quote request. Already a client (or the referrer themselves): no reward.
create or replace function public.ref_claim(p_code text, p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare c customers; co companies; cs company_settings; s jsonb; nm text; ph text; em text; addr text; notes text;
  existing uuid; rid uuid; cust uuid; tok text; booking boolean; st text := 'clicked';
begin
  select * into c from customers where ref_code = upper(trim(coalesce(p_code, '')));
  if c.id is null then raise exception 'This link is not active'; end if;
  select * into co from companies where id = c.company_id;
  select * into cs from company_settings where company_id = c.company_id;
  s := coalesce(cs.referrals, '{}'::jsonb);
  if not coalesce((s->>'on')::boolean, false) then raise exception 'This referral program has ended'; end if;
  nm := left(trim(coalesce(p->>'name', '')), 80); ph := left(trim(coalesce(p->>'phone', '')), 30);
  em := lower(left(trim(coalesce(p->>'email', '')), 120)); addr := left(trim(coalesce(p->>'address', '')), 200); notes := left(coalesce(p->>'notes', ''), 1000);
  if length(nm) < 2 then raise exception 'Please add your name'; end if;
  if length(public.phone10(ph)) < 10 then raise exception 'Please add a phone number we can reach you at'; end if;
  if exists (select 1 from referrals where company_id = c.company_id and public.phone10(friend_phone) = public.phone10(ph) and created_at > now() - interval '2 minutes') then
    raise exception 'Got it already. Thanks!';
  end if;
  booking := co.booking_slug is not null and coalesce((cs.pricing->'booking'->>'on')::boolean, false);
  if not booking and length(addr) < 5 then raise exception 'Please add the address for the job'; end if;
  -- already a client, or referring themselves?
  select id into existing from customers x where x.company_id = c.company_id and (public.phone10(x.phone) = public.phone10(ph) or (em <> '' and lower(x.email) = em)) limit 1;
  if existing = c.id or public.phone10(c.phone) = public.phone10(ph) or (em <> '' and lower(coalesce(c.email, '')) = em)
     or (addr <> '' and lower(regexp_replace(addr, '\W', '', 'g')) = lower(regexp_replace(coalesce(c.address, ''), '\W', '', 'g'))) then
    st := 'void';
  elsif existing is not null then
    st := 'already_client';
  end if;
  insert into referrals (company_id, referrer_id, new_customer_id, friend_name, friend_phone, friend_email, status, note, voided_at)
  values (c.company_id, c.id, existing, nm, ph, em, st, case st when 'void' then 'Referred themselves' when 'already_client' then 'Already a client' else '' end,
          case when st = 'void' then now() end)
  returning id into rid;
  if st = 'already_client' then
    perform public.referral_alert(c.company_id, split_part(c.name, ' ', 1) || ' referred ' || split_part(nm, ' ', 1) || ' (already a client)', 'No reward. They may want more work: ' || ph, '/customers/' || existing);
  end if;
  if booking then
    tok := replace(gen_random_uuid()::text, '-', '');
    insert into booking_links (token, company_id, phone, name, customer_id, answers) values (tok, c.company_id, ph, nm, existing, '{}'::jsonb);
    return json_build_object('ok', true, 'booking_url', '/book/' || co.booking_slug || '?t=' || tok);
  end if;
  -- no online booking: a client with a quote request
  if st = 'clicked' then
    insert into customers (company_id, name, phone, email, address, notes, lead_source, lead_source_detail, referred_by)
    values (c.company_id, nm, ph, em, addr, notes, 'referral', c.name, c.id) returning id into cust;
    perform public.referral_link_client(rid, cust);
    perform public.referral_alert(c.company_id, 'Referral: ' || nm, split_part(c.name, ' ', 1) || ' sent them. ' || coalesce(nullif(notes, ''), 'Wants a quote.'), '/customers/' || cust);
  end if;
  return json_build_object('ok', true, 'company', co.name);
end $$;

-- /my/<code>: the client's own page
create or replace function public.portal_page(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare c customers; co companies; cs company_settings; s jsonb; t quote_templates; booking boolean; avail numeric;
begin
  if length(coalesce(p_code, '')) < 24 then return null; end if;
  select * into c from customers where portal_code = p_code;
  if c.id is null then return null; end if;
  update customers set portal_last_seen = now() where id = c.id;
  perform public.customer_codes(c.id);
  select * into c from customers where id = c.id;
  select * into co from companies where id = c.company_id;
  select * into cs from company_settings where company_id = c.company_id;
  s := coalesce(cs.referrals, '{}'::jsonb);
  select * into t from quote_templates where company_id = c.company_id and is_default limit 1;
  booking := co.booking_slug is not null and coalesce((cs.pricing->'booking'->>'on')::boolean, false);
  select coalesce(sum(case when value_type = 'fixed' then value else 0 end), 0) into avail from referral_credits where customer_id = c.id and status = 'available';
  return json_build_object(
    'company', co.name, 'first', coalesce(nullif(split_part(trim(c.name), ' ', 1), ''), ''),
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color) end,
    'referrals_on', coalesce((s->>'on')::boolean, false),
    'ref_code', c.ref_code,
    'reward', public.referral_money(coalesce(nullif(s->>'reward_type', ''), 'fixed'), coalesce((s->>'reward')::numeric, 25)),
    'friend_reward', case when coalesce((s->>'friend_on')::boolean, false) and coalesce((s->>'friend_reward')::numeric, 0) > 0
                          then public.referral_money(coalesce(nullif(s->>'friend_type', ''), 'fixed'), (s->>'friend_reward')::numeric) end,
    'terms', coalesce(s->>'terms', ''),
    'referred', coalesce((select json_agg(json_build_object('name', coalesce(nullif(split_part(trim(coalesce(nc.name, r.friend_name)), ' ', 1), ''), 'Friend'),
                   'status', r.status, 'at', r.created_at) order by r.created_at desc)
                 from referrals r left join customers nc on nc.id = r.new_customer_id
                 where r.referrer_id = c.id and r.status not in ('clicked', 'void')), '[]'::json),
    'credit_available', avail,
    'credit_percent', (select max(value) from referral_credits where customer_id = c.id and status = 'available' and value_type = 'percent'),
    'credits', coalesce((select json_agg(json_build_object('kind', x.kind, 'value', public.referral_money(x.value_type, x.value), 'amount', x.amount, 'status', x.status,
                   'invoice', (select number from invoices where id = x.invoice_id), 'at', coalesce(x.applied_at, x.created_at), 'note', x.note) order by x.created_at desc)
                 from referral_credits x where x.customer_id = c.id and x.status <> 'void'), '[]'::json),
    'visits', coalesce((select json_agg(json_build_object('date', j.scheduled_on, 'time', to_char(j.start_time, 'HH24:MI'), 'service', public.followup_service_label(j.company_id, j.service))
                 order by j.scheduled_on, j.start_time)
                 from jobs j where j.customer_id = c.id and j.scheduled_on >= (now() at time zone 'America/Toronto')::date and j.status not in ('done', 'cancelled')), '[]'::json),
    'remind_code', c.remind_code,
    'quotes', coalesce((select json_agg(json_build_object('token', q.token, 'title', coalesce(nullif(q.title, ''), 'Quote'), 'total', q.total) order by q.sent_at desc)
                 from quotes q where q.customer_id = c.id and q.status = 'sent'), '[]'::json),
    'invoices', coalesce((select json_agg(json_build_object('token', i.token, 'number', i.number, 'balance', i.total - coalesce(i.amount_paid, 0), 'due', i.due_date) order by i.due_date)
                 from invoices i where i.customer_id = c.id and i.status in ('sent', 'partially_paid', 'overdue') and i.total - coalesce(i.amount_paid, 0) > 0.009), '[]'::json),
    'booking', booking);
end $$;

-- "Request more work": the booking page with their name and phone filled in
create or replace function public.portal_book(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare c customers; co companies; tok text;
begin
  select * into c from customers where portal_code = p_code and length(coalesce(p_code, '')) >= 24;
  if c.id is null then raise exception 'This link has expired'; end if;
  select * into co from companies where id = c.company_id;
  if co.booking_slug is null then raise exception 'Online booking is off. Text or call us instead.'; end if;
  tok := replace(gen_random_uuid()::text, '-', '');
  insert into booking_links (token, company_id, phone, name, customer_id, answers) values (tok, c.company_id, coalesce(c.phone, ''), c.name, c.id, '{}'::jsonb);
  return '/book/' || co.booking_slug || '?t=' || tok;
end $$;

-- the review page: after 5 stars, the client's referral card
create or replace function public.review_referral(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare rr review_requests; s jsonb; pc text; rc text;
begin
  select * into rr from review_requests where code = p_code and length(coalesce(p_code, '')) >= 16 and created_at > now() - interval '60 days';
  if rr.id is null or rr.customer_id is null then return null; end if;
  select cs.referrals into s from company_settings cs where cs.company_id = rr.company_id;
  if not coalesce((s->>'on')::boolean, false) or not coalesce((s->>'ask_after_review')::boolean, true) then return null; end if;
  select portal_code, ref_code into pc, rc from public.customer_codes(rr.customer_id);
  return json_build_object('portal_code', pc, 'ref_code', rc,
    'reward', public.referral_money(coalesce(nullif(s->>'reward_type', ''), 'fixed'), coalesce((s->>'reward')::numeric, 25)),
    'friend_reward', case when coalesce((s->>'friend_on')::boolean, false) and coalesce((s->>'friend_reward')::numeric, 0) > 0
                          then public.referral_money(coalesce(nullif(s->>'friend_type', ''), 'fixed'), (s->>'friend_reward')::numeric) end);
end $$;
grant execute on function public.ref_landing(text), public.ref_claim(text, jsonb), public.portal_page(text), public.portal_book(text), public.review_referral(text) to anon, authenticated;

-- ---------- the 5-minute run: "know someone?" a few days after a 5-star review ----------
create or replace function public.referrals_tick(p_company uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare co record; s jsonb; f jsonb; site text; r record; c customers; pc text; n int := 0; body text;
begin
  for co in select cs.company_id, cs.referrals, cs.followups, cp.name from company_settings cs join companies cp on cp.id = cs.company_id
            where (p_company is null or cs.company_id = p_company) and coalesce((cs.referrals->>'on')::boolean, false)
              and coalesce((cs.referrals->>'ask_text_on')::boolean, false) loop
    s := co.referrals; f := coalesce(co.followups, '{}'::jsonb);
    site := public.company_site(co.company_id);
    continue when site = '';
    -- only during the normal sending hours
    continue when public.followup_window(now(), false, f->>'start', f->>'end') > now() + interval '1 minute';
    for r in select distinct on (rr.customer_id) rr.customer_id from review_requests rr join customers cu on cu.id = rr.customer_id
             where rr.company_id = co.company_id and rr.stars = 5
               and rr.rated_at < now() - make_interval(days => coalesce((s->>'ask_days')::int, 3))
               and rr.rated_at > now() - make_interval(days => coalesce((s->>'ask_days')::int, 3) + 7)
               and cu.referral_asked_at is null and not cu.no_auto loop
      select * into c from customers where id = r.customer_id;
      select portal_code into pc from public.customer_codes(c.id);
      body := public.followup_fill(coalesce(nullif(s->>'ask_text', ''), 'Hi {first}, thanks again for the 5 stars! Know someone who''d like the same? Share your link and {offer}: {link}'),
        jsonb_build_object('first', coalesce(nullif(split_part(trim(c.name), ' ', 1), ''), 'there'), 'company', co.name,
          'reward', public.referral_money(coalesce(nullif(s->>'reward_type', ''), 'fixed'), coalesce((s->>'reward')::numeric, 25)),
          'friend_reward', coalesce(public.referral_money(coalesce(nullif(s->>'friend_type', ''), 'fixed'), nullif((s->>'friend_reward')::numeric, 0)), ''),
          'offer', case when coalesce((s->>'friend_on')::boolean, false) and coalesce((s->>'friend_reward')::numeric, 0) > 0 then 'you both save' else 'get ' || public.referral_money(coalesce(nullif(s->>'reward_type', ''), 'fixed'), coalesce((s->>'reward')::numeric, 25)) || ' off' end,
          'link', site || '/my/' || pc));
      update customers set referral_asked_at = now() where id = c.id;
      if public.referral_send(c, 'referral_ask', body, 'Know someone who''d like the same?', true) is not null then n := n + 1; end if;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function public.referrals_tick(uuid) from public, anon, authenticated;

-- ---------- for the app ----------
create or replace function public.referral_portal_link(p_customer uuid, p_reset boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare pc text; rc text;
begin
  if not exists (select 1 from customers where id = p_customer and company_id = public.my_company_id()) then raise exception 'Not found'; end if;
  if p_reset then
    if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can reset a client''s link'; end if;
    update customers set portal_code = null where id = p_customer;
  end if;
  select portal_code, ref_code into pc, rc from public.customer_codes(p_customer);
  return json_build_object('portal_code', pc, 'ref_code', rc);
end $$;

-- a client page: who referred them, who they referred, credit
create or replace function public.referral_client(p_customer uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'referred_by', (select json_build_object('id', b.id, 'name', b.name) from customers c join customers b on b.id = c.referred_by where c.id = p_customer),
    'count', (select count(*) from referrals where referrer_id = p_customer and status not in ('clicked', 'void', 'already_client')),
    'revenue', (select coalesce(sum(i.amount_paid), 0) from referrals r join invoices i on i.customer_id = r.new_customer_id
                where r.referrer_id = p_customer and r.status in ('requested', 'booked', 'earned', 'applied')),
    'credit', (select coalesce(sum(value), 0) from referral_credits where customer_id = p_customer and status = 'available' and value_type = 'fixed'),
    'credit_percent', (select max(value) from referral_credits where customer_id = p_customer and status = 'available' and value_type = 'percent'),
    'portal_last_seen', (select portal_last_seen from customers where id = p_customer))
  where exists (select 1 from customers where id = p_customer and company_id = public.my_company_id())
$$;

-- "Referred by…" set by hand
create or replace function public.referral_add_manual(p_referrer uuid, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare rid uuid; s jsonb; paid record; done record;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can do this'; end if;
  if p_referrer = p_customer then raise exception 'A client can''t refer themselves'; end if;
  if not exists (select 1 from customers where id = p_referrer and company_id = public.my_company_id())
     or not exists (select 1 from customers where id = p_customer and company_id = public.my_company_id()) then raise exception 'Not found'; end if;
  if exists (select 1 from referrals where new_customer_id = p_customer and status not in ('void', 'already_client')) then raise exception 'This client already has a referrer'; end if;
  insert into referrals (company_id, referrer_id, friend_name, friend_phone, friend_email, status, source)
  select company_id, p_referrer, name, coalesce(phone, ''), coalesce(email, ''), 'clicked', 'manual' from customers where id = p_customer returning id into rid;
  perform public.referral_link_client(rid, p_customer);
  if exists (select 1 from jobs where customer_id = p_customer) then
    update referrals set status = 'booked', booked_at = now(), first_job_id = (select id from jobs where customer_id = p_customer order by created_at limit 1) where id = rid;
  end if;
  -- already met the rule: the reward goes out now
  select cs.referrals into s from company_settings cs where cs.company_id = public.my_company_id();
  if coalesce(s->>'earn_on', 'paid') = 'paid' then
    select id, total, job_id into paid from invoices where customer_id = p_customer and status = 'paid' order by paid_at nulls last limit 1;
    if paid.id is not null then perform public.referral_earn(p_customer, paid.total, paid.job_id, paid.id); end if;
  else
    select id, price into done from jobs where customer_id = p_customer and status = 'done' order by completed_at nulls last limit 1;
    if done.id is not null then perform public.referral_earn(p_customer, coalesce(done.price, 0), done.id, null); end if;
  end if;
end $$;

create or replace function public.referral_void(p_referral uuid, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can do this'; end if;
  update referrals set status = 'void', voided_at = now(), note = left(coalesce(nullif(p_note, ''), 'Voided'), 300)
  where id = p_referral and company_id = public.my_company_id();
  if not found then raise exception 'Not found'; end if;
  update referral_credits set status = 'void', note = note || ' (voided)' where referral_id = p_referral and status = 'available';
end $$;

create or replace function public.referral_give_credit(p_customer uuid, p_amount numeric, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can do this'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter an amount'; end if;
  if not exists (select 1 from customers where id = p_customer and company_id = public.my_company_id()) then raise exception 'Not found'; end if;
  insert into referral_credits (company_id, customer_id, kind, value_type, value, note, created_by)
  values (public.my_company_id(), p_customer, 'manual', 'fixed', round(p_amount, 2), left(coalesce(nullif(p_note, ''), 'Credit'), 200), auth.uid());
end $$;

create or replace function public.referral_credit_void(p_credit uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can do this'; end if;
  update referral_credits set status = 'void' where id = p_credit and company_id = public.my_company_id() and status = 'available';
  if not found then raise exception 'Only unused credits can be removed'; end if;
end $$;

-- "Send to all clients now": p_send = false only counts
create or replace function public.referral_blast(p_send boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare co uuid := public.my_company_id(); s jsonb; f jsonb; site text; c customers; pc text; body text; ch text;
  n_sms int := 0; n_email int := 0; n_none int := 0; nm text;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can do this'; end if;
  select cs.referrals, cs.followups into s, f from company_settings cs where cs.company_id = co;
  if not coalesce((s->>'on')::boolean, false) then raise exception 'Turn referrals on and save first'; end if;
  site := public.company_site(co);
  if site = '' then raise exception 'Save these settings once from the app first'; end if;
  select name into nm from companies where id = co;
  for c in select * from customers x where x.company_id = co and not x.no_auto and not coalesce((to_jsonb(x)->>'is_sample')::boolean, false) loop
    if coalesce((f->'ready'->>'sms')::boolean, false) and public.referral_can_text(c) then ch := 'sms';
    elsif coalesce((f->'ready'->>'email')::boolean, false) and coalesce(c.email, '') like '%@%' then ch := 'email';
    else n_none := n_none + 1; continue;
    end if;
    if ch = 'sms' then n_sms := n_sms + 1; else n_email := n_email + 1; end if;
    if p_send then
      select portal_code into pc from public.customer_codes(c.id);
      body := public.followup_fill(coalesce(nullif(s->>'blast_text', ''), 'Hi {first}, it''s {company}. Know someone who needs us? Share your link and {offer}: {link}'),
        jsonb_build_object('first', coalesce(nullif(split_part(trim(c.name), ' ', 1), ''), 'there'), 'company', nm,
          'reward', public.referral_money(coalesce(nullif(s->>'reward_type', ''), 'fixed'), coalesce((s->>'reward')::numeric, 25)),
          'friend_reward', coalesce(public.referral_money(coalesce(nullif(s->>'friend_type', ''), 'fixed'), nullif((s->>'friend_reward')::numeric, 0)), ''),
          'offer', case when coalesce((s->>'friend_on')::boolean, false) and coalesce((s->>'friend_reward')::numeric, 0) > 0 then 'you both save' else 'get ' || public.referral_money(coalesce(nullif(s->>'reward_type', ''), 'fixed'), coalesce((s->>'reward')::numeric, 25)) || ' off' end,
          'link', site || '/my/' || pc));
      perform public.referral_send(c, 'referral_ask', body, 'Know someone who needs ' || nm || '?', true);
      update customers set referral_asked_at = now() where id = c.id;
    end if;
  end loop;
  return json_build_object('sms', n_sms, 'email', n_email, 'none', n_none, 'sent', p_send);
end $$;

create or replace function public.referral_stats() returns json
language sql stable security definer set search_path = public as $$
  with r as (select * from referrals where company_id = public.my_company_id() and status not in ('clicked', 'void', 'already_client')),
  m as (select * from r where created_at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto')
  select json_build_object(
    'month', json_build_object('referrals', (select count(*) from m),
      'revenue', (select coalesce(sum(i.amount_paid), 0) from m join invoices i on i.customer_id = m.new_customer_id)),
    'all', json_build_object('referrals', (select count(*) from r), 'booked', (select count(*) from r where status in ('booked', 'earned', 'applied')),
      'jobs', (select count(*) from r join jobs j on j.customer_id = r.new_customer_id),
      'revenue', (select coalesce(sum(i.amount_paid), 0) from r join invoices i on i.customer_id = r.new_customer_id)),
    'credits', json_build_object(
      'pending', (select count(*) from r where status in ('requested', 'booked')),
      'available', (select coalesce(sum(value), 0) from referral_credits where company_id = public.my_company_id() and status = 'available' and value_type = 'fixed'),
      'used', (select coalesce(sum(amount), 0) from referral_credits where company_id = public.my_company_id() and status = 'applied')))
$$;
grant execute on function public.referral_portal_link(uuid, boolean), public.referral_client(uuid), public.referral_add_manual(uuid, uuid),
  public.referral_void(uuid, text), public.referral_give_credit(uuid, numeric, text), public.referral_credit_void(uuid),
  public.referral_blast(boolean), public.referral_stats() to authenticated;

-- the same 5-minute run as follow-ups and reviews
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'crewly-followups';
    perform cron.schedule('crewly-followups', '*/5 * * * *', 'select public.followups_tick(); select public.referrals_tick();');
  end if;
end $$;

notify pgrst, 'reload schema';
