-- 042: Accounting. Each company chooses Settings → Accounting:
--  - QuickBooks Online: connect their own QuickBooks; Crewly sends clients, invoices, payments, expenses
--    (and optionally approved hours) through the `quickbooks` Edge Function.
--  - My accountant: Crewly packages a month's invoices, payments, expenses, HST and payroll for them.
-- QuickBooks sign-in tokens are kept where only the Edge Function can read them: no user, owner included,
-- can select them. Safe to run more than once.

create table if not exists public.accounting_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  mode text not null default 'none' check (mode in ('none', 'quickbooks', 'accountant')),
  accountant_name text not null default '',
  accountant_email text not null default '',
  auto_send boolean not null default false,
  last_auto_sent text not null default '',         -- 'YYYY-MM' of the last month sent automatically
  sync jsonb not null default '{"customers": true, "invoices": true, "payments": true, "expenses": true, "time": false}'::jsonb,
  mappings jsonb not null default '{}'::jsonb,     -- QuickBooks ids: items, accounts, tax codes, payment methods, employees
  updated_at timestamptz not null default now()
);

-- one QuickBooks company per Crewly company. Tokens: Edge Function only.
create table if not exists public.quickbooks_connections (
  company_id uuid primary key references public.companies(id) on delete cascade,
  realm_id text not null,
  company_name text not null default '',
  environment text not null default 'production' check (environment in ('sandbox', 'production')),
  access_token text not null,
  refresh_token text not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error text not null default ''
);

-- "Connect to QuickBooks" in progress (10 minutes), so the sign-in can't be replayed or swapped
create table if not exists public.quickbooks_oauth_states (
  state text primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  environment text not null,
  created_at timestamptz not null default now()
);

-- which Crewly record is which QuickBooks record (key = the Crewly id, or "user:day" for hours)
create table if not exists public.quickbooks_links (
  company_id uuid not null references public.companies(id) on delete cascade,
  entity text not null check (entity in ('customer', 'invoice', 'payment', 'expense', 'time')),
  record_key text not null,
  qb_id text not null,
  sync_token text not null default '0',
  realm_id text not null default '',               -- which QuickBooks company it lives in
  synced_at timestamptz not null default now(),
  primary key (company_id, entity, record_key)
);
alter table public.quickbooks_links add column if not exists realm_id text not null default '';

-- what was sent, and what went wrong (plain words), newest first in the app
create table if not exists public.sync_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  entity text not null,
  record_key text not null,
  label text not null default '',
  action text not null default 'create',
  status text not null check (status in ('ok', 'error')),
  qb_id text not null default '',
  message text not null default '',
  attempts int not null default 1,
  created_at timestamptz not null default now()
);
create index if not exists sync_log_company_idx on public.sync_log(company_id, created_at desc);
create index if not exists sync_log_record_idx on public.sync_log(company_id, entity, record_key, created_at desc);

-- ---------- access ----------
alter table public.accounting_settings enable row level security;
alter table public.quickbooks_connections enable row level security;
alter table public.quickbooks_oauth_states enable row level security;
alter table public.quickbooks_links enable row level security;
alter table public.sync_log enable row level security;

drop policy if exists "accounting read" on public.accounting_settings;
create policy "accounting read" on public.accounting_settings for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
drop policy if exists "accounting owner" on public.accounting_settings;
create policy "accounting owner" on public.accounting_settings for insert
  with check (company_id = public.my_company_id() and public.my_role() = 'owner');
drop policy if exists "accounting owner update" on public.accounting_settings;
create policy "accounting owner update" on public.accounting_settings for update
  using (company_id = public.my_company_id() and public.my_role() = 'owner')
  with check (company_id = public.my_company_id() and public.my_role() = 'owner');
grant select, insert, update on public.accounting_settings to authenticated;

-- tokens and sign-in states: no policies at all, so nobody signed in can read or change them
revoke all on public.quickbooks_connections from authenticated, anon;
revoke all on public.quickbooks_oauth_states from authenticated, anon;

drop policy if exists "qb links read" on public.quickbooks_links;
create policy "qb links read" on public.quickbooks_links for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
revoke insert, update, delete on public.quickbooks_links from authenticated, anon;
grant select on public.quickbooks_links to authenticated;

drop policy if exists "sync log read" on public.sync_log;
create policy "sync log read" on public.sync_log for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
revoke insert, update, delete on public.sync_log from authenticated, anon;
grant select on public.sync_log to authenticated;

-- what the app may know about the connection (never the tokens)
create or replace function public.quickbooks_status()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.my_role() not in ('owner', 'manager') then null else (
    select jsonb_build_object('connected', true, 'company_name', c.company_name, 'environment', c.environment, 'realm_id', c.realm_id,
      'connected_at', c.connected_at, 'last_sync_at', c.last_sync_at, 'last_error', c.last_error,
      'needs_reconnect', c.refresh_expires_at is not null and c.refresh_expires_at < now())
    from quickbooks_connections c where c.company_id = public.my_company_id()) end;
$$;
grant execute on function public.quickbooks_status() to authenticated;

-- accountant packages: private files, one folder per company, owners/managers only
insert into storage.buckets (id, name, public) values ('exports', 'exports', false) on conflict (id) do nothing;
drop policy if exists "exports read" on storage.objects;
create policy "exports read" on storage.objects for select
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = public.my_company_id()::text and public.my_role() in ('owner', 'manager'));
drop policy if exists "exports write" on storage.objects;
create policy "exports write" on storage.objects for insert
  with check (bucket_id = 'exports' and (storage.foldername(name))[1] = public.my_company_id()::text and public.my_role() in ('owner', 'manager'));
drop policy if exists "exports delete" on storage.objects;
create policy "exports delete" on storage.objects for delete
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = public.my_company_id()::text and public.my_role() in ('owner', 'manager'));
