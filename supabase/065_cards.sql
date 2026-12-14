-- 065: Digital business cards. Each teammate can turn on a public card page (/card/<code>) with their
-- photo, title, a short intro, before/after photos, the company's rating and a Book online button.
-- Safe to run more than once.
alter table public.profiles add column if not exists card_code text;
alter table public.profiles add column if not exists card jsonb not null default '{}'::jsonb;
-- card = { on, title, bio, phone, email, photo, photos: [{ path, label }], rating }
create unique index if not exists profiles_card_code_idx on public.profiles(card_code) where card_code is not null;

-- save your own card (makes your link the first time)
create or replace function public.save_my_card(p_card jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare code text; nm text;
begin
  if auth.uid() is null then raise exception 'Not logged in'; end if;
  select card_code, full_name into code, nm from profiles where id = auth.uid();
  if code is null then
    loop
      code := lower(regexp_replace(coalesce(split_part(nm, ' ', 1), 'crew'), '[^a-zA-Z]', '', 'g'));
      code := left(coalesce(nullif(code, ''), 'crew'), 12) || '-' || substr(md5(random()::text), 1, 4);
      exit when not exists (select 1 from profiles where card_code = code);
    end loop;
  end if;
  update profiles set card = coalesce(p_card, '{}'::jsonb), card_code = code where id = auth.uid();
  return code;
end $$;
grant execute on function public.save_my_card(jsonb) to authenticated;

-- the public card page
create or replace function public.get_card(p_code text)
returns json language plpgsql stable security definer set search_path = public as $$
declare p profiles; co companies; t record; rating numeric; votes int;
begin
  select * into p from profiles where card_code = lower(trim(p_code));
  if p.id is null or coalesce((p.card->>'on')::boolean, false) = false then return null; end if;
  select * into co from companies where id = p.company_id;
  select logo_path, color into t from quote_templates where company_id = co.id order by is_default desc limit 1;
  select round(avg(stars)::numeric, 1), count(*) into rating, votes from review_requests where company_id = co.id and stars is not null;
  return json_build_object(
    'name', p.full_name, 'title', p.card->>'title', 'bio', p.card->>'bio',
    'phone', coalesce(nullif(p.card->>'phone', ''), nullif(p.phone, ''), co.phone), 'email', p.card->>'email',
    'photo', p.card->>'photo', 'photos', coalesce(p.card->'photos', '[]'::jsonb),
    'company', co.name, 'company_phone', co.phone, 'booking_slug', co.booking_slug,
    'logo_path', t.logo_path, 'color', coalesce(t.color, '#2563eb'),
    'rating', case when coalesce((p.card->>'rating')::boolean, true) and votes > 0 then rating end,
    'votes', case when coalesce((p.card->>'rating')::boolean, true) then votes else 0 end
  );
end $$;
grant execute on function public.get_card(text) to anon, authenticated;

notify pgrst, 'reload schema';
