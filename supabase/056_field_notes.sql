-- 056: offline mode. What the crew records on a job: notes, the client's sign-off, and money collected on site
-- (cash / cheque). Rows are made on the phone with their own id, so a phone that sends one twice after a dead
-- zone only saves it once. Safe to run more than once.

create table if not exists public.job_field_notes (
  id uuid primary key,                                   -- made on the phone
  company_id uuid not null references public.companies(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  kind text not null check (kind in ('note', 'signature', 'payment')),
  body text not null default '' check (length(body) <= 4000),
  amount numeric(12, 2) check (amount is null or (amount >= 0 and amount < 10000000)),
  method text not null default '' check (method in ('', 'cash', 'cheque', 'etransfer', 'other')),
  signer_name text not null default '' check (length(signer_name) <= 200),
  signature text not null default '' check (length(signature) <= 400000), -- small PNG as a data URL
  by_user uuid references auth.users(id) on delete set null default auth.uid(),
  by_name text not null default '',
  happened_at timestamptz not null default now(),       -- when it happened on the phone, not when it synced
  created_at timestamptz not null default now()
);
create index if not exists job_field_notes_job_idx on public.job_field_notes(job_id, happened_at);
create index if not exists job_field_notes_company_idx on public.job_field_notes(company_id, created_at desc);
alter table public.job_field_notes enable row level security;

-- read: owners and managers, and anyone on the job (crew only see their own jobs' notes)
drop policy if exists "field notes read" on public.job_field_notes;
create policy "field notes read" on public.job_field_notes for select
  using (company_id = public.my_company_id() and (public.my_role() in ('owner', 'manager') or public.on_job(job_id)));

-- add: someone on the job, as themselves
drop policy if exists "field notes add" on public.job_field_notes;
create policy "field notes add" on public.job_field_notes for insert
  with check (company_id = public.my_company_id() and by_user = auth.uid() and public.on_job(job_id));

-- remove: owners and managers, or the person who added it
drop policy if exists "field notes remove" on public.job_field_notes;
create policy "field notes remove" on public.job_field_notes for delete
  using (company_id = public.my_company_id() and (by_user = auth.uid() or public.my_role() in ('owner', 'manager')));

-- the office hears about money collected and sign-offs (the bell), once per row
create or replace function public.job_field_note_alert()
returns trigger language plpgsql security definer set search_path = public as $$
declare j record;
begin
  if new.kind not in ('payment', 'signature') then return new; end if;
  if to_regclass('public.app_alerts') is null then return new; end if;
  select customer_name, customer_id into j from jobs where id = new.job_id;
  begin
    insert into app_alerts (company_id, user_id, kind, title, body, link)
    select new.company_id, p.id, 'field_' || new.kind,
      case when new.kind = 'payment'
        then coalesce(nullif(new.by_name, ''), 'The crew') || ' collected $' || to_char(coalesce(new.amount, 0), 'FM999,999,990.00') || ' (' || coalesce(nullif(new.method, ''), 'other') || ')'
        else coalesce(nullif(new.signer_name, ''), 'The client') || ' signed off on the job' end,
      coalesce(j.customer_name, 'A job'),
      '/jobs/' || new.job_id
    from profiles p where p.company_id = new.company_id and p.role in ('owner', 'manager');
  exception when others then null; -- the alert is a nice-to-have: never block saving the note
  end;
  return new;
end $$;
drop trigger if exists job_field_note_alert on public.job_field_notes;
create trigger job_field_note_alert after insert on public.job_field_notes
  for each row execute function public.job_field_note_alert();
