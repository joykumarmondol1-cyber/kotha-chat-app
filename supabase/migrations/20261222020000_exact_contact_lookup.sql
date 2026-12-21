create or replace function public.find_kotha_profile(search_term text, search_kind text)
returns table (
  id uuid,
  ghost_id text,
  full_name text,
  avatar_url text,
  mood text,
  hide_phone boolean,
  default_silent boolean,
  default_vanish boolean,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.ghost_id,
    p.full_name,
    p.avatar_url,
    p.mood,
    p.hide_phone,
    p.default_silent,
    p.default_vanish,
    p.updated_at
  from public.profiles as p
  where auth.uid() is not null
    and p.id <> auth.uid()
    and case search_kind
      when 'username' then lower(p.ghost_id) = lower(ltrim(btrim(coalesce(search_term, '')), '@'))
      when 'phone' then
        length(regexp_replace(coalesce(search_term, ''), '[^0-9]', '', 'g')) between 7 and 15
        and regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g')
          = regexp_replace(coalesce(search_term, ''), '[^0-9]', '', 'g')
      else false
    end
  limit 1;
$$;

revoke all on function public.find_kotha_profile(text, text) from public, anon;
grant execute on function public.find_kotha_profile(text, text) to authenticated;
