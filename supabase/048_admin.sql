-- 048: Super admin panel for the Crewly founders (Lukacs and Brock).
-- Only people in platform_admins can call these functions; everyone else gets "Not allowed".
-- Safe to run more than once.

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
-- no policies: nobody can read or change this table from the app, only these functions can
revoke all on public.platform_admins from anon, authenticated;

-- The founders: the owners of WaveWorks (Lukacs) and Edens Landscaping (Brock).
insert into public.platform_admins(user_id)
  select p.id from profiles p join companies c on c.id = p.company_id
  where p.role = 'owner' and c.name in ('WaveWorks', 'Edens Landscaping')
on conflict do nothing;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from platform_admins where user_id = auth.uid())
$$;
grant execute on function public.is_platform_admin() to authenticated;

-- Every business with its owner, plan, size and last activity.
create or replace function public.admin_overview()
returns json language plpgsql stable security definer set search_path = public, auth as $$
declare out json;
begin
  if not public.is_platform_admin() then raise exception 'Not allowed'; end if;
  select json_build_object(
    'generated_at', now(),
    'companies', coalesce(json_agg(row_to_json(x) order by x.created_at desc), '[]'::json)
  ) into out
  from (
    select c.id, c.name, c.created_at, c.plan, c.dev_mode, c.services, c.booking_slug,
      (select p.full_name from profiles p where p.company_id = c.id and p.role = 'owner' order by p.created_at limit 1) as owner_name,
      (select u.email from profiles p join auth.users u on u.id = p.id where p.company_id = c.id and p.role = 'owner' order by p.created_at limit 1) as owner_email,
      (select count(*) from profiles p where p.company_id = c.id) as members,
      (select count(*) from customers t where t.company_id = c.id and not coalesce(t.is_sample, false)) as clients,
      (select count(*) from jobs t where t.company_id = c.id and not coalesce(t.is_sample, false)) as jobs,
      (select count(*) from quotes t where t.company_id = c.id and not coalesce(t.is_sample, false)) as quotes,
      (select count(*) from invoices t where t.company_id = c.id and not coalesce(t.is_sample, false)) as invoices,
      (select count(*) from pins t where t.company_id = c.id and not coalesce(t.is_sample, false)) as pins,
      (select count(*) from jobs t where t.company_id = c.id and t.booked_online) as online_bookings,
      greatest(
        (select max(u.last_sign_in_at) from profiles p join auth.users u on u.id = p.id where p.company_id = c.id),
        (select max(t.updated_at) from customers t where t.company_id = c.id),
        (select max(t.updated_at) from jobs t where t.company_id = c.id),
        (select max(t.updated_at) from quotes t where t.company_id = c.id),
        (select max(t.updated_at) from pins t where t.company_id = c.id)
      ) as last_active,
      exists(select 1 from profiles p join platform_admins a on a.user_id = p.id where p.company_id = c.id) as is_founder
    from companies c
  ) x;
  return out;
end $$;
grant execute on function public.admin_overview() to authenticated;

-- Change a business's plan and developer mode.
create or replace function public.admin_set_company(p_company uuid, p_plan text, p_dev boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Not allowed'; end if;
  if p_plan not in ('starter', 'pro', 'business') then raise exception 'Unknown plan'; end if;
  update companies set plan = p_plan, dev_mode = coalesce(p_dev, false) where id = p_company;
end $$;
grant execute on function public.admin_set_company(uuid, text, boolean) to authenticated;

notify pgrst, 'reload schema';
