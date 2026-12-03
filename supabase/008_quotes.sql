-- Quotes with line items, client approval links and e-signatures,
-- plus linking door-to-door pins to customers and jobs. Safe to run more than once.

-- pins remember the customer and job they turned into
alter table public.pins add column if not exists customer_id uuid references public.customers(id) on delete set null;
alter table public.pins add column if not exists job_id uuid references public.jobs(id) on delete set null;

-- jobs remember where they came from and what they're worth
alter table public.jobs add column if not exists pin_id uuid references public.pins(id) on delete set null;
alter table public.jobs add column if not exists quote_id uuid references public.quotes(id) on delete set null;
alter table public.jobs add column if not exists service text default '';
alter table public.jobs add column if not exists price numeric(12, 2);

-- quote details
alter table public.quotes add column if not exists customer_id uuid references public.customers(id) on delete set null;
alter table public.quotes add column if not exists phone text default '';
alter table public.quotes add column if not exists email text default '';
alter table public.quotes add column if not exists items jsonb not null default '[]';
alter table public.quotes add column if not exists subtotal numeric(12, 2) not null default 0;
alter table public.quotes add column if not exists tax_rate numeric(6, 4) not null default 0.13;
alter table public.quotes add column if not exists tax numeric(12, 2) not null default 0;
alter table public.quotes add column if not exists deposit_percent numeric(5, 2) not null default 0;
alter table public.quotes add column if not exists notes text default '';
alter table public.quotes add column if not exists token uuid not null default gen_random_uuid();
alter table public.quotes add column if not exists signed_name text;
alter table public.quotes add column if not exists signature text;
alter table public.quotes add column if not exists approved_at timestamptz;
alter table public.quotes add column if not exists declined_at timestamptz;
alter table public.quotes add column if not exists viewed_at timestamptz;
create unique index if not exists quotes_token_idx on public.quotes(token);

-- What a client sees from their link (no login). Only quotes that were sent.
create or replace function public.get_public_quote(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare q quotes; c companies;
begin
  select * into q from quotes where token = p_token and status in ('sent', 'accepted', 'declined');
  if q.id is null then return null; end if;
  select * into c from companies where id = q.company_id;
  if q.viewed_at is null then update quotes set viewed_at = now() where id = q.id; end if;
  return json_build_object(
    'company', c.name, 'client_name', q.client_name, 'address', q.address, 'title', q.title,
    'items', q.items, 'subtotal', q.subtotal, 'tax_rate', q.tax_rate, 'tax', q.tax, 'total', q.total,
    'deposit_percent', q.deposit_percent, 'notes', q.notes, 'status', q.status, 'sent_at', q.sent_at,
    'signed_name', q.signed_name, 'approved_at', q.approved_at, 'created_at', q.created_at
  );
end $$;

-- Client approves (with signature) or declines from their link.
create or replace function public.respond_to_quote(p_token uuid, p_accept boolean, p_name text, p_signature text)
returns text language plpgsql security definer set search_path = public as $$
declare st text;
begin
  if p_accept and (coalesce(trim(p_name), '') = '' or coalesce(p_signature, '') = '') then
    raise exception 'Please type your name and sign to approve';
  end if;
  if length(coalesce(p_signature, '')) > 400000 then raise exception 'Signature is too large'; end if;
  update quotes set
    status = case when p_accept then 'accepted' else 'declined' end,
    signed_name = case when p_accept then left(trim(p_name), 120) else signed_name end,
    signature = case when p_accept then p_signature else signature end,
    approved_at = case when p_accept then now() else approved_at end,
    declined_at = case when p_accept then declined_at else now() end,
    updated_at = now()
  where token = p_token and status = 'sent'
  returning status into st;
  if st is null then raise exception 'This quote can no longer be changed'; end if;
  return st;
end $$;

grant execute on function public.get_public_quote(uuid) to anon, authenticated;
grant execute on function public.respond_to_quote(uuid, boolean, text, text) to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
