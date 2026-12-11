-- 059: Design studio plan sheets.
-- designs.sheet_path = the picture saved for the client ("Save to client"): the plan sheet or the labelled AI render.
-- It shows as the design's thumbnail on the client's Designs list and at the top of the client's shared link.
-- Equipment, label positions and render options live in designs.data, so they need no columns.
-- Safe to run more than once.

alter table public.designs add column if not exists sheet_path text;

-- the shared link can open the saved picture too (besides the base photo and the chosen render)
create or replace function public.design_image_shared(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from designs d
    where d.share_token is not null
      and ((d.base->>'path') = p_name
        or d.sheet_path = p_name
        or exists (select 1 from design_renders r where r.id = d.chosen_render_id and r.path = p_name)))
$$;
grant execute on function public.design_image_shared(text) to anon, authenticated;

-- the client's page: same as 058, plus sheet_path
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
    'sheet_path', d.sheet_path,
    'company', co.name,
    'client', coalesce(c.name, ''),
    'address', coalesce(nullif(pr.address, ''), c.address, ''),
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent) end,
    'quote', case when q.id is null then null else json_build_object('token', q.token, 'total', q.total, 'currency', coalesce(q.currency, 'CAD'), 'status', q.status, 'title', q.title) end);
end $$;
grant execute on function public.design_page(text, boolean) to anon, authenticated;
