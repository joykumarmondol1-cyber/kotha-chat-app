create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  phone text,
  ghost_id text not null unique check (ghost_id ~ '^[a-z0-9_]{3,24}$'),
  full_name text not null check (char_length(full_name) between 2 and 50),
  avatar_url text,
  mood text not null default 'Free now' check (mood in ('Free now', 'Studying', 'Tea break', 'Busy', 'DND')),
  hide_phone boolean not null default true,
  default_silent boolean not null default false,
  default_vanish boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

alter table public.conversation_members
  add column if not exists last_read_at timestamptz not null default now();

create index if not exists conversation_members_user_id_idx on public.conversation_members (user_id);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  content text check (content is null or char_length(content) <= 4000),
  image_url text,
  is_silent boolean not null default false,
  is_vanish boolean not null default false,
  expires_at timestamptz,
  viewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint messages_has_content check (nullif(btrim(content), '') is not null or image_url is not null)
);

create index if not exists messages_conversation_created_idx on public.messages (conversation_id, created_at desc);
create index if not exists messages_expiration_idx on public.messages (expires_at) where expires_at is not null;

create or replace function public.prepare_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.phone is null then
    select u.phone into new.phone from auth.users as u where u.id = new.id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists prepare_profile_before_write on public.profiles;
create trigger prepare_profile_before_write
before insert or update on public.profiles
for each row execute function public.prepare_profile();

create or replace function public.is_conversation_member(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversation_members as cm
    where cm.conversation_id = target_conversation_id and cm.user_id = auth.uid()
  );
$$;

revoke all on function public.is_conversation_member(uuid) from public;
grant execute on function public.is_conversation_member(uuid) to authenticated;

create or replace function public.set_message_expiry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_vanish then
    new.expires_at := now() + interval '24 hours';
  else
    new.expires_at := null;
  end if;
  new.viewed_at := null;
  return new;
end;
$$;

drop trigger if exists set_message_expiry_before_insert on public.messages;
create trigger set_message_expiry_before_insert
before insert on public.messages
for each row execute function public.set_message_expiry();

create or replace function public.delete_viewed_vanish_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_vanish and new.viewed_at is not null and old.viewed_at is null then
    delete from public.messages where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists delete_viewed_vanish_message_after_update on public.messages;
create trigger delete_viewed_vanish_message_after_update
after update of viewed_at on public.messages
for each row execute function public.delete_viewed_vanish_message();

revoke all on function public.delete_viewed_vanish_message() from public, anon, authenticated;

create or replace function public.mark_vanish_viewed(message_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  update public.messages as m
  set viewed_at = now()
  where m.id = any(message_ids)
    and m.is_vanish
    and m.viewed_at is null
    and m.sender_id <> auth.uid()
    and exists (
      select 1 from public.conversation_members as cm
      where cm.conversation_id = m.conversation_id and cm.user_id = auth.uid()
    );
end;
$$;

revoke all on function public.mark_vanish_viewed(uuid[]) from public;
grant execute on function public.mark_vanish_viewed(uuid[]) to authenticated;

create or replace function public.create_direct_conversation(other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  conversation_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if other_user_id is null or other_user_id = current_user_id then
    raise exception 'Choose another Kotha user';
  end if;
  if not exists (select 1 from public.profiles where id = other_user_id) then
    raise exception 'Kotha profile not found';
  end if;

  select cm1.conversation_id into conversation_id
  from public.conversation_members as cm1
  join public.conversation_members as cm2 on cm2.conversation_id = cm1.conversation_id
  where cm1.user_id = current_user_id and cm2.user_id = other_user_id
    and (select count(*) from public.conversation_members as cm3 where cm3.conversation_id = cm1.conversation_id) = 2
  limit 1;

  if conversation_id is null then
    insert into public.conversations default values returning id into conversation_id;
    insert into public.conversation_members (conversation_id, user_id)
    values (conversation_id, current_user_id), (conversation_id, other_user_id);
  end if;
  return conversation_id;
end;
$$;

revoke all on function public.create_direct_conversation(uuid) from public;
grant execute on function public.create_direct_conversation(uuid) to authenticated;

create or replace function public.mark_conversation_read(target_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  update public.conversation_members
  set last_read_at = now()
  where conversation_id = target_conversation_id and user_id = auth.uid();
end;
$$;

revoke all on function public.mark_conversation_read(uuid) from public;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

create or replace function public.delete_expired_vanish_messages()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare deleted_count bigint;
begin
  delete from public.messages where is_vanish and expires_at <= now();
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.delete_expired_vanish_messages() from public, anon, authenticated;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

drop policy if exists "Authenticated users can view Kotha profiles" on public.profiles;
create policy "Authenticated users can view Kotha profiles"
on public.profiles for select to authenticated using (true);

drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile"
on public.profiles for insert to authenticated with check (id = auth.uid());

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "Members can view their conversations" on public.conversations;
create policy "Members can view their conversations"
on public.conversations for select to authenticated
using (public.is_conversation_member(id));

drop policy if exists "Members can view conversation participants" on public.conversation_members;
create policy "Members can view conversation participants"
on public.conversation_members for select to authenticated
using (public.is_conversation_member(conversation_id));

drop policy if exists "Members can read conversation messages" on public.messages;
create policy "Members can read conversation messages"
on public.messages for select to authenticated
using (public.is_conversation_member(conversation_id));

drop policy if exists "Conversation members can send messages as themselves" on public.messages;
create policy "Conversation members can send messages as themselves"
on public.messages for insert to authenticated
with check (
  sender_id = auth.uid()
  and public.is_conversation_member(conversation_id)
);

revoke all on public.profiles, public.conversations, public.conversation_members, public.messages from anon, authenticated;
grant select (id, ghost_id, full_name, avatar_url, mood, hide_phone, default_silent, default_vanish, updated_at)
  on public.profiles to authenticated;
grant insert (id, phone, ghost_id, full_name, avatar_url, mood, hide_phone, default_silent, default_vanish)
  on public.profiles to authenticated;
grant update (ghost_id, full_name, avatar_url, mood, hide_phone, default_silent, default_vanish, updated_at)
  on public.profiles to authenticated;
grant select on public.conversations, public.conversation_members, public.messages to authenticated;
grant insert (conversation_id, sender_id, content, image_url, is_silent, is_vanish)
  on public.messages to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('chat-images', 'chat-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Anyone can view profile avatars" on storage.objects;
create policy "Anyone can view profile avatars"
on storage.objects for select to public using (bucket_id = 'avatars');

drop policy if exists "Users upload their own avatar" on storage.objects;
create policy "Users upload their own avatar"
on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users update their own avatar" on storage.objects;
create policy "Users update their own avatar"
on storage.objects for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Conversation members can view shared images" on storage.objects;
create policy "Conversation members can view shared images"
on storage.objects for select to authenticated
using (
  bucket_id = 'chat-images'
  and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
);

drop policy if exists "Members can upload their conversation images" on storage.objects;
create policy "Members can upload their conversation images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'chat-images'
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
);

alter table public.messages replica identity full;
alter table public.profiles replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null;
end
$$;

do $$
begin
  alter publication supabase_realtime add table public.profiles;
exception when duplicate_object then null;
end
$$;
