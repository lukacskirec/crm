-- 033: "Send a test to me" links. Opening a test link shows the quote exactly as the client sees it,
-- but never counts as the client opening it (viewed_at is left alone). Safe to run more than once.
create or replace function public.get_public_quote_test(p_token uuid) returns json
language plpgsql security definer set search_path = public as $$
declare
  before timestamptz;
  out json;
begin
  select viewed_at into before from quotes where token = p_token;
  out := public.get_public_quote(p_token);
  -- get_public_quote marks a sent quote as opened; a test isn't the client, so undo that
  if before is null then
    update quotes set viewed_at = null where token = p_token and viewed_at is not null;
  end if;
  return out;
end $$;
grant execute on function public.get_public_quote_test(uuid) to anon, authenticated;
