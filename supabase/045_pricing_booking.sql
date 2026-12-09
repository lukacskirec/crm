-- 045: Price book per service + public online booking link (crewly…/book/<slug>).
-- Safe to run more than once.

-- Prices and booking settings live on the company's settings row:
-- pricing = { services: { <key>: { label, on, minimum, description, items: [...], addons: [...] } },
--             booking:  { on, intro, leadDays, days: [0-6], windows: [..], showPrices } }
-- item = { id, type: 'per' | 'fixed' | 'choice', label, unit, price, max, options: [{ id, label, price }] }
alter table public.company_settings add column if not exists pricing jsonb not null default '{}'::jsonb;
alter table public.companies add column if not exists booking_slug text;
create unique index if not exists companies_booking_slug_idx on public.companies(lower(booking_slug)) where booking_slug is not null;
alter table public.jobs add column if not exists booked_online boolean not null default false;

-- ---------- price of one service from the price book (same math as lib/pricing.js) ----------
create or replace function public.price_service(p_svc jsonb, p_answers jsonb, p_addons jsonb)
returns numeric language plpgsql immutable as $$
declare it jsonb; opt jsonb; total numeric := 0; qty numeric; pick text; a jsonb;
begin
  for it in select * from jsonb_array_elements(coalesce(p_svc->'items', '[]'::jsonb)) loop
    if it->>'type' = 'fixed' then
      total := total + coalesce((it->>'price')::numeric, 0);
    elsif it->>'type' = 'per' then
      qty := greatest(0, least(coalesce((p_answers->>(it->>'id'))::numeric, 0), coalesce(nullif(it->>'max', '')::numeric, 100000)));
      total := total + qty * coalesce((it->>'price')::numeric, 0);
    elsif it->>'type' = 'choice' then
      pick := p_answers->>(it->>'id');
      for opt in select * from jsonb_array_elements(coalesce(it->'options', '[]'::jsonb)) loop
        if opt->>'id' = pick then total := total + coalesce((opt->>'price')::numeric, 0); end if;
      end loop;
    end if;
  end loop;
  for a in select * from jsonb_array_elements(coalesce(p_svc->'addons', '[]'::jsonb)) loop
    if coalesce(p_addons, '[]'::jsonb) ? (a->>'id') then total := total + coalesce((a->>'price')::numeric, 0); end if;
  end loop;
  return round(greatest(total, coalesce(nullif(p_svc->>'minimum', '')::numeric, 0)), 2);
end $$;

-- ---------- the public booking page reads this ----------
create or replace function public.get_booking_page(p_slug text)
returns json language plpgsql stable security definer set search_path = public as $$
declare c companies; s company_settings; svcs jsonb := '{}'::jsonb; k text; v jsonb;
begin
  select * into c from companies where lower(booking_slug) = lower(trim(p_slug));
  if c.id is null then return null; end if;
  select * into s from company_settings where company_id = c.id;
  if s.company_id is null or coalesce((s.pricing->'booking'->>'on')::boolean, false) = false then return json_build_object('closed', true, 'company', c.name); end if;
  for k, v in select * from jsonb_each(coalesce(s.pricing->'services', '{}'::jsonb)) loop
    if coalesce((v->>'on')::boolean, false) then svcs := svcs || jsonb_build_object(k, v); end if;
  end loop;
  return json_build_object(
    'company', c.name, 'slug', c.booking_slug, 'services', svcs, 'booking', s.pricing->'booking',
    'tax_rate', coalesce(nullif(s.quote->>'hst', '')::numeric, 0.13), 'currency', coalesce(s.quote->>'currency', 'CAD')
  );
end $$;
grant execute on function public.get_booking_page(text) to anon, authenticated;

-- ---------- a homeowner books: client + accepted quote + job request + alert to the owners ----------
-- p = { name, phone, email, address, notes, date, window, services: [{ key, answers: {}, addons: [] }] }
create or replace function public.submit_booking(p_slug text, p jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare
  c companies; s company_settings; cust uuid; qid uuid; jid uuid; r record; svc jsonb; it jsonb; opt jsonb;
  items jsonb := '[]'::jsonb; sub numeric := 0; line numeric; rate numeric; tax numeric; titles text[] := '{}';
  nm text := left(trim(coalesce(p->>'name', '')), 80); ph text := left(trim(coalesce(p->>'phone', '')), 30);
  em text := left(trim(coalesce(p->>'email', '')), 120); addr text := left(trim(coalesce(p->>'address', '')), 200);
  d date; win text := left(coalesce(p->>'window', ''), 40); start_t time; owner_row record; qty numeric; ref text;
begin
  select * into c from companies where lower(booking_slug) = lower(trim(p_slug));
  if c.id is null then raise exception 'This booking link is not active'; end if;
  select * into s from company_settings where company_id = c.id;
  if s.company_id is null or coalesce((s.pricing->'booking'->>'on')::boolean, false) = false then raise exception 'Online booking is turned off'; end if;
  if length(nm) < 2 then raise exception 'Please add your name'; end if;
  if length(regexp_replace(ph, '\D', '', 'g')) < 7 then raise exception 'Please add a phone number we can text'; end if;
  if length(addr) < 5 then raise exception 'Please add the address for the job'; end if;
  -- simple spam guard: same phone twice in two minutes
  if exists (select 1 from customers where company_id = c.id and phone = ph and created_at > now() - interval '2 minutes') then
    raise exception 'You just booked. We will be in touch shortly!';
  end if;
  begin d := (p->>'date')::date; exception when others then d := null; end;
  if d is not null and d < current_date then d := null; end if;

  -- price every service from the company's own price book (never trust prices sent by the browser)
  for r in select * from jsonb_array_elements(coalesce(p->'services', '[]'::jsonb)) as x(v) loop
    svc := s.pricing->'services'->(r.v->>'key');
    if svc is null or coalesce((svc->>'on')::boolean, false) = false then continue; end if;
    line := public.price_service(svc, r.v->'answers', r.v->'addons');
    titles := titles || coalesce(svc->>'label', r.v->>'key');
    -- describe what they picked on the quote line
    declare detail text := ''; begin
      for it in select * from jsonb_array_elements(coalesce(svc->'items', '[]'::jsonb)) loop
        if it->>'type' = 'per' then
          qty := coalesce((r.v->'answers'->>(it->>'id'))::numeric, 0);
          if qty > 0 then detail := detail || case when detail = '' then '' else ', ' end || qty::text || ' ' || coalesce(nullif(it->>'unit', ''), it->>'label'); end if;
        elsif it->>'type' = 'choice' then
          for opt in select * from jsonb_array_elements(coalesce(it->'options', '[]'::jsonb)) loop
            if opt->>'id' = r.v->'answers'->>(it->>'id') then detail := detail || case when detail = '' then '' else ', ' end || (opt->>'label'); end if;
          end loop;
        end if;
      end loop;
      for it in select * from jsonb_array_elements(coalesce(svc->'addons', '[]'::jsonb)) loop
        if coalesce(r.v->'addons', '[]'::jsonb) ? (it->>'id') then detail := detail || case when detail = '' then '' else ', ' end || '+ ' || (it->>'label'); end if;
      end loop;
      items := items || jsonb_build_array(jsonb_build_object(
        'id', substr(md5(random()::text), 1, 8), 'service', r.v->>'key',
        'description', coalesce(svc->>'label', r.v->>'key') || case when detail = '' then '' else ' (' || detail || ')' end,
        'qty', 1, 'price', line));
    end;
    sub := sub + line;
  end loop;
  if jsonb_array_length(items) = 0 then raise exception 'Pick at least one service'; end if;

  rate := coalesce(nullif(s.quote->>'hst', '')::numeric, 0.13);
  tax := round(sub * rate, 2);
  start_t := case when win ilike 'morning%' then '09:00'::time when win ilike 'afternoon%' then '13:00'::time when win ilike 'evening%' then '17:00'::time else null end;

  insert into customers(company_id, name, phone, email, address, notes, lead_source)
    values (c.id, nm, ph, em, addr, left(coalesce(p->>'notes', ''), 1000), 'booking') returning id into cust;
  insert into quotes(company_id, customer_id, client_name, phone, email, address, title, status, items, subtotal, tax_rate, tax, total,
                     notes, source, signed_name, approved_at, sent_at)
    values (c.id, cust, nm, ph, em, addr, array_to_string(titles, ' + '), 'accepted', items, round(sub, 2), rate, tax, round(sub + tax, 2),
            left(coalesce(p->>'notes', ''), 1000), 'booking', nm || ' (booked online)', now(), now())
    returning id into qid;
  insert into jobs(company_id, customer_id, customer_name, address, scheduled_on, start_time, status, service, price, quote_id, notes, booked_online)
    values (c.id, cust, nm, addr, d, start_t, 'approved', array_to_string(titles, ' + '), round(sub, 2), qid,
            'Booked online' || case when d is not null then ' for ' || to_char(d, 'Dy Mon DD') else '' end
              || case when win <> '' then ', ' || win else '' end || '. Confirm the time with the client.'
              || case when coalesce(p->>'notes', '') <> '' then E'\n' || left(p->>'notes', 500) else '' end,
            true)
    returning id into jid;

  for owner_row in select id from profiles where company_id = c.id and role in ('owner', 'manager') loop
    begin
      insert into app_alerts(company_id, user_id, kind, title, body, link, quote_id)
        values (c.id, owner_row.id, 'booking', 'New online booking: ' || nm,
                array_to_string(titles, ' + ') || ' · $' || to_char(round(sub + tax, 2), 'FM999,990.00')
                  || case when d is not null then ' · wants ' || to_char(d, 'Dy Mon DD') else '' end,
                '/jobs?open=' || jid::text, qid);
    exception when others then null; -- alerts table not set up: the booking still goes through
    end;
  end loop;

  ref := upper(substr(replace(jid::text, '-', ''), 1, 6));
  return json_build_object('ok', true, 'ref', ref, 'subtotal', round(sub, 2), 'tax', tax, 'total', round(sub + tax, 2), 'date', d, 'window', win, 'company', c.name);
end $$;
grant execute on function public.submit_booking(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
