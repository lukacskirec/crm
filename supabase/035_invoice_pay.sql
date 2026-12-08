-- 035: clients open their invoice from a link (like quotes) and choose how to pay. Safe to run more than once.
-- Card payments go to the company's own Stripe payment link (pasted in Settings → Getting paid);
-- e-Transfer, cheque and cash show the company's instructions. "I've sent my payment" tells the team.

alter table public.invoices add column if not exists token uuid not null default gen_random_uuid();
create unique index if not exists invoices_token_idx on public.invoices(token);
alter table public.invoices add column if not exists viewed_at timestamptz;
alter table public.invoices add column if not exists client_paid_at timestamptz;        -- client tapped "I've sent my payment"
alter table public.invoices add column if not exists client_paid_method text not null default '';
alter table public.invoices add column if not exists client_paid_note text not null default '';

-- how the company gets paid: { etransfer_email, etransfer_autodeposit, etransfer_note, card_link, card_note,
--   cheque_to, cheque_note, cash: bool, methods: ['card','etransfer','cheque','cash'] }
alter table public.company_settings add column if not exists payments jsonb not null default '{}'::jsonb;

alter table public.app_alerts add column if not exists invoice_id uuid;

-- the invoice a client sees, by its link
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
    'company', c.name, 'number', i.number, 'client_name', i.client_name, 'address', i.address, 'email', i.email,
    'items', i.items, 'subtotal', i.subtotal, 'tax_rate', i.tax_rate, 'tax', i.tax, 'total', i.total,
    'amount_paid', paid, 'balance', greatest(coalesce(i.total, 0) - paid, 0),
    'notes', i.notes, 'due_date', i.due_date, 'status', i.status, 'sent_at', i.sent_at, 'created_at', i.created_at,
    'client_paid_at', i.client_paid_at, 'client_paid_method', i.client_paid_method,
    'payments', coalesce(pay, '{}'::jsonb),
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent, 'font', t.font) end
  );
end $$;
grant execute on function public.get_public_invoice(uuid) to anon, authenticated;

-- the client says they've paid (e-Transfer sent, cheque in the mail, paid by card…): note it and tell the team
create or replace function public.invoice_client_paid(p_token uuid, p_method text, p_note text default '')
returns json language plpgsql security definer set search_path = public as $$
declare i invoices; who record; title text; amt text;
begin
  if p_method not in ('card', 'etransfer', 'cheque', 'cash', 'other') then raise exception 'Unknown payment method'; end if;
  select * into i from invoices where token = p_token;
  if i.id is null or i.status in ('draft', 'void', 'paid') then return json_build_object('ok', false); end if;
  update invoices set client_paid_at = now(), client_paid_method = p_method, client_paid_note = left(coalesce(p_note, ''), 300) where id = i.id;
  amt := to_char(greatest(coalesce(i.total, 0) - coalesce(i.amount_paid, 0), 0), 'FM$999,999,990.00');
  title := coalesce(nullif(i.client_name, ''), 'A client') || ' says they paid ' || amt || ' by ' ||
    case p_method when 'card' then 'card' when 'etransfer' then 'e-Transfer' when 'cheque' then 'cheque' when 'cash' then 'cash' else 'another way' end;
  for who in select p.id from profiles p where p.company_id = i.company_id and p.role in ('owner', 'manager') loop
    insert into app_alerts (company_id, user_id, kind, title, body, link, invoice_id)
    values (i.company_id, who.id, 'invoice_paid_claim', title,
      'INV-' || lpad(i.number::text, 4, '0') || case when coalesce(p_note, '') <> '' then ' · ' || left(p_note, 140) else '' end || '. Check it arrived, then record the payment.',
      '/invoices/' || i.id, i.id);
  end loop;
  return json_build_object('ok', true);
end $$;
grant execute on function public.invoice_client_paid(uuid, text, text) to anon, authenticated;
