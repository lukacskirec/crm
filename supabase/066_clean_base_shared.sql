-- 066: Design studio clean base picture.
-- A design can have a clean AI redraw of its blurry aerial photo (designs.base.clean.path) to draw on. The client's
-- shared link (no sign-in) may open that picture too, besides the base photo, the saved plan sheet and the chosen render.
-- No new tables or columns: the clean picture lives in designs.base (json). Safe to run more than once.

create or replace function public.design_image_shared(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from designs d
    where d.share_token is not null
      and ((d.base->>'path') = p_name
        or (d.base->'clean'->>'path') = p_name
        or d.sheet_path = p_name
        or exists (select 1 from design_renders r where r.id = d.chosen_render_id and r.path = p_name)))
$$;
grant execute on function public.design_image_shared(text) to anon, authenticated;
