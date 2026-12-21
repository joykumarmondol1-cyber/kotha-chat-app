alter table public.messages
  add column if not exists audio_url text;

alter table public.messages
  drop constraint if exists messages_has_content;

alter table public.messages
  add constraint messages_has_content
  check (
    nullif(btrim(content), '') is not null
    or image_url is not null
    or audio_url is not null
  );

grant insert (audio_url) on public.messages to authenticated;

update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array[
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'audio/webm',
      'audio/ogg',
      'audio/mp4'
    ]
where id = 'chat-images';
