-- 020_expenses.sql — expense tracking: receipt photos, more categories, assigning to jobs/clients/
-- overhead, splitting a receipt across jobs, employee submissions with approval, reimbursements.
-- Builds on the existing public.expenses table (004_profit.sql). Safe to run more than once.
-- Run after 019_contracts.sql.

-- ---------- more on each expense ----------
alter table public.expenses add column if not exists vendor text not null default '';
alter table public.expenses add column if not exists subtotal numeric(12, 2);
alter table public.expenses add column if not exists tax numeric(12, 2);
alter table public.expenses add column if not exists receipt_path text not null default '';
alter table public.expenses add column if not exists scope text not null default 'overhead';     -- job | client | overhead
alter table public.expenses add column if not exists customer_id uuid references public.customers(id) on delete set null;
alter table public.expenses add column if not exists status text not null default 'approved';    -- pending | approved | rejected
alter table public.expenses add column if not exists submitted_by uuid references auth.users(id) on delete set null;
alter table public.expenses add column if not exists submitted_by_name text not null default '';
alter table public.expenses add column if not exists reimbursable boolean not null default false;
alter table public.expenses add column if not exists reimbursed_at timestamptz;
alter table public.expenses add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
alter table public.expenses add column if not exists reviewed_at timestamptz;
alter table public.expenses add column if not exists review_note text not null default '';
alter table public.expenses add column if not exists overhead_item_id uuid;   -- paying a recurring overhead item (021): not counted twice

-- the full category list (old rows keep their category: they're all in it)
do $$
declare r record;
begin
  for r in select conname from pg_constraint
    where conrelid = 'public.expenses'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%category%'
  loop execute format('alter table public.expenses drop constraint %I', r.conname); end loop;
end $$;
alter table public.expenses add constraint expenses_category_check check (category in (
  'materials', 'labour', 'fuel', 'equipment', 'tools', 'subcontractors', 'vehicle', 'office', 'marketing', 'insurance', 'overhead', 'other'));
do $$ begin
  alter table public.expenses add constraint expenses_scope_check check (scope in ('job', 'client', 'overhead'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.expenses add constraint expenses_status_check check (status in ('pending', 'approved', 'rejected'));
exception when duplicate_object then null; end $$;
create index if not exists expenses_status_idx on public.expenses(company_id, status);
create index if not exists expenses_submitter_idx on public.expenses(submitted_by);

-- ---------- where an expense goes: one row per job (a receipt can be split across jobs) ----------
create table if not exists public.expense_allocations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  expense_id uuid not null references public.expenses(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  amount numeric(12, 2) not null check (amount >= 0)
);
create index if not exists expense_alloc_expense_idx on public.expense_allocations(expense_id);
create index if not exists expense_alloc_job_idx on public.expense_allocations(job_id);
alter table public.expense_allocations enable row level security;

-- ---------- who can do what ----------
-- Owners and managers: everything. Everyone else: add their own expenses (they start as pending),
-- see their own, and change or delete their own while still pending.
drop policy if exists "expenses all" on public.expenses;
drop policy if exists "expenses managers" on public.expenses;
create policy "expenses managers" on public.expenses for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
drop policy if exists "expenses own read" on public.expenses;
create policy "expenses own read" on public.expenses for select
  using (company_id = public.my_company_id() and submitted_by = auth.uid());
drop policy if exists "expenses own add" on public.expenses;
create policy "expenses own add" on public.expenses for insert
  with check (company_id = public.my_company_id() and submitted_by = auth.uid() and status = 'pending');
drop policy if exists "expenses own change" on public.expenses;
create policy "expenses own change" on public.expenses for update
  using (company_id = public.my_company_id() and submitted_by = auth.uid() and status = 'pending')
  with check (company_id = public.my_company_id() and submitted_by = auth.uid() and status = 'pending');
drop policy if exists "expenses own delete" on public.expenses;
create policy "expenses own delete" on public.expenses for delete
  using (company_id = public.my_company_id() and submitted_by = auth.uid() and status = 'pending');

-- employees can't approve their own or mark them reimbursed: the server sets those
create or replace function public.expense_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() in ('owner', 'manager') or auth.uid() is null then
    if tg_op = 'INSERT' then new.submitted_by := coalesce(new.submitted_by, auth.uid()); end if;
    if new.status is distinct from coalesce(case when tg_op = 'UPDATE' then old.status end, '') and new.status in ('approved', 'rejected') then
      new.reviewed_by := auth.uid(); new.reviewed_at := now();
    end if;
    return new;
  end if;
  new.submitted_by := auth.uid();
  new.status := 'pending';
  new.reviewed_by := null; new.reviewed_at := null; new.reimbursed_at := null;
  if tg_op = 'UPDATE' then new.review_note := old.review_note; end if;
  select coalesce(nullif(full_name, ''), 'Team member') into new.submitted_by_name from profiles where id = auth.uid();
  return new;
end $$;
drop trigger if exists expenses_guard on public.expenses;
create trigger expenses_guard before insert or update on public.expenses for each row execute function public.expense_guard();

drop policy if exists "alloc managers" on public.expense_allocations;
create policy "alloc managers" on public.expense_allocations for all
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'))
  with check (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager'));
drop policy if exists "alloc own" on public.expense_allocations;
create policy "alloc own" on public.expense_allocations for all
  using (company_id = public.my_company_id() and exists (select 1 from expenses e where e.id = expense_id and e.submitted_by = auth.uid() and e.status = 'pending'))
  with check (company_id = public.my_company_id() and exists (select 1 from expenses e where e.id = expense_id and e.submitted_by = auth.uid() and e.status = 'pending'));
grant select, insert, update, delete on public.expenses, public.expense_allocations to authenticated;

-- ---------- receipt photos: private, kept with the expense ----------
-- Path: <company id>/<user id>/<file>. Owners/managers see all of the company's; others see their own.
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false) on conflict (id) do nothing;
drop policy if exists "receipts read" on storage.objects;
create policy "receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_company_id()::text
         and (public.my_role() in ('owner', 'manager') or (storage.foldername(name))[2] = auth.uid()::text));
drop policy if exists "receipts add" on storage.objects;
create policy "receipts add" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_company_id()::text
              and (storage.foldername(name))[2] = auth.uid()::text);
drop policy if exists "receipts remove" on storage.objects;
create policy "receipts remove" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = public.my_company_id()::text
         and public.my_role() in ('owner', 'manager'));
-- (receipts are kept even if an expense is deleted by an employee; owners/managers can remove them)

-- live updates for the approvals list
do $$ begin alter publication supabase_realtime add table public.expenses;
exception when duplicate_object then null; when undefined_object then null; end $$;
