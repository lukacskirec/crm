-- 045: Team chat. One group chat per company for everyone who has signed in with their own account.
-- Safe to run more than once.

create table if not exists public.team_messages (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null default public.my_company_id() references public.companies(id) on delete cascade,
  sender uuid default auth.uid() references public.profiles(id) on delete set null,
  body text not null default '',
  photo_path text,
  mentions uuid[] not null default '{}',
  pinned boolean not null default false,
  pinned_by uuid references public.profiles(id) on delete set null,
  deleted_at timestamptz,
  client_id text,                         -- set by the phone, so a message sent twice (offline retry) only lands once
  created_at timestamptz not null default now(),
  constraint team_messages_has_content check (deleted_at is not null or length(trim(body)) > 0 or photo_path is not null),
  constraint team_messages_body_len check (length(body) <= 4000)
);
create unique index if not exists team_messages_client_idx on public.team_messages(company_id, client_id);
create index if not exists team_messages_company_idx on public.team_messages(company_id, created_at desc);

alter table public.team_messages enable row level security;
drop policy if exists "team chat read" on public.team_messages;
create policy "team chat read" on public.team_messages for select to authenticated
  using (company_id = public.my_company_id());
drop policy if exists "team chat send" on public.team_messages;
create policy "team chat send" on public.team_messages for insert to authenticated
  with check (company_id = public.my_company_id() and sender = auth.uid() and not pinned and deleted_at is null
              and (photo_path is null or split_part(photo_path, '/', 1) = public.my_company_id()::text));
-- no update/delete policies: deleting and pinning go through the functions below
grant select, insert on public.team_messages to authenticated;

-- who has read up to when (unread counts and "Seen by")
create table if not exists public.team_chat_reads (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  last_read_at timestamptz not null default now()
);
alter table public.team_chat_reads enable row level security;
drop policy if exists "team chat reads" on public.team_chat_reads;
create policy "team chat reads" on public.team_chat_reads for select to authenticated
  using (company_id = public.my_company_id());
grant select on public.team_chat_reads to authenticated;

create or replace function public.team_chat_read() returns timestamptz
language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_company_id();
begin
  if c is null or auth.uid() is null then return null; end if;
  insert into team_chat_reads (user_id, company_id, last_read_at) values (auth.uid(), c, now())
  on conflict (user_id) do update set company_id = c, last_read_at = now();
  return now();
end $$;
grant execute on function public.team_chat_read() to authenticated;

-- messages from others since I last read (for someone new: since they joined)
create or replace function public.team_chat_unread() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from team_messages m
  where m.company_id = public.my_company_id() and m.deleted_at is null and m.sender is distinct from auth.uid()
    and m.created_at > coalesce(
      (select r.last_read_at from team_chat_reads r where r.user_id = auth.uid() and r.company_id = public.my_company_id()),
      (select p.created_at from profiles p where p.id = auth.uid()), now())
$$;
grant execute on function public.team_chat_unread() to authenticated;

-- delete: your own message within 15 minutes, or any message for owners and managers
create or replace function public.team_chat_delete(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare m team_messages;
begin
  select * into m from team_messages where id = p_id and company_id = public.my_company_id();
  if not found or m.deleted_at is not null then raise exception 'Message not found'; end if;
  if public.my_role() not in ('owner', 'manager') then
    if m.sender is distinct from auth.uid() then raise exception 'You can only delete your own messages'; end if;
    if m.created_at < now() - interval '15 minutes' then raise exception 'Messages can only be deleted for 15 minutes after sending'; end if;
  end if;
  update team_messages set deleted_at = now(), body = '', photo_path = null, mentions = '{}', pinned = false where id = p_id;
  return m.photo_path; -- the phone removes the photo file
end $$;
grant execute on function public.team_chat_delete(uuid) to authenticated;

-- pin one message to the top (owners and managers). p_on false unpins.
create or replace function public.team_chat_pin(p_id uuid, p_on boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid := public.my_company_id();
begin
  if public.my_role() not in ('owner', 'manager') then raise exception 'Only owners and managers can pin messages'; end if;
  update team_messages set pinned = false, pinned_by = null where company_id = c and pinned and id <> p_id;
  update team_messages set pinned = p_on, pinned_by = case when p_on then auth.uid() end
  where id = p_id and company_id = c and deleted_at is null;
end $$;
grant execute on function public.team_chat_pin(uuid, boolean) to authenticated;

-- photos: private bucket, one folder per company
insert into storage.buckets (id, name, public) values ('team-chat', 'team-chat', false) on conflict (id) do nothing;
drop policy if exists "team chat photos read" on storage.objects;
create policy "team chat photos read" on storage.objects for select to authenticated
  using (bucket_id = 'team-chat' and (storage.foldername(name))[1] = public.my_company_id()::text);
drop policy if exists "team chat photos add" on storage.objects;
create policy "team chat photos add" on storage.objects for insert to authenticated
  with check (bucket_id = 'team-chat' and (storage.foldername(name))[1] = public.my_company_id()::text
              and (storage.foldername(name))[2] = auth.uid()::text);
drop policy if exists "team chat photos remove" on storage.objects;
create policy "team chat photos remove" on storage.objects for delete to authenticated
  using (bucket_id = 'team-chat' and (storage.foldername(name))[1] = public.my_company_id()::text
         and ((storage.foldername(name))[2] = auth.uid()::text or public.my_role() in ('owner', 'manager')));

-- live updates
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_messages') then
    alter publication supabase_realtime add table public.team_messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_chat_reads') then
    alter publication supabase_realtime add table public.team_chat_reads;
  end if;
exception when undefined_object then
  raise notice 'No supabase_realtime publication found: turn on Realtime for team_messages in the dashboard.';
end $$;

notify pgrst, 'reload schema';
