alter table public.messages
  add column if not exists video_url text;

alter table public.messages
  drop constraint if exists messages_has_content;

alter table public.messages
  add constraint messages_has_content
  check (
    nullif(btrim(content), '') is not null
    or image_url is not null
    or video_url is not null
    or audio_url is not null
  );

grant insert (video_url) on public.messages to authenticated;

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v'
]
where id = 'chat-images';
