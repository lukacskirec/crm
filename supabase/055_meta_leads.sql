-- 055: Connect Facebook: Facebook and Instagram lead ads straight into Crewly (no Zapier).
-- The Page tokens live here and are only read by the server (service role); the app sees names and status only.
-- Safe to run more than once.

create table if not exists public.meta_pages (
  page_id text primary key,                 -- one Facebook Page can only feed one Crewly company
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null default '',
  token text not null default '',           -- Page access token (never sent to the app)
  status text not null default 'pending' check (status in ('pending', 'connected')),
  fb_user_id text not null default '',      -- who connected it (for Meta's data deletion requests)
  connected_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  connected_at timestamptz,
  last_lead_at timestamptz,
  last_error text not null default ''
);
create index if not exists meta_pages_company_idx on public.meta_pages(company_id);
alter table public.meta_pages enable row level security;
-- no policies: only the server (service role) reads or writes this table directly
revoke all on public.meta_pages from anon, authenticated;

-- what the app may see: names and status, never tokens
create or replace function public.meta_pages_list() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('page_id', page_id, 'name', name, 'status', status, 'connected_at', connected_at,
         'last_lead_at', last_lead_at, 'last_error', last_error) order by name), '[]'::json)
  from meta_pages where company_id = public.my_company_id() and status = 'connected' and public.my_role() in ('owner', 'manager')
$$;
grant execute on function public.meta_pages_list() to authenticated;

-- a lead from a connected Page (called by the server only)
create or replace function public.meta_lead_in(p_page text, p jsonb, p_source text) returns json
language plpgsql security definer set search_path = public as $$
declare co uuid; res json;
begin
  select company_id into co from meta_pages where page_id = p_page and status = 'connected';
  if co is null then return json_build_object('ok', false, 'reason', 'Page not connected'); end if;
  res := public.lead_create(co, p, 'facebook', coalesce(nullif(p_source, ''), 'meta_ads'));
  update meta_pages set last_lead_at = now(), last_error = '' where page_id = p_page;
  return res;
end $$;
revoke execute on function public.meta_lead_in(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.meta_lead_in(text, jsonb, text) to service_role;
grant all on public.meta_pages to service_role;

notify pgrst, 'reload schema';
