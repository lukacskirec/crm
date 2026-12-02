-- Starter schema: companies, team members with roles, clients, quotes, invoices.
-- Every row belongs to a company, and Row Level Security makes sure people
-- only ever see their own company's data.
--
-- Run this once in Supabase > SQL Editor (or with `supabase db push`).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  phone text,
  created_at timestamptz not null default now()
);

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- Code crew members type in to join this company.
  join_code text not null unique
    default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.memberships (
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'crew' check (role in ('owner', 'admin', 'crew')),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null,
  email text,
  phone text,
  address text,
  notes text,
  created_at timestamptz not null default now()
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  client_id uuid references public.clients (id) on delete set null,
  title text not null,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'accepted', 'declined')),
  total numeric(12, 2) not null default 0,
  created_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  client_id uuid references public.clients (id) on delete set null,
  quote_id uuid references public.quotes (id) on delete set null,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'paid', 'void')),
  total numeric(12, 2) not null default 0,
  due_date date,
  created_at timestamptz not null default now()
);

create index on public.memberships (user_id);
create index on public.clients (company_id);
create index on public.quotes (company_id);
create index on public.invoices (company_id);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer so policies don't recurse)
-- ---------------------------------------------------------------------------

create function public.is_member(cid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from memberships where company_id = cid and user_id = auth.uid()
  );
$$;

create function public.is_admin(cid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from memberships
    where company_id = cid and user_id = auth.uid() and role in ('owner', 'admin')
  );
$$;

-- Create a company and make the caller its owner.
create function public.create_company(company_name text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  insert into companies (name, created_by) values (company_name, auth.uid())
    returning id into new_id;
  insert into memberships (company_id, user_id, role)
    values (new_id, auth.uid(), 'owner');
  return new_id;
end;
$$;

-- Join a company as crew using its join code.
create function public.join_company(code text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  cid uuid;
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  select id into cid from companies where join_code = upper(trim(code));
  if cid is null then
    raise exception 'Invalid join code';
  end if;
  insert into memberships (company_id, user_id, role)
    values (cid, auth.uid(), 'crew')
    on conflict do nothing;
  return cid;
end;
$$;

-- Create a profile row automatically when someone signs up.
create function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into profiles (id, full_name)
    values (new.id, new.raw_user_meta_data ->> 'full_name');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.memberships enable row level security;
alter table public.clients enable row level security;
alter table public.quotes enable row level security;
alter table public.invoices enable row level security;

-- Profiles: you can see and edit your own.
create policy "own profile read" on public.profiles
  for select using (id = auth.uid());
create policy "own profile update" on public.profiles
  for update using (id = auth.uid());

-- Companies: members can see theirs; owners/admins can rename.
-- New companies are only created through create_company().
create policy "members read company" on public.companies
  for select using (public.is_member(id));
create policy "admins update company" on public.companies
  for update using (public.is_admin(id));

-- Memberships: members see their team; owners/admins manage everyone
-- except the owner. People join only through join_company().
create policy "members read team" on public.memberships
  for select using (public.is_member(company_id));
create policy "admins change roles" on public.memberships
  for update using (public.is_admin(company_id) and role <> 'owner')
  with check (role <> 'owner');
create policy "admins remove members" on public.memberships
  for delete using (public.is_admin(company_id) and role <> 'owner');

-- Clients: whole team can read; owners/admins can add and edit.
create policy "members read clients" on public.clients
  for select using (public.is_member(company_id));
create policy "admins write clients" on public.clients
  for all using (public.is_admin(company_id))
  with check (public.is_admin(company_id));

-- Quotes and invoices: owners/admins only (crew don't see pricing).
create policy "admins manage quotes" on public.quotes
  for all using (public.is_admin(company_id))
  with check (public.is_admin(company_id));
create policy "admins manage invoices" on public.invoices
  for all using (public.is_admin(company_id))
  with check (public.is_admin(company_id));
