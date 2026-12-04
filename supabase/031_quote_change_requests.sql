-- 031: clients can ask for changes on their quote link (before or after signing). Needs 030. Safe to run twice.

alter table public.quotes add column if not exists changes_requested_at timestamptz;

create table if not exists public.quote_change_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  quote_id uuid not null references public.quotes(id) on delete cascade,
  name text not null default '',
  message text not null check (char_length(message) between 1 and 2000),
  ip text not null default '',
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references auth.users(id) on delete set null
);
create index if not exists quote_change_requests_quote_idx on public.quote_change_requests(quote_id, created_at desc);
alter table public.quote_change_requests enable row level security;
drop policy if exists "change requests read" on public.quote_change_requests;
create policy "change requests read" on public.quote_change_requests for select
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'));
-- the team can mark a request as handled; nothing else changes
drop policy if exists "change requests handle" on public.quote_change_requests;
create policy "change requests handle" on public.quote_change_requests for update
  using (company_id = public.my_company_id() and public.my_role() in ('owner', 'manager', 'rep'))
  with check (company_id = public.my_company_id());
grant select, update on public.quote_change_requests to authenticated;


-- the client's "Request changes" button
create or replace function public.request_quote_changes(p_token uuid, p_name text, p_message text) returns text
language plpgsql security definer set search_path = public as $$
declare
  q quotes; hdr json; ip text; who record; title text; msg text := left(trim(coalesce(p_message, '')), 2000);
begin
  if msg = '' then raise exception 'Please say what you''d like changed'; end if;
  select * into q from quotes where token = p_token;
  if q.id is null or q.status not in ('sent', 'accepted') then raise exception 'This quote can''t be changed from here. Please contact us directly.'; end if;
  if (select count(*) from quote_change_requests where quote_id = q.id and handled_at is null) >= 5 then
    raise exception 'You''ve already sent a few requests. We''ll be in touch soon.';
  end if;
  begin hdr := current_setting('request.headers', true)::json; exception when others then hdr := null; end;
  ip := trim(split_part(coalesce(hdr->>'cf-connecting-ip', hdr->>'x-forwarded-for', hdr->>'x-real-ip', ''), ',', 1));
  insert into quote_change_requests (company_id, quote_id, name, message, ip) values (q.company_id, q.id, left(trim(coalesce(p_name, '')), 120), msg, ip);
  update quotes set changes_requested_at = now() where id = q.id;

  title := coalesce(nullif(trim(p_name), ''), nullif(q.client_name, ''), 'A client') || ' asked for changes';
  for who in
    select p.id, coalesce(u.email, '') as email, coalesce(p.phone, '') as phone, (p.id = q.salesperson_id) as is_sales
    from profiles p left join auth.users u on u.id = p.id
    where p.company_id = q.company_id and (p.role in ('owner', 'manager') or p.id = q.salesperson_id)
  loop
    insert into app_alerts (company_id, user_id, kind, title, body, link, quote_id)
    values (q.company_id, who.id, 'quote_changes', title, '"' || left(msg, 160) || '"', '/quotes/' || q.id, q.id);
    if who.is_sales then
      if who.phone <> '' then
        insert into message_queue (company_id, quote_id, kind, channel, to_addr, body) values (q.company_id, q.id, 'team_alert', 'sms', who.phone, title || ' on "' || coalesce(q.title, 'their quote') || '": ' || left(msg, 300));
      end if;
      if who.email <> '' then
        insert into message_queue (company_id, quote_id, kind, channel, to_addr, subject, body) values (q.company_id, q.id, 'team_alert', 'email', who.email, title, msg);
      end if;
    end if;
  end loop;
  return 'sent';
end $$;
grant execute on function public.request_quote_changes(uuid, text, text) to anon, authenticated;

-- an approval answers any open requests
create or replace function public.quote_changes_answered() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    update quote_change_requests set handled_at = now() where quote_id = new.id and handled_at is null;
    new.changes_requested_at := null;
  end if;
  return new;
end $$;
drop trigger if exists quote_changes_answered on public.quotes;
create trigger quote_changes_answered before update of status on public.quotes for each row execute function public.quote_changes_answered();

-- ---------- the client's quote page: whether they've asked for changes ----------
create or replace function public.get_public_quote(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare q quotes; c companies; t quote_templates; photos json; sig quote_signatures;
begin
  select * into q from quotes where token = p_token;
  if q.id is null or q.status not in ('draft', 'sent', 'accepted', 'declined') then return null; end if;
  select * into c from companies where id = q.company_id;
  select * into sig from quote_signatures where quote_id = q.id and action = 'accepted' order by signed_at desc limit 1;
  if q.status = 'sent' and q.viewed_at is null then update quotes set viewed_at = now() where id = q.id; end if;
  select * into t from quote_templates where company_id = q.company_id and (id = q.template_id or (q.template_id is null and is_default)) order by (id = q.template_id) desc nulls last limit 1;
  if coalesce((q.show->>'gallery')::boolean, false) and q.gallery_service <> '' then
    select coalesce(json_agg(json_build_object('path', g.path, 'caption', g.caption) order by g.sort, g.created_at), '[]'::json) into photos
    from gallery_photos g
    where g.company_id = q.company_id and g.service = q.gallery_service
      and (q.gallery_photos is null or g.path = any (q.gallery_photos));
  end if;
  return json_build_object(
    'company', c.name, 'client_name', q.client_name, 'address', q.address, 'title', q.title,
    'items', q.items, 'subtotal', q.subtotal, 'tax_rate', q.tax_rate, 'tax', q.tax, 'total', q.total,
    'deposit_percent', q.deposit_percent, 'notes', q.notes, 'status', q.status, 'sent_at', q.sent_at,
    'signed_name', q.signed_name, 'approved_at', q.approved_at, 'created_at', q.created_at,
    'description', q.description, 'salesperson_name', q.salesperson_name, 'valid_until', q.valid_until,
    'currency', q.currency, 'discount', q.discount, 'discount_type', q.discount_type, 'discount_value', q.discount_value,
    'deposit', q.deposit, 'deposit_type', q.deposit_type, 'deposit_amount', q.deposit_amount, 'balance', q.balance,
    'start_date', q.start_date, 'approve_within_days', q.approve_within_days, 'columns', q.columns,
    'show', q.show, 'terms', q.terms, 'gallery', coalesce(photos, '[]'::json), 'chosen_optional', q.chosen_optional,
    'preview', q.status = 'draft', 'payment_schedule', q.payment_schedule,
    'signature', case when q.status = 'accepted' then q.signature end,
    'changes_requested_at', q.changes_requested_at, 'ref_code', sig.ref_code, 'signed_at', sig.signed_at,
    'template', case when t.id is null then null else json_build_object('logo_path', t.logo_path, 'color', t.color, 'accent', t.accent,
      'font', t.font, 'header', t.header, 'sections', t.sections) end
  );
end $$;
grant execute on function public.get_public_quote(uuid) to anon, authenticated;
