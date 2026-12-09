-- 046: No double-booking on the online booking link.
-- Each day + time window holds booking.perWindow jobs (default 1), counting every job already on
-- the calendar (booked online or not, except cancelled). Full slots can't be picked, and a booking
-- re-checks under a lock so two people can't grab the last spot at the same moment.
-- Safe to run more than once.

-- "Morning (8–12)" → 8..12, "Afternoon (12–5)" → 12..17, "Evening (5–8)" → 17..20.
create or replace function public.booking_window_hours(p_label text, out h_start numeric, out h_end numeric)
language plpgsql immutable as $$
declare m text[];
begin
  m := regexp_match(coalesce(p_label, ''), '(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[–\-to]+\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?', 'i');
  if m is not null then
    h_start := m[1]::numeric + coalesce(m[2]::numeric, 0) / 60;
    h_end := m[4]::numeric + coalesce(m[5]::numeric, 0) / 60;
    if lower(coalesce(m[3], '')) = 'pm' and h_start < 12 then h_start := h_start + 12; end if;
    if lower(coalesce(m[6], '')) = 'pm' and h_end < 12 then h_end := h_end + 12; end if;
    if m[3] is null and m[6] is null then
      if h_start < 7 then h_start := h_start + 12; end if;
      if h_end <= h_start then h_end := h_end + 12; end if;
    end if;
    return;
  end if;
  if p_label ilike 'morning%' then h_start := 7; h_end := 12;
  elsif p_label ilike 'afternoon%' then h_start := 12; h_end := 17;
  elsif p_label ilike 'evening%' then h_start := 17; h_end := 22;
  else h_start := 0; h_end := 24;
  end if;
end $$;

-- How full each day/window is, from p_from for p_days days.
create or replace function public.booking_slots(p_company uuid, p_from date, p_days int)
returns table(slot_day date, slot_win text, used int, cap int, is_full boolean)
language plpgsql stable security definer set search_path = public as $$
declare s company_settings; wins jsonb; per int; nwin int; d date; w text; hs numeric; he numeric; timed int; untimed int; day_total int;
begin
  select * into s from company_settings where company_id = p_company;
  wins := coalesce(s.pricing->'booking'->'windows', '[]'::jsonb);
  per := greatest(1, coalesce(nullif(s.pricing->'booking'->>'perWindow', '')::int, 1));
  nwin := greatest(1, jsonb_array_length(wins));
  for i in 0 .. greatest(0, least(p_days, 90)) - 1 loop
    d := p_from + i;
    select count(*) filter (where j.start_time is null), count(*) into untimed, day_total
      from jobs j where j.company_id = p_company and j.scheduled_on = d and j.status <> 'cancelled';
    if jsonb_array_length(wins) = 0 then
      slot_day := d; slot_win := ''; used := day_total; cap := per; is_full := day_total >= per; return next;
    else
      for w in select value #>> '{}' from jsonb_array_elements(wins) loop
        select h.h_start, h.h_end into hs, he from public.booking_window_hours(w) h;
        select count(*) into timed from jobs j
          where j.company_id = p_company and j.scheduled_on = d and j.status <> 'cancelled' and j.start_time is not null
            and (extract(hour from j.start_time) + extract(minute from j.start_time) / 60) >= hs
            and (extract(hour from j.start_time) + extract(minute from j.start_time) / 60) < he;
        slot_day := d; slot_win := w; used := timed; cap := per;
        is_full := timed >= per or day_total >= per * nwin;   -- jobs with no time still fill up the day
        return next;
      end loop;
    end if;
  end loop;
end $$;
revoke all on function public.booking_slots(uuid, date, int) from public;

-- Public: which slots are full on a booking link (no job details, just full / not full).
create or replace function public.get_booking_slots(p_slug text, p_from date, p_days int)
returns json language plpgsql stable security definer set search_path = public as $$
declare cid uuid;
begin
  select id into cid from companies where lower(booking_slug) = lower(trim(p_slug));
  if cid is null then return '[]'::json; end if;
  return coalesce((select json_agg(json_build_object('date', b.slot_day, 'window', b.slot_win, 'full', b.is_full)) from public.booking_slots(cid, greatest(p_from, current_date), p_days) b), '[]'::json);
end $$;
grant execute on function public.get_booking_slots(text, date, int) to anon, authenticated;

-- Booking now locks the company's calendar, re-checks the slot, and picks a start time inside the window.
create or replace function public.submit_booking_checked(p_slug text, p jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare cid uuid; d date; v_win text := coalesce(p->>'window', ''); v_full boolean; res json; hs numeric; he numeric; bk jsonb;
begin
  select id into cid from companies where lower(booking_slug) = lower(trim(p_slug));
  if cid is null then raise exception 'This booking link is not active'; end if;
  begin d := (p->>'date')::date; exception when others then d := null; end;
  if d is null or d < current_date then raise exception 'Please pick a day'; end if;
  perform pg_advisory_xact_lock(hashtext('booking:' || cid::text));
  select pricing->'booking' into bk from company_settings where company_id = cid;
  if d < current_date + coalesce(nullif(bk->>'leadDays', '')::int, 0) then raise exception 'That day is too soon. Please pick a later day.'; end if;
  if jsonb_array_length(coalesce(bk->'days', '[]'::jsonb)) > 0 and not (bk->'days' @> to_jsonb(extract(dow from d)::int)) then
    raise exception 'We don''t book that day of the week. Please pick another day.';
  end if;
  if not exists (select 1 from public.booking_slots(cid, d, 1) b where b.slot_win = v_win) then raise exception 'Please pick a time'; end if;
  select b.is_full into v_full from public.booking_slots(cid, d, 1) b where b.slot_win = v_win limit 1;
  if coalesce(v_full, false) then raise exception 'Sorry, that time just filled up. Please pick another time.'; end if;
  res := public.submit_booking(p_slug, p);
  -- start the job at the beginning of the window they picked
  select h.h_start, h.h_end into hs, he from public.booking_window_hours(v_win) h;
  if v_win <> '' and hs < 24 then
    update jobs set start_time = make_time(floor(hs)::int, ((hs - floor(hs)) * 60)::int, 0)
      where company_id = cid and booked_online and scheduled_on = d and customer_name = left(trim(coalesce(p->>'name', '')), 80)
        and created_at > now() - interval '1 minute';
  end if;
  return res;
end $$;
grant execute on function public.submit_booking_checked(text, jsonb) to anon, authenticated;
-- the unchecked version can only be called through submit_booking_checked now
revoke execute on function public.submit_booking(text, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';
