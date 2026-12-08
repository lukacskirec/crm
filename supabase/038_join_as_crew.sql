-- 038: People who join with the invite code start as Crew (today's jobs, no prices) instead of Sales rep.
-- The owner or a manager can change their role on the Team page. Someone already on the team keeps their role.
-- Safe to run more than once.
create or replace function public.join_company(p_code text, p_full_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid; cplan text; cdev boolean; used int; max_seats int;
begin
  if auth.uid() is null then raise exception 'Not logged in'; end if;
  select id, plan, dev_mode into cid, cplan, cdev from companies where invite_code = upper(trim(p_code));
  if cid is null then raise exception 'That invite code is not valid'; end if;
  if not cdev and not exists (select 1 from profiles where id = auth.uid() and company_id = cid) then
    max_seats := case cplan when 'starter' then 1 when 'pro' then 5 else null end;
    select count(*) into used from profiles where company_id = cid;
    if max_seats is not null and used >= max_seats then
      raise exception 'This team is full on its current plan. Ask the owner to upgrade.';
    end if;
  end if;
  insert into profiles(id, company_id, full_name, role)
    values (auth.uid(), cid, p_full_name, 'crew')
    on conflict (id) do update
      set company_id = cid,
          full_name = coalesce(nullif(excluded.full_name, ''), profiles.full_name),
          role = case when profiles.company_id = cid then profiles.role else 'crew' end;
  return cid;
end $$;
