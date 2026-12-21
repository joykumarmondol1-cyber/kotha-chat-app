create or replace function public.get_peer_phone_for_call(target_conversation_id uuid, target_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.phone
  from public.profiles as p
  where p.id = target_user_id
    and p.hide_phone = false
    and target_user_id <> auth.uid()
    and exists (
      select 1
      from public.conversation_members as caller
      join public.conversation_members as peer
        on peer.conversation_id = caller.conversation_id
      where caller.conversation_id = target_conversation_id
        and caller.user_id = auth.uid()
        and peer.user_id = target_user_id
    )
  limit 1;
$$;

revoke all on function public.get_peer_phone_for_call(uuid, uuid) from public, anon;
grant execute on function public.get_peer_phone_for_call(uuid, uuid) to authenticated;
