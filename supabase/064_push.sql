-- 064: Push notifications to phones and computers (web push).
-- Every in-app alert (new booking, quote signed, quote declined, change request …) also goes to the
-- person's devices where they turned notifications on. The queue-send function delivers them.
-- Needs VAPID keys: see docs/PUSH_SETUP.md. Safe to run more than once.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push subs own" on public.push_subscriptions;
create policy "push subs own" on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create table if not exists public.push_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null default '',
  url text not null default '/dashboard',
  tag text,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists push_queue_status_idx on public.push_queue(status, created_at);
alter table public.push_queue enable row level security;  -- only the server reads it
revoke all on public.push_queue from anon, authenticated;

-- public key the app subscribes with (not secret). Set it with:
--   insert into app_settings(key, value) values ('vapid_public_key', '<your public key>')
--     on conflict (key) do update set value = excluded.value;
create table if not exists public.app_settings (key text primary key, value text not null default '');
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
create or replace function public.get_push_public_key() returns text language sql stable security definer set search_path = public as $$
  select value from app_settings where key = 'vapid_public_key'
$$;
grant execute on function public.get_push_public_key() to authenticated;

-- every alert → a push to that person, if they have a device signed up
create or replace function public.alert_to_push() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from push_subscriptions where user_id = new.user_id) then
    insert into push_queue(user_id, title, body, url, tag)
    values (new.user_id, left(new.title, 120), left(coalesce(new.body, ''), 240), coalesce(nullif(new.link, ''), '/dashboard'), new.kind);
  end if;
  return new;
end $$;
drop trigger if exists alert_to_push on public.app_alerts;
create trigger alert_to_push after insert on public.app_alerts for each row execute function public.alert_to_push();

-- texts coming in from clients → push to the company's owners and managers
do $$ begin
  if to_regclass('public.messages') is not null then
    execute $f$
      create or replace function public.inbound_text_to_push() returns trigger language plpgsql security definer set search_path = public as $g$
      declare who record; nm text;
      begin
        if coalesce(new.direction, '') <> 'in' then return new; end if;
        select name into nm from customers where id = new.customer_id;
        for who in select p.id from profiles p where p.company_id = new.company_id and p.role in ('owner', 'manager')
                     and exists (select 1 from push_subscriptions s where s.user_id = p.id) loop
          insert into push_queue(user_id, title, body, url, tag)
          values (who.id, 'Text from ' || coalesce(nm, nullif(new.from_phone, ''), 'a client'), left(coalesce(new.body, ''), 200), '/inbox', 'text');
        end loop;
        return new;
      end $g$;
    $f$;
    execute 'drop trigger if exists inbound_text_to_push on public.messages';
    execute 'create trigger inbound_text_to_push after insert on public.messages for each row execute function public.inbound_text_to_push()';
  end if;
end $$;

-- send a test to yourself from Settings
create or replace function public.push_test() returns void language plpgsql security definer set search_path = public as $$
begin
  insert into push_queue(user_id, title, body, url, tag) values (auth.uid(), 'Crewly notifications are on 🎉', 'You''ll get alerts for bookings, signed quotes and texts.', '/settings', 'test');
end $$;
grant execute on function public.push_test() to authenticated;

notify pgrst, 'reload schema';
