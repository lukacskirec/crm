-- Team invites and roles. Run after schema.sql. Safe to run more than once.

alter table public.companies add column if not exists invite_code text;
update public.companies set invite_code = upper(substr(md5(random()::text), 1, 8)) where invite_code is null;
alter table public.companies alter column invite_code set default upper(substr(md5(random()::text), 1, 8));
create unique index if not exists companies_invite_code_idx on public.companies(invite_code);

-- Join a company with its invite code (new members start as reps)
create or replace function public.join_company(p_code text, p_full_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Not logged in'; end if;
  select id into cid from companies where invite_code = upper(trim(p_code));
  if cid is null then raise exception 'That invite code is not valid'; end if;
  insert into profiles(id, company_id, full_name, role)
    values (auth.uid(), cid, p_full_name, 'rep')
    on conflict (id) do update
      set company_id = cid,
          full_name = coalesce(nullif(excluded.full_name, ''), profiles.full_name),
          role = case when profiles.company_id = cid then profiles.role else 'rep' end;
  return cid;
end $$;

-- Look up a company's name from an invite code (shown on the join page)
create or replace function public.invite_company_name(p_code text)
returns text language sql stable security definer set search_path = public as $$
  select name from companies where invite_code = upper(trim(p_code))
$$;

-- Owners and managers can change roles and remove people
create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','manager'))
$$;

create or replace function public.set_member_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Only owners and managers can change roles'; end if;
  if p_role not in ('owner','manager','rep','crew') then raise exception 'Unknown role'; end if;
  if p_role = 'owner' and not exists(select 1 from profiles where id = auth.uid() and role = 'owner') then
    raise exception 'Only an owner can make someone an owner';
  end if;
  update profiles set role = p_role where id = p_user and company_id = public.my_company_id();
end $$;

create or replace function public.remove_member(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Only owners and managers can remove people'; end if;
  if p_user = auth.uid() then raise exception 'You cannot remove yourself'; end if;
  update profiles set company_id = null where id = p_user and company_id = public.my_company_id();
end $$;

create or replace function public.new_invite_code()
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.is_manager() then raise exception 'Only owners and managers can do that'; end if;
  c := upper(substr(md5(random()::text), 1, 8));
  update companies set invite_code = c where id = public.my_company_id();
  return c;
end $$;
