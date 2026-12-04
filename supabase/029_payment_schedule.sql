-- 029: payment schedule on quotes ("Deposit: due upon signing, Payment 1: 35% two weeks before start…").
-- Shown to the client on their quote link and PDF. Saved schedules per service live in the quote settings.
-- Same function as 018 plus the schedule. Safe to run more than once.
alter table public.quotes add column if not exists payment_schedule jsonb not null default '[]'::jsonb;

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
    'preview', q.status = 'draft', 'payment_schedule', q.payment_schedule,
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent,
      'font', t.font, 'header', t.header, 'sections', t.sections) end
  );
end $$;
grant execute on function public.get_public_quote(uuid) to anon, authenticated;
