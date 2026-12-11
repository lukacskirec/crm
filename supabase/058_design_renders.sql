-- 058: sprinkler design studio upgrade. AI renders of the client's house with the system on it, a share link
-- the client can open (/d/<token>), and the link between a design and the quote made from it.
-- Safe to run more than once. Run after 015_designs.sql.

-- ---------- designs: share link, chosen render, its quote, client opened ----------
alter table public.designs add column if not exists share_token text;
create unique index if not exists designs_share_token_idx on public.designs(share_token) where share_token is not null;
alter table public.designs add column if not exists chosen_render_id uuid;
alter table public.designs add column if not exists quote_id uuid references public.quotes(id) on delete set null;
alter table public.designs add column if not exists shared_at timestamptz;
alter table public.designs add column if not exists client_opened_at timestamptz;

-- ---------- AI renders ----------
create table if not exists public.design_renders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  design_id uuid not null references public.designs(id) on delete cascade,
  path text not null,                       -- property-photos/<company>/designs/<design>/renders/<id>.png
  prompt text not null default '',
  model text not null default '',
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  chosen boolean not null default false
);
create index if not exists design_renders_design_idx on public.design_renders(design_id, created_at desc);
create index if not exists design_renders_company_day_idx on public.design_renders(company_id, created_at desc);
alter table public.design_renders enable row level security;

drop policy if exists "design renders read" on public.design_renders;
create policy "design renders read" on public.design_renders for select
  using (company_id = public.my_company_id());
drop policy if exists "design renders write" on public.design_renders;
create policy "design renders write" on public.design_renders for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
grant select, insert, update, delete on public.design_renders to authenticated;

-- how many renders this company made in the last 24 hours (the AI render limit)
create or replace function public.design_renders_today() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from design_renders where company_id = public.my_company_id() and created_at > now() - interval '24 hours'
$$;
grant execute on function public.design_renders_today() to authenticated;

-- ---------- the client's page: /d/<token> (no sign-in) ----------
-- Only a shared design's own photo and its chosen render can be opened without signing in. (The check runs as
-- this function, so a visitor who can't read the designs table still gets those two pictures, and nothing else.)
create or replace function public.design_image_shared(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from designs d
    where d.share_token is not null
      and ((d.base->>'path') = p_name
        or exists (select 1 from design_renders r where r.id = d.chosen_render_id and r.path = p_name)))
$$;
grant execute on function public.design_image_shared(text) to anon, authenticated;
drop policy if exists "shared design images" on storage.objects;
create policy "shared design images" on storage.objects for select to anon, authenticated
  using (bucket_id = 'property-photos' and public.design_image_shared(name));

create or replace function public.design_page(p_token text, p_track boolean default true) returns json
language plpgsql security definer set search_path = public as $$
declare d designs; c customers; pr properties; co companies; t quote_templates; q quotes; r design_renders;
begin
  if length(coalesce(p_token, '')) < 16 then return null; end if;
  select * into d from designs where share_token = p_token;
  if d.id is null then return null; end if;
  select * into co from companies where id = d.company_id;
  select * into c from customers where id = d.customer_id;
  select * into pr from properties where id = d.property_id;
  select * into t from quote_templates where company_id = d.company_id and is_default limit 1;
  select * into r from design_renders where id = d.chosen_render_id;
  if d.quote_id is not null then select * into q from quotes where id = d.quote_id and status not in ('declined'); end if;
  if p_track and d.client_opened_at is null then update designs set client_opened_at = now() where id = d.id; end if;
  return json_build_object(
    'name', d.name, 'base', d.base, 'data', d.data, 'updated_at', d.updated_at,
    'render_path', r.path,
    'company', co.name,
    'client', coalesce(c.name, ''),
    'address', coalesce(nullif(pr.address, ''), c.address, ''),
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent) end,
    'quote', case when q.id is null then null else json_build_object('token', q.token, 'total', q.total, 'currency', coalesce(q.currency, 'CAD'), 'status', q.status, 'title', q.title) end);
end $$;
grant execute on function public.design_page(text, boolean) to anon, authenticated;

-- the quote's client page: "See your sprinkler layout" when the quote came from a shared design
create or replace function public.design_for_quote(p_token uuid) returns text
language sql stable security definer set search_path = public as $$
  select d.share_token from designs d join quotes q on q.id = d.quote_id
  where q.token = p_token and d.share_token is not null
  order by d.updated_at desc limit 1
$$;
grant execute on function public.design_for_quote(uuid) to anon, authenticated;
