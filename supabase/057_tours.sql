-- 057: guided tours. Each person's tour progress (finished, dismissed, the step they stopped on, which
-- "What's new" tours they've seen) is saved with their settings, so "Continue tour" works on any device.
-- Owners and managers can see who on the team has finished their tour. Safe to run more than once.

alter table public.user_settings add column if not exists tours jsonb not null default '{}'::jsonb;

-- who on my team has finished their main tour (owners and managers only)
create or replace function public.team_tours()
returns table (user_id uuid, finished boolean)
language sql stable security definer set search_path = public as $$
  select p.id,
    coalesce(s.tours->'finished' ? (case p.role when 'crew' then 'crew' when 'rep' then 'rep' else 'full' end), false)
  from profiles p
  left join user_settings s on s.user_id = p.id
  where p.company_id = public.my_company_id()
    and public.my_role() in ('owner', 'manager')
$$;
grant execute on function public.team_tours() to authenticated;
