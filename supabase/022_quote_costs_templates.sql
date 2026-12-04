-- 022: internal costs on quotes (never shown to the client) and reusable quote templates.
-- Safe to run more than once.

-- Internal costs per line, keyed by line id: { "<line id>": { "materials": 120, "labour": 200, "equipment": 0, "subcontractor": 0 } }
-- Kept out of quotes.items on purpose: the client's quote link (get_public_quote) lists its fields one by one
-- and never includes these two columns.
alter table public.quotes add column if not exists costs jsonb not null default '{}'::jsonb;
alter table public.quotes add column if not exists markup numeric(6, 2);

-- "Save as template" / "Template": a quote's service, wording and line items, ready to reuse.
-- (public.quote_templates is the quote *look*: logo, colours, fonts. This is the content.)
create table if not exists public.quote_starters (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  name text not null check (char_length(name) between 1 and 80),
  service text not null default '',
  data jsonb not null default '{}'::jsonb,   -- title, description, notes, terms, items, costs, markup, columns, show
  created_at timestamptz not null default now()
);
create index if not exists quote_starters_company_idx on public.quote_starters(company_id, service);
alter table public.quote_starters enable row level security;

drop policy if exists "quote starters read" on public.quote_starters;
create policy "quote starters read" on public.quote_starters for select
  using (company_id = public.my_company_id());

drop policy if exists "quote starters add" on public.quote_starters;
create policy "quote starters add" on public.quote_starters for insert
  with check (company_id = public.my_company_id() and created_by = auth.uid());

-- whoever made it, or an owner/manager, can rename or remove it
drop policy if exists "quote starters change" on public.quote_starters;
create policy "quote starters change" on public.quote_starters for update
  using (company_id = public.my_company_id() and (created_by = auth.uid() or public.my_role() in ('owner', 'manager')))
  with check (company_id = public.my_company_id());
drop policy if exists "quote starters remove" on public.quote_starters;
create policy "quote starters remove" on public.quote_starters for delete
  using (company_id = public.my_company_id() and (created_by = auth.uid() or public.my_role() in ('owner', 'manager')));
