-- 노트 이미지 저장소(note-images 버킷) 만들기
-- Supabase 대시보드 → SQL Editor에 전체를 붙여 넣고 한 번 실행합니다. 여러 번 실행해도 안전합니다.
--
-- 비공개 버킷: 로그인한 사용자가 자기 폴더(<사용자 id>/...)의 파일만 올리고·읽고·지울 수 있습니다.
-- 앱은 노트를 열 때마다 1시간짜리 서명 주소를 받아 이미지를 보여 줍니다.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'note-images', 'note-images', false,
  10485760,  -- 10MB (storage.js의 MAX_IMAGE_BYTES와 같게 유지)
  array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists note_images_insert_own on storage.objects;
create policy note_images_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 서명 주소를 만들려면 읽기 권한이 필요
drop policy if exists note_images_select_own on storage.objects;
create policy note_images_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists note_images_delete_own on storage.objects;
create policy note_images_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
