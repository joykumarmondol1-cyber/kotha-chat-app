create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text check (content is null or char_length(content) <= 4000),
  image_url text,
  shares_count integer not null default 0 check (shares_count >= 0),
  shared_from_post_id uuid references public.posts (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint posts_have_content_or_image check (nullif(btrim(content), '') is not null or image_url is not null)
);

create index if not exists posts_created_at_idx on public.posts (created_at desc);
create index if not exists posts_shared_from_post_id_idx on public.posts (shared_from_post_id);

create table if not exists public.post_stars (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint post_stars_post_user_unique unique (post_id, user_id)
);

create index if not exists post_stars_post_id_idx on public.post_stars (post_id);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists post_comments_post_created_idx on public.post_comments (post_id, created_at);

alter table public.posts enable row level security;
alter table public.post_stars enable row level security;
alter table public.post_comments enable row level security;

drop policy if exists "Authenticated users can read feed posts" on public.posts;
create policy "Authenticated users can read feed posts"
on public.posts for select to authenticated using (true);

drop policy if exists "Users can create their own feed posts" on public.posts;
create policy "Users can create their own feed posts"
on public.posts for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Users can delete their own feed posts" on public.posts;
create policy "Users can delete their own feed posts"
on public.posts for delete to authenticated using (user_id = auth.uid());

drop policy if exists "Authenticated users can read post stars" on public.post_stars;
create policy "Authenticated users can read post stars"
on public.post_stars for select to authenticated using (true);

drop policy if exists "Users can star posts as themselves" on public.post_stars;
create policy "Users can star posts as themselves"
on public.post_stars for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Users can remove their own post stars" on public.post_stars;
create policy "Users can remove their own post stars"
on public.post_stars for delete to authenticated using (user_id = auth.uid());

drop policy if exists "Authenticated users can read post comments" on public.post_comments;
create policy "Authenticated users can read post comments"
on public.post_comments for select to authenticated using (true);

drop policy if exists "Users can comment as themselves" on public.post_comments;
create policy "Users can comment as themselves"
on public.post_comments for insert to authenticated with check (user_id = auth.uid());

revoke all on public.posts, public.post_stars, public.post_comments from anon, authenticated;
grant select on public.posts, public.post_stars, public.post_comments to authenticated;
grant insert (user_id, content, image_url, shared_from_post_id) on public.posts to authenticated;
grant delete on public.posts to authenticated;
grant insert (post_id, user_id) on public.post_stars to authenticated;
grant delete on public.post_stars to authenticated;
grant insert (post_id, user_id, content) on public.post_comments to authenticated;

create or replace function public.quick_share_post(target_post_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  shared_post_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  update public.posts
  set shares_count = shares_count + 1
  where id = target_post_id;

  if not found then
    raise exception 'Post not found';
  end if;

  insert into public.posts (user_id, content, image_url, shared_from_post_id)
  select current_user_id, original.content, original.image_url, original.id
  from public.posts as original
  where original.id = target_post_id
  returning id into shared_post_id;

  return shared_post_id;
end;
$$;

revoke all on function public.quick_share_post(uuid) from public, anon, authenticated;
grant execute on function public.quick_share_post(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-images',
  'post-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Authenticated users can view feed images" on storage.objects;
create policy "Authenticated users can view feed images"
on storage.objects for select to authenticated using (bucket_id = 'post-images');

drop policy if exists "Users can upload their own feed images" on storage.objects;
create policy "Users can upload their own feed images"
on storage.objects for insert to authenticated
with check (bucket_id = 'post-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can delete their own feed images" on storage.objects;
create policy "Users can delete their own feed images"
on storage.objects for delete to authenticated
using (bucket_id = 'post-images' and (storage.foldername(name))[1] = auth.uid()::text);

alter table public.posts replica identity full;
alter table public.post_stars replica identity full;
alter table public.post_comments replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.posts;
exception when duplicate_object then null;
end
$$;

do $$
begin
  alter publication supabase_realtime add table public.post_stars;
exception when duplicate_object then null;
end
$$;

do $$
begin
  alter publication supabase_realtime add table public.post_comments;
exception when duplicate_object then null;
end
$$;
