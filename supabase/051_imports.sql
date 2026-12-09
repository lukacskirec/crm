-- 051: Settings → Import. Bring in clients, quotes, invoices, jobs, payments and expenses from other apps.
-- Every imported row remembers which import it came from (import_id) and its original number / ID
-- (import_key), so importing the same file again skips what's already here, and an import can be undone.
-- Safe to run more than once.

create table if not exists public.imports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null default public.my_company_id() references public.companies(id) on delete cascade,
  kind text not null check (kind in ('clients', 'quotes', 'invoices', 'jobs', 'payments', 'expenses', 'services')),
  source text not null default '',
  file_name text not null default '',
  counts jsonb not null default '{}'::jsonb,   -- { added, matched, skipped, clients_added }
  mapping jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists imports_company_idx on public.imports(company_id, created_at desc);
alter table public.imports enable row level security;
drop policy if exists "imports read" on public.imports;
create policy "imports read" on public.imports for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
drop policy if exists "imports add" on public.imports;
create policy "imports add" on public.imports for insert
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
drop policy if exists "imports update" on public.imports;
create policy "imports update" on public.imports for update
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
grant select, insert, update on public.imports to authenticated;

do $$
declare t text;
begin
  foreach t in array array['customers', 'quotes', 'invoices', 'jobs', 'payments', 'expenses', 'company_services'] loop
    execute format('alter table public.%I add column if not exists import_id uuid references public.imports(id) on delete set null', t);
    execute format('alter table public.%I add column if not exists import_key text', t);
    execute format('create unique index if not exists %I on public.%I(company_id, import_key) where import_key is not null', t || '_import_key_idx', t);
    execute format('create index if not exists %I on public.%I(import_id) where import_id is not null', t || '_import_id_idx', t);
  end loop;
end $$;

-- also used by automatic follow-ups (050); old overdue invoices that were imported get it switched on
alter table public.invoices add column if not exists reminders_paused boolean not null default false;

-- after an import: no automatic texts or emails for what came in, and new invoice numbers carry on after the highest one
create or replace function public.import_finish(p_import uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  imp imports;
  top bigint;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can import'; end if;
  select * into imp from imports where id = p_import and company_id = public.my_company_id();
  if not found then raise exception 'Import not found'; end if;
  update message_queue q set status = 'skipped', error = 'Imported, not sent'
  where q.status = 'queued' and q.company_id = imp.company_id
    and (q.job_id in (select id from jobs where import_id = p_import)
         or q.customer_id in (select id from customers where import_id = p_import));
  if imp.kind = 'invoices' then
    select max(number) into top from invoices where company_id = imp.company_id;
    if top is not null then
      perform setval(pg_get_serial_sequence('public.invoices', 'number'),
        greatest(top, coalesce(pg_sequence_last_value(pg_get_serial_sequence('public.invoices', 'number')::regclass), 1)));
    end if;
  end if;
end $$;

-- undo: removes exactly what this import added (within 7 days); clients it added stay if anything else now uses them
create or replace function public.import_undo(p_import uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  imp imports;
  n_pay int; n_exp int; n_inv int; n_job int; n_quo int; n_cus int; n_svc int;
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can undo an import'; end if;
  select * into imp from imports where id = p_import and company_id = public.my_company_id();
  if not found then raise exception 'Import not found'; end if;
  if imp.undone_at is not null then raise exception 'This import was already undone'; end if;
  if imp.created_at < now() - interval '7 days' then raise exception 'Imports can only be undone for 7 days'; end if;
  delete from payments where import_id = p_import and company_id = imp.company_id; get diagnostics n_pay = row_count;
  delete from expenses where import_id = p_import and company_id = imp.company_id; get diagnostics n_exp = row_count;
  delete from invoices where import_id = p_import and company_id = imp.company_id; get diagnostics n_inv = row_count;
  delete from jobs where import_id = p_import and company_id = imp.company_id; get diagnostics n_job = row_count;
  delete from quotes where import_id = p_import and company_id = imp.company_id; get diagnostics n_quo = row_count;
  delete from customers c where c.import_id = p_import and c.company_id = imp.company_id
    and not exists (select 1 from quotes x where x.customer_id = c.id)
    and not exists (select 1 from invoices x where x.customer_id = c.id)
    and not exists (select 1 from jobs x where x.customer_id = c.id);
  get diagnostics n_cus = row_count;
  delete from company_services where import_id = p_import and company_id = imp.company_id; get diagnostics n_svc = row_count;
  update imports set undone_at = now() where id = p_import;
  return jsonb_build_object('payments', n_pay, 'expenses', n_exp, 'invoices', n_inv, 'jobs', n_job, 'quotes', n_quo, 'clients', n_cus, 'services', n_svc);
end $$;
grant execute on function public.import_finish(uuid), public.import_undo(uuid) to authenticated;

notify pgrst, 'reload schema';
