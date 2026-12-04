-- 030: e-signature upgrade. A permanent signing record for every approval or decline, a fingerprint of
-- exactly what was signed, a reference code for the PDF, in-app alerts for the team, and queued
-- confirmations (sent once texting/email are connected). Needs 026 (message queue) and 029. Safe to run twice.

-- ---------- what exactly was signed ----------
-- The parts of a quote that matter to the client. The fingerprint is a SHA-256 of this, so any change
-- to items, prices, discount, tax, deposit, terms or payment schedule gives a different fingerprint.
create or replace function public.quote_snapshot(q quotes, picks jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'title', coalesce(q.title, ''), 'client', coalesce(q.client_name, ''), 'address', coalesce(q.address, ''),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', it->>'id', 'description', it->>'description', 'details', coalesce(it->>'details', ''),
                 'qty', it->'qty', 'unit', it->>'unit', 'price', it->'price', 'optional', coalesce((it->>'optional')::boolean, false)) order by ord)
               from jsonb_array_elements(coalesce(q.items, '[]'::jsonb)) with ordinality as x(it, ord)), '[]'::jsonb),
    'chosen_optional', coalesce(picks, '[]'::jsonb),
    'discount_type', q.discount_type, 'discount_value', q.discount_value, 'tax_rate', q.tax_rate,
    'deposit_type', q.deposit_type, 'deposit_percent', q.deposit_percent, 'deposit_amount', q.deposit_amount,
    'currency', q.currency, 'terms', coalesce(q.terms, ''), 'payment_schedule', coalesce(q.payment_schedule, '[]'::jsonb),
    'description', coalesce(q.description, ''), 'notes', coalesce(q.notes, '')
  )
$$;
create or replace function public.quote_fingerprint(q quotes, picks jsonb) returns text language sql stable as $$
  select encode(sha256(convert_to(public.quote_snapshot(q, picks)::text, 'UTF8')), 'hex')
$$;

-- ---------- the signing record ----------
-- No foreign keys on purpose: the record outlives the quote, the client and even the company row.
create table if not exists public.quote_signatures (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  quote_id uuid not null,
  action text not null check (action in ('accepted', 'declined')),
  ref_code text not null unique,
  signed_name text not null default '',
  signature text,                       -- the drawn signature (image data)
  signed_at timestamptz not null default now(),
  ip text not null default '',
  user_agent text not null default '',
  total numeric(12, 2),
  chosen_optional jsonb not null default '[]'::jsonb,
  snapshot jsonb not null,
  content_hash text not null
);
create index if not exists quote_signatures_quote_idx on public.quote_signatures(quote_id, signed_at desc);
alter table public.quote_signatures enable row level security;
drop policy if exists "signatures read" on public.quote_signatures;
create policy "signatures read" on public.quote_signatures for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
-- no insert/update/delete policies: only respond_to_quote writes here
grant select on public.quote_signatures to authenticated;

-- nobody can change or remove a record, not even the database owner by accident
create or replace function public.quote_signatures_locked() returns trigger language plpgsql as $$
begin
  raise exception 'Signing records can''t be changed or deleted.';
end $$;
drop trigger if exists quote_signatures_no_update on public.quote_signatures;
create trigger quote_signatures_no_update before update or delete on public.quote_signatures
  for each row execute function public.quote_signatures_locked();
drop trigger if exists quote_signatures_no_truncate on public.quote_signatures;
create trigger quote_signatures_no_truncate before truncate on public.quote_signatures
  for each statement execute function public.quote_signatures_locked();

-- ---------- in-app alerts ----------
create table if not exists public.app_alerts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'quote',
  title text not null,
  body text not null default '',
  link text not null default '',
  quote_id uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists app_alerts_user_idx on public.app_alerts(user_id, read_at, created_at desc);
alter table public.app_alerts enable row level security;
drop policy if exists "alerts own read" on public.app_alerts;
create policy "alerts own read" on public.app_alerts for select using (user_id = auth.uid());
drop policy if exists "alerts own mark read" on public.app_alerts;
create policy "alerts own mark read" on public.app_alerts for update using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, update on public.app_alerts to authenticated;

-- a mobile number for each teammate, for text alerts once texting is connected (Settings → Account)
alter table public.profiles add column if not exists phone text not null default '';

-- ---------- queue: client confirmations and team alerts ----------
alter table public.message_queue add column if not exists quote_id uuid;
alter table public.message_queue drop constraint if exists message_queue_kind_check;
alter table public.message_queue add constraint message_queue_kind_check
  check (kind in ('booked', 'moved', 'reminder', 'onway', 'signed', 'team_alert'));

-- ---------- approving / declining ----------
create or replace function public.respond_to_quote(p_token uuid, p_accept boolean, p_name text, p_signature text, p_optional jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  q quotes; st text; tt json; picks jsonb := '[]'::jsonb;
  hdr json; ip text; ua text; ref text; snap jsonb; c customers; co companies;
  who record; money text; link text; extras text; title text; body text;
begin
  if p_accept and (coalesce(trim(p_name), '') = '' or coalesce(p_signature, '') = '') then
    raise exception 'Please type your name and sign to approve';
  end if;
  if length(coalesce(p_signature, '')) > 400000 then raise exception 'Signature is too large'; end if;
  select * into q from quotes where token = p_token and status = 'sent' for update;
  if q.id is null then raise exception 'This quote can no longer be changed'; end if;
  -- only real optional lines on this quote count
  if p_accept and jsonb_typeof(p_optional) = 'array' then
    select coalesce(jsonb_agg(it->>'id'), '[]'::jsonb) into picks
    from jsonb_array_elements(coalesce(q.items, '[]'::jsonb)) it
    where coalesce((it->>'optional')::boolean, false) and p_optional ? (it->>'id');
  end if;
  tt := public.quote_totals(q, picks);
  update quotes set
    status = case when p_accept then 'accepted' else 'declined' end,
    signed_name = case when p_accept then left(trim(p_name), 120) else signed_name end,
    signature = case when p_accept then p_signature else signature end,
    approved_at = case when p_accept then now() else approved_at end,
    declined_at = case when p_accept then declined_at else now() end,
    chosen_optional = case when p_accept then picks else chosen_optional end,
    subtotal = case when p_accept then (tt->>'subtotal')::numeric else subtotal end,
    discount = case when p_accept then (tt->>'discount')::numeric else discount end,
    tax = case when p_accept then (tt->>'tax')::numeric else tax end,
    total = case when p_accept then (tt->>'total')::numeric else total end,
    deposit = case when p_accept then (tt->>'deposit')::numeric else deposit end,
    balance = case when p_accept then (tt->>'balance')::numeric else balance end,
    updated_at = now()
  where id = q.id
  returning * into q;
  st := q.status;

  -- the signing record (device and network come from the web request)
  begin hdr := current_setting('request.headers', true)::json; exception when others then hdr := null; end;
  ip := trim(split_part(coalesce(hdr->>'cf-connecting-ip', hdr->>'x-forwarded-for', hdr->>'x-real-ip', ''), ',', 1));
  ua := left(coalesce(hdr->>'user-agent', ''), 400);
  snap := public.quote_snapshot(q, picks);
  loop
    ref := 'CRW-' || upper(substr(md5(random()::text), 1, 4)) || '-' || upper(substr(md5(random()::text), 1, 4));
    exit when not exists (select 1 from quote_signatures where ref_code = ref);
  end loop;
  insert into quote_signatures (company_id, quote_id, action, ref_code, signed_name, signature, ip, user_agent, total, chosen_optional, snapshot, content_hash)
  values (q.company_id, q.id, st, ref, left(trim(coalesce(p_name, '')), 120), case when p_accept then p_signature end, ip, ua,
          (tt->>'total')::numeric, picks, snap, encode(sha256(convert_to(snap::text, 'UTF8')), 'hex'));

  -- alerts for the salesperson and every owner/manager
  money := to_char(coalesce((tt->>'total')::numeric, q.total, 0), 'FM$999,999,990.00');
  select string_agg(it->>'description', ', ') into extras from jsonb_array_elements(coalesce(q.items, '[]'::jsonb)) it where picks ? (it->>'id');
  title := coalesce(nullif(q.client_name, ''), 'A client') || case when p_accept then ' approved ' || money else ' declined their quote' end;
  body := coalesce(nullif(q.title, ''), 'Quote') || case when extras is not null then ' · add-ons: ' || extras else '' end;
  for who in
    select p.id, coalesce(u.email, '') as email, coalesce(p.phone, '') as phone, (p.id = q.salesperson_id) as is_sales
    from profiles p left join auth.users u on u.id = p.id
    where p.company_id = q.company_id and (p.role in ('owner', 'manager') or p.id = q.salesperson_id)
  loop
    insert into app_alerts (company_id, user_id, kind, title, body, link, quote_id)
    values (q.company_id, who.id, case when p_accept then 'quote_approved' else 'quote_declined' end, title, body, '/quotes/' || q.id, q.id);
    -- the salesperson also gets it by text/email (queued until those are connected)
    if who.is_sales then
      if who.phone <> '' then
        insert into message_queue (company_id, quote_id, kind, channel, to_addr, body) values (q.company_id, q.id, 'team_alert', 'sms', who.phone, title || '. ' || body);
      end if;
      if who.email <> '' then
        insert into message_queue (company_id, quote_id, kind, channel, to_addr, subject, body) values (q.company_id, q.id, 'team_alert', 'email', who.email, title, title || '. ' || body);
      end if;
    end if;
  end loop;

  -- the client's confirmation with a link to their signed copy
  if p_accept then
    select * into co from companies where id = q.company_id;
    if q.customer_id is not null then select * into c from customers where id = q.customer_id; end if;
    link := '/q/' || q.token::text;   -- the sender adds the site address
    body := 'Hi ' || coalesce(nullif(split_part(trim(coalesce(q.client_name, '')), ' ', 1), ''), 'there') || ', thanks for approving your quote with '
            || coalesce(co.name, 'us') || ' (' || money || '). Your signed copy: {site}' || link || ' Reference ' || ref || '.';
    if coalesce(nullif(q.phone, ''), c.phone, '') <> '' and coalesce(c.sms_consent, 'unknown') <> 'no' then
      insert into message_queue (company_id, customer_id, quote_id, kind, channel, to_addr, body)
      values (q.company_id, q.customer_id, q.id, 'signed', 'sms', coalesce(nullif(q.phone, ''), c.phone), body);
    end if;
    if coalesce(nullif(q.email, ''), c.email, '') <> '' then
      insert into message_queue (company_id, customer_id, quote_id, kind, channel, to_addr, subject, body)
      values (q.company_id, q.customer_id, q.id, 'signed', 'email', coalesce(nullif(q.email, ''), c.email), 'Your signed quote from ' || coalesce(co.name, 'us'), body);
    end if;
  end if;
  return st;
end $$;
grant execute on function public.respond_to_quote(uuid, boolean, text, text, jsonb) to anon, authenticated;

-- ---------- after approval ----------
-- Does the quote still match what the client signed?
create or replace function public.quote_signature_status(p_quote uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare q quotes; s quote_signatures;
begin
  select * into q from quotes where id = p_quote and company_id = public.my_company_id();
  if q.id is null then return null; end if;
  select * into s from quote_signatures where quote_id = q.id and action = 'accepted' order by signed_at desc limit 1;
  if s.id is null then return json_build_object('signed', false); end if;
  return json_build_object('signed', true, 'ref_code', s.ref_code, 'signed_at', s.signed_at,
    'matches', public.quote_fingerprint(q, s.chosen_optional) = s.content_hash);
end $$;
grant execute on function public.quote_signature_status(uuid) to authenticated;

-- "Change this quote": back to a draft for a new signature. The old signing record stays forever.
create or replace function public.reopen_signed_quote(p_quote uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('owner', 'manager', 'rep') then raise exception 'Only owners, managers and sales reps can change a signed quote.'; end if;
  update quotes set status = 'draft', signed_name = null, signature = null, approved_at = null, declined_at = null, updated_at = now()
   where id = p_quote and company_id = public.my_company_id() and status in ('accepted', 'declined');
  if not found then raise exception 'That quote isn''t signed or declined.'; end if;
end $$;
grant execute on function public.reopen_signed_quote(uuid) to authenticated;

-- ---------- the client's quote page: signature, reference code ----------
create or replace function public.get_public_quote(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare q quotes; c companies; t quote_templates; photos json; sig quote_signatures;
begin
  select * into q from quotes where token = p_token;
  if q.id is null or q.status not in ('draft', 'sent', 'accepted', 'declined') then return null; end if;
  select * into c from companies where id = q.company_id;
  select * into sig from quote_signatures where quote_id = q.id and action = 'accepted' order by signed_at desc limit 1;
  if q.status = 'sent' and q.viewed_at is null then update quotes set viewed_at = now() where id = q.id; end if;
  select * into t from quote_templates where company_id = q.company_id and (id = q.template_id or (q.template_id is null and is_default)) order by (id = q.template_id) desc nulls last limit 1;
  if coalesce((q.show->>'gallery')::boolean, false) and q.gallery_service <> '' then
    select coalesce(json_agg(json_build_object('path', g.path, 'caption', g.caption) order by g.sort, g.created_at), '[]'::json) into photos
    from gallery_photos g
    where g.company_id = q.company_id and g.service = q.gallery_service
      and (q.gallery_photos is null or g.path = any (q.gallery_photos));
  end if;
  return json_build_object(
    'company', c.name, 'client_name', q.client_name, 'address', q.address, 'title', q.title,
    'items', q.items, 'subtotal', q.subtotal, 'tax_rate', q.tax_rate, 'tax', q.tax, 'total', q.total,
    'deposit_percent', q.deposit_percent, 'notes', q.notes, 'status', q.status, 'sent_at', q.sent_at,
    'signed_name', q.signed_name, 'approved_at', q.approved_at, 'created_at', q.created_at,
    'description', q.description, 'salesperson_name', q.salesperson_name, 'valid_until', q.valid_until,
    'currency', q.currency, 'discount', q.discount, 'discount_type', q.discount_type, 'discount_value', q.discount_value,
    'deposit', q.deposit, 'deposit_type', q.deposit_type, 'deposit_amount', q.deposit_amount, 'balance', q.balance,
    'start_date', q.start_date, 'approve_within_days', q.approve_within_days, 'columns', q.columns,
    'show', q.show, 'terms', q.terms, 'gallery', coalesce(photos, '[]'::json), 'chosen_optional', q.chosen_optional,
    'preview', q.status = 'draft', 'payment_schedule', q.payment_schedule,
    'signature', case when q.status = 'accepted' then q.signature end, 'ref_code', sig.ref_code, 'signed_at', sig.signed_at,
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent,
      'font', t.font, 'header', t.header, 'sections', t.sections) end
  );
end $$;
grant execute on function public.get_public_quote(uuid) to anon, authenticated;
