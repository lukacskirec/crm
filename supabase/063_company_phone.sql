-- 063: your business phone (shown on the client's copy of their sprinkler layout), and the client page sends it.
alter table public.companies add column if not exists phone text not null default '';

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
    'company_phone', coalesce(co.phone, ''),
    'client', coalesce(c.name, ''),
    'address', coalesce(nullif(pr.address, ''), c.address, ''),
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent) end,
    'quote', case when q.id is null then null else json_build_object('token', q.token, 'total', q.total, 'currency', coalesce(q.currency, 'CAD'), 'status', q.status, 'title', q.title) end);
end $$;
grant execute on function public.design_page(text, boolean) to anon, authenticated;
