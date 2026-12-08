-- 037: App lock. Face ID / Touch ID / fingerprint unlock with passkeys (WebAuthn), checked on the server.
-- Safe to run more than once.
--
-- user_passkeys: one row per device a person turned Face ID unlock on for. Only the PUBLIC key is stored
-- (the private key never leaves the phone's secure chip). Rows are written only by the `passkey` Edge
-- Function after it has verified the phone's signature; people can see and remove their own devices.
-- passkey_challenges: one-time challenges, valid for 2 minutes, used once. No user access at all.

create table if not exists public.user_passkeys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete cascade,
  credential_id text not null unique,             -- base64url
  public_key text not null,                        -- base64url COSE key
  counter bigint not null default 0,
  transports text[] not null default '{}',
  rp_id text not null,                             -- the site it works on (e.g. crm-lb-b1fc.vercel.app)
  device_name text not null default 'This device',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists user_passkeys_user_idx on public.user_passkeys(user_id);
alter table public.user_passkeys enable row level security;
drop policy if exists "passkeys own read" on public.user_passkeys;
create policy "passkeys own read" on public.user_passkeys for select using (user_id = auth.uid());
drop policy if exists "passkeys own remove" on public.user_passkeys;
create policy "passkeys own remove" on public.user_passkeys for delete using (user_id = auth.uid());
grant select, delete on public.user_passkeys to authenticated;
-- the public key and counter aren't needed in the app; hide them from the browser
revoke select on public.user_passkeys from authenticated;
grant select (id, user_id, device_name, rp_id, created_at, last_used_at) on public.user_passkeys to authenticated;

create table if not exists public.passkey_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('register', 'unlock')),
  challenge text not null,
  rp_id text not null,
  origin text not null,
  expires_at timestamptz not null default now() + interval '2 minutes',
  used_at timestamptz
);
create index if not exists passkey_challenges_user_idx on public.passkey_challenges(user_id, expires_at);
alter table public.passkey_challenges enable row level security;
revoke all on public.passkey_challenges from anon, authenticated;

-- owner control: { require_lock: true } = everyone on the team must use the app lock
alter table public.company_settings add column if not exists security jsonb not null default '{}'::jsonb;

-- crew read settings through company_settings_crew (036): add the security settings to it
do $$
begin
  if exists (select 1 from pg_views where schemaname = 'public' and viewname = 'company_settings_crew') then
    execute 'drop view public.company_settings_crew';
    execute $v$create view public.company_settings_crew with (security_barrier = true) as
      select s.company_id, s.field, s.calendar - 'reminders_cost' as calendar, s.crew, s.security, s.updated_at
      from public.company_settings s where s.company_id = public.my_company_id()$v$;
    execute 'grant select on public.company_settings_crew to authenticated';
  end if;
end $$;
