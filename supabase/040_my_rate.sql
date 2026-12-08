-- 040: Everyone can see their own pay rate in "My hours". Their estimated gross pay still only shows when
-- the owner turns on "Crew can see their own pay" (show_pay). Nobody can see anyone else's rate.
-- Safe to run more than once. Run after 039.
create or replace function public.my_pay()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when r.user_id is null then null else jsonb_build_object(
    'pay_type', r.pay_type,
    'hourly_wage', r.hourly_wage,
    'job_rates', r.job_rates,
    'show_pay', coalesce(public.payroll_setting(public.my_company_id(), 'show_pay', 'false')::boolean, false)
                or public.my_role() in ('owner', 'manager')
  ) end
  from (select 1) one
  left join pay_rates r on r.company_id = public.my_company_id() and r.user_id = auth.uid();
$$;
grant execute on function public.my_pay() to authenticated;
