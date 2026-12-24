create table if not exists public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint follows_follower_following_pk primary key (follower_id, following_id),
  constraint follows_no_self_follow check (follower_id <> following_id)
);

create index if not exists follows_following_id_idx on public.follows (following_id, follower_id);

alter table public.follows enable row level security;
alter table public.follows replica identity full;

drop policy if exists "Authenticated users can view follows" on public.follows;
create policy "Authenticated users can view follows"
on public.follows for select to authenticated using (true);

drop policy if exists "Users can follow as themselves" on public.follows;
create policy "Users can follow as themselves"
on public.follows for insert to authenticated
with check (follower_id = auth.uid() and follower_id <> following_id);

drop policy if exists "Users can unfollow as themselves" on public.follows;
create policy "Users can unfollow as themselves"
on public.follows for delete to authenticated using (follower_id = auth.uid());

revoke all on public.follows from anon, authenticated;
grant select on public.follows to authenticated;
grant insert (follower_id, following_id) on public.follows to authenticated;
grant delete on public.follows to authenticated;

create or replace function public.latest_followed_feed_posts()
returns setof public.posts
language sql
stable
security invoker
set search_path = ''
as $$
  select latest.*
  from (
    select distinct on (p.user_id) p.*
    from public.posts as p
    where p.user_id = auth.uid()
      or exists (
        select 1
        from public.follows as f
        where f.follower_id = auth.uid()
          and f.following_id = p.user_id
      )
    order by p.user_id, p.created_at desc, p.id desc
  ) as latest
  order by latest.created_at desc, latest.id desc
$$;

revoke all on function public.latest_followed_feed_posts() from public, anon;
grant execute on function public.latest_followed_feed_posts() to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.follows;
exception when duplicate_object then null;
end
$$;
