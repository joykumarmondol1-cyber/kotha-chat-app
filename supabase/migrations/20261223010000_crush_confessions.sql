create table if not exists public.confessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  category text not null check (category in ('crush', 'confession')),
  content text not null check (char_length(btrim(content)) between 1 and 2000),
  is_anonymous boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists confessions_created_at_idx on public.confessions (created_at desc);

create table if not exists public.confession_stars (
  id uuid primary key default gen_random_uuid(),
  confession_id uuid not null references public.confessions (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint confession_stars_confession_user_unique unique (confession_id, user_id)
);

create index if not exists confession_stars_confession_id_idx on public.confession_stars (confession_id);

create table if not exists public.confession_comments (
  id uuid primary key default gen_random_uuid(),
  confession_id uuid not null references public.confessions (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists confession_comments_confession_created_idx
  on public.confession_comments (confession_id, created_at);

create table if not exists public.secret_crushes (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  target_username text not null check (target_username ~ '^[a-z0-9_]{3,24}$'),
  created_at timestamptz not null default now(),
  constraint secret_crushes_sender_target_unique unique (sender_id, target_username)
);

alter table public.confessions enable row level security;
alter table public.confession_stars enable row level security;
alter table public.confession_comments enable row level security;
alter table public.secret_crushes enable row level security;

drop policy if exists "Authenticated users can read confessions" on public.confessions;
drop policy if exists "Authenticated users can read non-anonymous confession records" on public.confessions;
-- Anonymous rows are only returned through confession_feed and its filtered broadcasts.
create policy "Authenticated users can read non-anonymous confession records"
on public.confessions for select to authenticated using (not is_anonymous);

drop policy if exists "Users can create confessions as themselves" on public.confessions;
create policy "Users can create confessions as themselves"
on public.confessions for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Authenticated users can read confession stars" on public.confession_stars;
create policy "Authenticated users can read confession stars"
on public.confession_stars for select to authenticated using (true);

drop policy if exists "Users can star confessions as themselves" on public.confession_stars;
create policy "Users can star confessions as themselves"
on public.confession_stars for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Users can remove their own confession stars" on public.confession_stars;
create policy "Users can remove their own confession stars"
on public.confession_stars for delete to authenticated using (user_id = auth.uid());

drop policy if exists "Authenticated users can read confession comments" on public.confession_comments;
create policy "Authenticated users can read confession comments"
on public.confession_comments for select to authenticated using (true);

drop policy if exists "Users can add confession comments as themselves" on public.confession_comments;
create policy "Users can add confession comments as themselves"
on public.confession_comments for insert to authenticated with check (user_id = auth.uid());

revoke all on public.confessions, public.confession_stars, public.confession_comments, public.secret_crushes
  from anon, authenticated;
grant insert (category, content, is_anonymous) on public.confessions to authenticated;
grant select (id, confession_id, created_at) on public.confession_stars to authenticated;
grant insert (confession_id) on public.confession_stars to authenticated;
grant delete on public.confession_stars to authenticated;
grant select on public.confession_comments to authenticated;
grant insert (confession_id, content) on public.confession_comments to authenticated;

create or replace view public.confession_feed
with (security_barrier = true)
as
select
  confession.id,
  confession.category,
  confession.content,
  confession.is_anonymous,
  confession.created_at,
  case when confession.is_anonymous then null else profile.ghost_id end as author_handle,
  count(star.id)::integer as star_count,
  coalesce(bool_or(star.user_id = auth.uid()), false) as is_starred
from public.confessions as confession
left join public.profiles as profile on profile.id = confession.user_id
left join public.confession_stars as star on star.confession_id = confession.id
group by confession.id, profile.ghost_id;

revoke all on public.confession_feed from public, anon, authenticated;
grant select on public.confession_feed to authenticated;

create or replace function public.toggle_confession_star(target_confession_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  removed_star_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if not exists (select 1 from public.confessions where id = target_confession_id) then
    raise exception 'Confession not found';
  end if;

  delete from public.confession_stars
  where confession_id = target_confession_id and user_id = current_user_id
  returning id into removed_star_id;

  if removed_star_id is not null then
    return false;
  end if;

  insert into public.confession_stars (confession_id, user_id)
  values (target_confession_id, current_user_id)
  on conflict (confession_id, user_id) do nothing;

  return true;
end;
$$;

revoke all on function public.toggle_confession_star(uuid) from public, anon, authenticated;
grant execute on function public.toggle_confession_star(uuid) to authenticated;

create or replace function public.submit_secret_crush(target_username text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  current_username text;
  normalized_target text := lower(regexp_replace(btrim(target_username), '^@', '', 'i'));
  target_user_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if normalized_target is null or normalized_target !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Enter a valid @username';
  end if;

  select lower(profile.ghost_id)
  into current_username
  from public.profiles as profile
  where profile.id = current_user_id;

  if current_username is null then
    raise exception 'Your profile could not be found';
  end if;
  if normalized_target = current_username then
    raise exception 'You cannot submit yourself as a secret crush';
  end if;

  insert into public.secret_crushes (sender_id, target_username)
  values (current_user_id, normalized_target)
  on conflict (sender_id, target_username) do nothing;

  select profile.id
  into target_user_id
  from public.profiles as profile
  where lower(profile.ghost_id) = normalized_target;

  if target_user_id is null then
    return false;
  end if;

  return exists (
    select 1
    from public.secret_crushes as mutual
    where mutual.sender_id = target_user_id
      and mutual.target_username = current_username
  );
end;
$$;

revoke all on function public.submit_secret_crush(text) from public, anon, authenticated;
grant execute on function public.submit_secret_crush(text) to authenticated;

create or replace function public.broadcast_confession_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  confession_handle text;
begin
  if not new.is_anonymous then
    select lower(profile.ghost_id)
    into confession_handle
    from public.profiles as profile
    where profile.id = new.user_id;
  end if;

  perform realtime.send(
    payload => jsonb_build_object(
      'id', new.id,
      'category', new.category,
      'content', new.content,
      'is_anonymous', new.is_anonymous,
      'created_at', new.created_at,
      'author_handle', confession_handle
    ),
    event => 'confession_changed',
    topic => 'crush-confessions',
    private => true
  );
  return new;
end;
$$;

revoke all on function public.broadcast_confession_change() from public, anon, authenticated;

drop trigger if exists broadcast_confession_change_after_insert on public.confessions;
create trigger broadcast_confession_change_after_insert
after insert on public.confessions
for each row execute function public.broadcast_confession_change();

drop policy if exists "Authenticated users can receive confession broadcasts" on realtime.messages;
create policy "Authenticated users can receive confession broadcasts"
on realtime.messages for select to authenticated
using (extension = 'broadcast' and topic = 'crush-confessions');

alter table public.confessions replica identity full;
alter table public.confession_stars replica identity full;
alter table public.confession_comments replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.confessions;
exception when duplicate_object then null;
end
$$;

do $$
begin
  alter publication supabase_realtime add table public.confession_stars;
exception when duplicate_object then null;
end
$$;

do $$
begin
  alter publication supabase_realtime add table public.confession_comments;
exception when duplicate_object then null;
end
$$;
