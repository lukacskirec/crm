-- 012_client_details.sql — extra phones/emails and "how did they hear about us" on clients.
-- Safe to run more than once.

alter table public.customers add column if not exists extra_phones jsonb not null default '[]'::jsonb;
alter table public.customers add column if not exists extra_emails jsonb not null default '[]'::jsonb;
alter table public.customers add column if not exists lead_source text not null default '';
alter table public.customers add column if not exists lead_source_detail text not null default '';

-- extra_phones / extra_emails look like: [{"label": "Work", "value": "905-555-0100"}]
do $$ begin
  alter table public.customers add constraint customers_extra_phones_array check (jsonb_typeof(extra_phones) = 'array');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.customers add constraint customers_extra_emails_array check (jsonb_typeof(extra_emails) = 'array');
exception when duplicate_object then null; end $$;

create index if not exists customers_lead_source_idx on public.customers(company_id, lead_source);
