-- 018_quote_presentation.sql — what the client sees: show/hide options, past-project galleries,
-- terms, quote templates (logo, colours), test previews, and clients picking optional add-ons.
-- Safe to run more than once. Run after 017_quote_builder.sql.

alter table public.quotes add column if not exists show jsonb not null default
  '{"prices": true, "qty": true, "details": true, "links": true, "photos": true, "deposit": true, "start": true, "gallery": false, "terms": true}'::jsonb;
alter table public.quotes add column if not exists gallery_service text not null default '';
alter table public.quotes add column if not exists gallery_photos text[];          -- null = every photo in that gallery
alter table public.quotes add column if not exists terms text not null default '';
alter table public.quotes add column if not exists template_id uuid;
alter table public.quotes add column if not exists chosen_optional jsonb not null default '[]'::jsonb;  -- add-ons the client ticked

-- ---------- past-project galleries, one per service (photos live in the public quote-media bucket) ----------
create table if not exists public.gallery_photos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  service text not null,
  path text not null,
  caption text not null default '',
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists gallery_photos_idx on public.gallery_photos(company_id, service, sort);
alter table public.gallery_photos enable row level security;
drop policy if exists "gallery read" on public.gallery_photos;
create policy "gallery read" on public.gallery_photos for select using (company_id = public.my_company_id());
drop policy if exists "gallery write" on public.gallery_photos;
create policy "gallery write" on public.gallery_photos for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.gallery_photos to authenticated;

-- ---------- quote templates (how the client's quote looks) ----------
create table if not exists public.quote_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null default 'My template',
  logo_path text not null default '',
  color text not null default '#2563eb',
  accent text not null default '#0f172a',
  font text not null default 'modern',        -- modern | classic | rounded
  header text not null default 'left',        -- left | center
  sections jsonb not null default '["description", "items", "totals", "schedule", "notes", "gallery", "terms"]'::jsonb,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists quote_templates_company_idx on public.quote_templates(company_id);
alter table public.quote_templates enable row level security;
drop policy if exists "templates read" on public.quote_templates;
create policy "templates read" on public.quote_templates for select using (company_id = public.my_company_id());
drop policy if exists "templates write" on public.quote_templates;
create policy "templates write" on public.quote_templates for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.quote_templates to authenticated;

-- ---------- totals worked out on the server (used when the client ticks optional add-ons) ----------
create or replace function public.quote_totals(q quotes, chosen jsonb)
returns json language plpgsql immutable as $$
declare
  it jsonb; sub numeric := 0; disc numeric; taxable numeric; tx numeric; tot numeric; dep numeric;
  qty_on boolean := coalesce((q.columns->>'qty')::boolean, true);
begin
  for it in select * from jsonb_array_elements(coalesce(q.items, '[]'::jsonb)) loop
    if coalesce((it->>'optional')::boolean, false) and not (coalesce(chosen, '[]'::jsonb) ? (it->>'id')) then continue; end if;
    sub := sub + (case when qty_on then coalesce(nullif(it->>'qty', '')::numeric, 0) else 1 end) * coalesce(nullif(it->>'price', '')::numeric, 0);
  end loop;
  sub := round(sub, 2);
  disc := round(least(sub, case when q.discount_type = 'percent' then sub * least(greatest(q.discount_value, 0), 100) / 100
                               else greatest(q.discount_value, 0) end), 2);
  taxable := sub - disc;
  tx := round(taxable * coalesce(q.tax_rate, 0), 2);
  tot := taxable + tx;
  dep := case when q.deposit_type = 'amount' then round(least(tot, greatest(q.deposit_amount, 0)), 2)
              else round(tot * coalesce(q.deposit_percent, 0) / 100, 2) end;
  return json_build_object('subtotal', sub, 'discount', disc, 'tax', tx, 'total', tot, 'deposit', dep, 'balance', tot - dep);
end $$;

-- ---------- the client's quote page ----------
-- Drafts open too (for "Preview" and "Send test to me"), marked as a preview, and can't be approved.
create or replace function public.get_public_quote(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare q quotes; c companies; t quote_templates; photos json;
begin
  select * into q from quotes where token = p_token;
  if q.id is null or q.status not in ('draft', 'sent', 'accepted', 'declined') then return null; end if;
  select * into c from companies where id = q.company_id;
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
    'preview', q.status = 'draft',
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent,
      'font', t.font, 'header', t.header, 'sections', t.sections) end
  );
end $$;
grant execute on function public.get_public_quote(uuid) to anon, authenticated;

-- Client approves (with signature and any optional add-ons they ticked) or declines.
create or replace function public.respond_to_quote(p_token uuid, p_accept boolean, p_name text, p_signature text, p_optional jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare q quotes; st text; tt json; picks jsonb := '[]'::jsonb;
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
  returning status into st;
  return st;
end $$;
grant execute on function public.respond_to_quote(uuid, boolean, text, text, jsonb) to anon, authenticated;
