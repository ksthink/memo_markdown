-- 노트 이미지 저장소(note-images 버킷) 만들기
-- Supabase 대시보드 → SQL Editor에 전체를 붙여 넣고 한 번 실행합니다. 여러 번 실행해도 안전합니다.
--
-- 공개 버킷: 이미지 주소(추측 불가능한 무작위 이름)를 아는 사람은 볼 수 있습니다.
-- 목록 조회 정책은 두지 않으므로 남의 이미지 목록은 볼 수 없습니다.
-- 올리기·지우기는 로그인한 사용자가 자기 폴더(<사용자 id>/...)에만 할 수 있습니다.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'note-images', 'note-images', true,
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

drop policy if exists note_images_delete_own on storage.objects;
create policy note_images_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
