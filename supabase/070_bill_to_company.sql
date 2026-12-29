-- 070: bill a client under their company name.
--  - customers.company already holds the company name. bill_to_company: use it on quotes, invoices and receipts.
--    attn_contact: also show the person as "Attn:" under the company.
--  - quotes / invoices keep the name they were made with (client_name), plus attn (the "Attn:" line),
--    contact_name (the person) and bill_as ('' = follow the client, 'person' or 'company' = picked on this one).
-- Safe to run more than once.

alter table public.customers add column if not exists bill_to_company boolean not null default false;
alter table public.customers add column if not exists attn_contact boolean not null default false;
alter table public.quotes add column if not exists attn text not null default '';
alter table public.quotes add column if not exists contact_name text not null default '';
alter table public.quotes add column if not exists bill_as text not null default '';
alter table public.invoices add column if not exists attn text not null default '';
alter table public.invoices add column if not exists contact_name text not null default '';
alter table public.invoices add column if not exists bill_as text not null default '';

-- the client's quote page: same as 060, plus the "Attn:" line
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
    'company', c.name, 'client_name', q.client_name, 'attn', q.attn, 'contact_name', q.contact_name, 'address', q.address, 'title', q.title,
    'items', q.items, 'subtotal', q.subtotal, 'tax_rate', q.tax_rate, 'tax', q.tax, 'total', q.total,
    'deposit_percent', q.deposit_percent, 'notes', q.notes, 'status', q.status, 'sent_at', q.sent_at,
    'signed_name', q.signed_name, 'approved_at', q.approved_at, 'created_at', q.created_at,
    'description', q.description, 'salesperson_name', q.salesperson_name, 'valid_until', q.valid_until,
    'currency', q.currency, 'discount', q.discount, 'discount_type', q.discount_type, 'discount_value', q.discount_value,
    'deposit', q.deposit, 'deposit_type', q.deposit_type, 'deposit_amount', q.deposit_amount, 'balance', q.balance,
    'start_date', q.start_date, 'approve_within_days', q.approve_within_days, 'columns', q.columns,
    'show', q.show, 'terms', q.terms, 'gallery', coalesce(photos, '[]'::json), 'chosen_optional', q.chosen_optional,
    'preview', q.status = 'draft', 'payment_schedule', q.payment_schedule,
    'signature', case when q.status = 'accepted' then q.signature end,
    'changes_requested_at', q.changes_requested_at, 'design_photos', coalesce(q.design_photos, '[]'::jsonb), 'ref_code', sig.ref_code, 'signed_at', sig.signed_at,
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent,
      'font', t.font, 'header', t.header, 'sections', t.sections) end
  );
end $$;
grant execute on function public.get_public_quote(uuid) to anon, authenticated;

-- the client's invoice page: same as 035, plus the "Attn:" line
create or replace function public.get_public_invoice(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare i invoices; c companies; t quote_templates; pay jsonb; paid numeric;
begin
  select * into i from invoices where token = p_token;
  if i.id is null or i.status in ('draft', 'void') then return null; end if;
  select * into c from companies where id = i.company_id;
  if i.viewed_at is null then update invoices set viewed_at = now() where id = i.id; end if;
  select * into t from quote_templates where company_id = i.company_id and is_default limit 1;
  select coalesce(s.payments, '{}'::jsonb) into pay from company_settings s where s.company_id = i.company_id;
  paid := coalesce(i.amount_paid, 0);
  return json_build_object(
    'company', c.name, 'number', i.number, 'client_name', i.client_name, 'attn', i.attn, 'contact_name', i.contact_name, 'address', i.address, 'email', i.email,
    'items', i.items, 'subtotal', i.subtotal, 'tax_rate', i.tax_rate, 'tax', i.tax, 'total', i.total,
    'amount_paid', paid, 'balance', greatest(coalesce(i.total, 0) - paid, 0),
    'notes', i.notes, 'due_date', i.due_date, 'status', i.status, 'sent_at', i.sent_at, 'created_at', i.created_at,
    'client_paid_at', i.client_paid_at, 'client_paid_method', i.client_paid_method,
    'payments', coalesce(pay, '{}'::jsonb),
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent, 'font', t.font) end
  );
end $$;
grant execute on function public.get_public_invoice(uuid) to anon, authenticated;
