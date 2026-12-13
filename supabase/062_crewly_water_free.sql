-- 062: Design studio "Crewly water" pictures (painted by the app, no AI) don't count toward the daily AI limit.
-- design_renders_today(): AI renders and Find driveway & lawn in the last 24 hours. Safe to run more than once.

create or replace function public.design_renders_today() returns integer
language sql stable security definer set search_path = public as $$
  select (select count(*) from design_renders
           where company_id = public.my_company_id() and created_at > now() - interval '24 hours'
             and model is distinct from 'crewly-water')::int
       + (select count(*) from design_ai_uses where company_id = public.my_company_id() and created_at > now() - interval '24 hours')::int
$$;
grant execute on function public.design_renders_today() to authenticated;
