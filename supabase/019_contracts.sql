-- 019_contracts.sql — contracts: per-service contract templates, the owner's saved signature,
-- a contract made automatically when a client approves a quote, and the client signing it online.
-- Safe to run more than once. Run after 018_quote_presentation.sql.

-- ---------- contract wording per service ('' = all services) ----------
create table if not exists public.contract_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  service text not null default '',
  answers jsonb not null default '{}'::jsonb,
  body text not null default '',
  updated_at timestamptz not null default now()
);
create unique index if not exists contract_templates_service_idx on public.contract_templates(company_id, service);
alter table public.contract_templates enable row level security;
drop policy if exists "contract templates read" on public.contract_templates;
create policy "contract templates read" on public.contract_templates for select using (company_id = public.my_company_id());
drop policy if exists "contract templates write" on public.contract_templates;
create policy "contract templates write" on public.contract_templates for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update, delete on public.contract_templates to authenticated;

-- ---------- the owner's signature, saved once ----------
create table if not exists public.owner_signatures (
  company_id uuid primary key references public.companies(id) on delete cascade,
  signer_name text not null,
  signer_title text not null default 'Owner',
  signature text not null,                    -- PNG data URL
  signed_by uuid references auth.users(id) on delete set null,
  signed_at timestamptz not null default now()
);
alter table public.owner_signatures enable row level security;
drop policy if exists "owner signature read" on public.owner_signatures;
create policy "owner signature read" on public.owner_signatures for select using (company_id = public.my_company_id());
drop policy if exists "owner signature write" on public.owner_signatures;
create policy "owner signature write" on public.owner_signatures for all
  using (company_id = public.my_company_id() and public.my_role() = 'owner')
  with check (company_id = public.my_company_id() and public.my_role() = 'owner' and length(signature) < 400000);
grant select, insert, update, delete on public.owner_signatures to authenticated;

-- ---------- contracts ----------
create table if not exists public.contracts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  quote_id uuid references public.quotes(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  token uuid not null default gen_random_uuid(),
  service text not null default '',
  title text not null default '',
  body text not null,
  owner_name text not null default '',
  owner_title text not null default '',
  owner_signature text not null default '',
  owner_signed_at timestamptz,
  client_name text not null default '',
  client_signature text not null default '',
  client_signed_at timestamptz,
  client_ip text not null default '',
  client_user_agent text not null default '',
  status text not null default 'sent' check (status in ('sent', 'signed', 'void')),
  created_at timestamptz not null default now()
);
create unique index if not exists contracts_token_idx on public.contracts(token);
create unique index if not exists contracts_quote_idx on public.contracts(quote_id) where status <> 'void';
create index if not exists contracts_customer_idx on public.contracts(customer_id, created_at desc);
alter table public.contracts enable row level security;
drop policy if exists "contracts read" on public.contracts;
create policy "contracts read" on public.contracts for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
drop policy if exists "contracts void" on public.contracts;
create policy "contracts void" on public.contracts for update
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id());
grant select, update on public.contracts to authenticated;

-- money and dates for contracts
create or replace function public.fmt_money(n numeric, cur text) returns text language sql immutable as $$
  select (case when coalesce(cur, 'CAD') = 'USD' then 'US' else '' end) || '$' || to_char(coalesce(n, 0), 'FM999,999,990.00')
$$;

-- Fill in a contract for an approved quote (needs contract wording and the owner's signature).
create or replace function public.make_contract(p_quote uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare q quotes; c companies; t contract_templates; s owner_signatures; body text; tbl text := ''; it jsonb;
  qty_on boolean; qty numeric; cid uuid;
begin
  select * into q from quotes where id = p_quote;
  if q.id is null or q.status <> 'accepted' then return null; end if;
  select id into cid from contracts where quote_id = q.id and status <> 'void';
  if cid is not null then return cid; end if;
  select * into t from contract_templates where company_id = q.company_id and service = coalesce(q.service, '');
  if t.id is null then select * into t from contract_templates where company_id = q.company_id and service = ''; end if;
  select * into s from owner_signatures where company_id = q.company_id;
  if t.id is null or s.company_id is null or coalesce(trim(t.body), '') = '' then return null; end if;
  select * into c from companies where id = q.company_id;
  qty_on := coalesce((q.columns->>'qty')::boolean, true);
  for it in select * from jsonb_array_elements(coalesce(q.items, '[]'::jsonb)) loop
    if coalesce((it->>'optional')::boolean, false) and not (coalesce(q.chosen_optional, '[]'::jsonb) ? (it->>'id')) then continue; end if;
    qty := case when qty_on then coalesce(nullif(it->>'qty', '')::numeric, 0) else 1 end;
    tbl := tbl || '• ' || coalesce(it->>'description', 'Item')
      || case when qty <> 1 then ' × ' || trim(to_char(qty, 'FM999999990.##')) || coalesce(' ' || nullif(nullif(it->>'unit', ''), 'each'), '') else '' end
      || ': ' || public.fmt_money(qty * coalesce(nullif(it->>'price', '')::numeric, 0), q.currency) || E'\n';
  end loop;
  body := t.body;
  body := replace(body, '{{client_name}}', coalesce(nullif(q.signed_name, ''), q.client_name, ''));
  body := replace(body, '{{job_address}}', coalesce(q.address, ''));
  body := replace(body, '{{scope}}', coalesce(nullif(q.description, ''), q.title, ''));
  body := replace(body, '{{price_table}}', rtrim(tbl, E'\n'));
  body := replace(body, '{{total}}', public.fmt_money(q.total, q.currency));
  body := replace(body, '{{deposit}}', public.fmt_money(q.deposit, q.currency));
  body := replace(body, '{{balance}}', public.fmt_money(coalesce(q.balance, q.total - coalesce(q.deposit, 0)), q.currency));
  body := replace(body, '{{start_date}}', coalesce(to_char(q.start_date, 'FMMonth FMDD, YYYY'), 'to be scheduled'));
  body := replace(body, '{{company}}', coalesce(c.name, ''));
  body := replace(body, '{{date}}', to_char(now() at time zone 'America/Toronto', 'FMMonth FMDD, YYYY'));
  insert into contracts (company_id, quote_id, customer_id, service, title, body, owner_name, owner_title, owner_signature, owner_signed_at, client_name)
  values (q.company_id, q.id, q.customer_id, coalesce(q.service, ''), coalesce(nullif(q.title, ''), 'Service agreement'), body,
          s.signer_name, s.signer_title, s.signature, now(), coalesce(nullif(q.signed_name, ''), q.client_name, ''))
  returning id into cid;
  return cid;
end $$;
revoke execute on function public.make_contract(uuid) from public, anon;
grant execute on function public.make_contract(uuid) to authenticated;

-- when a quote is approved, its contract is made straight away
create or replace function public.contract_on_approval() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then perform public.make_contract(new.id); end if;
  return new;
end $$;
drop trigger if exists quotes_contract on public.quotes;
create trigger quotes_contract after update of status on public.quotes for each row execute function public.contract_on_approval();

-- ---------- the client's contract page ----------
create or replace function public.get_public_contract(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare k contracts; c companies;
begin
  select * into k from contracts where token = p_token and status <> 'void';
  if k.id is null then return null; end if;
  select * into c from companies where id = k.company_id;
  return json_build_object('company', c.name, 'title', k.title, 'body', k.body, 'status', k.status,
    'owner_name', k.owner_name, 'owner_title', k.owner_title, 'owner_signature', k.owner_signature, 'owner_signed_at', k.owner_signed_at,
    'client_name', k.client_name, 'client_signature', k.client_signature, 'client_signed_at', k.client_signed_at, 'created_at', k.created_at);
end $$;
grant execute on function public.get_public_contract(uuid) to anon, authenticated;

create or replace function public.sign_contract(p_token uuid, p_name text, p_signature text) returns text
language plpgsql security definer set search_path = public as $$
declare hdr json; ip text; ua text; st text;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(p_signature, '') = '' then raise exception 'Please type your name and sign'; end if;
  if length(p_signature) > 400000 then raise exception 'Signature is too large'; end if;
  begin hdr := current_setting('request.headers', true)::json; exception when others then hdr := null; end;
  ip := coalesce(split_part(hdr->>'x-forwarded-for', ',', 1), hdr->>'x-real-ip', '');
  ua := left(coalesce(hdr->>'user-agent', ''), 300);
  update contracts set status = 'signed', client_name = left(trim(p_name), 120), client_signature = p_signature,
    client_signed_at = now(), client_ip = trim(ip), client_user_agent = ua
  where token = p_token and status = 'sent'
  returning status into st;
  if st is null then raise exception 'This contract is already signed or no longer available'; end if;
  return st;
end $$;
grant execute on function public.sign_contract(uuid, text, text) to anon, authenticated;

-- the client's quote page links to the contract once it exists
create or replace function public.quote_contract_token(p_token uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select k.token from contracts k join quotes q on q.id = k.quote_id
  where q.token = p_token and k.status <> 'void' order by k.created_at desc limit 1
$$;
grant execute on function public.quote_contract_token(uuid) to anon, authenticated;
