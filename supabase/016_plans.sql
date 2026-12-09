-- Plans and developer mode.
-- plan: starter | pro | business. dev_mode: sees everything (Crewly team only).
-- Only Supabase itself (SQL editor / service role) can change plan or dev_mode; owners can't upgrade themselves.
alter table public.companies add column if not exists plan text not null default 'starter';
alter table public.companies add column if not exists dev_mode boolean not null default false;

create or replace function public.protect_company_plan()
returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.plan := old.plan;
    new.dev_mode := old.dev_mode;
  end if;
  return new;
end $$;
drop trigger if exists protect_company_plan on public.companies;
create trigger protect_company_plan before update on public.companies
  for each row execute function public.protect_company_plan();

-- Seat limit when someone joins with an invite link.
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
    values (auth.uid(), cid, p_full_name, 'rep')
    on conflict (id) do update
      set company_id = cid,
          full_name = coalesce(nullif(excluded.full_name, ''), profiles.full_name),
          role = case when profiles.company_id = cid then profiles.role else 'rep' end;
  return cid;
end $$;

-- Every company that exists today is ours (Lukacs & Brock): developer mode on.
update public.companies set dev_mode = true;
