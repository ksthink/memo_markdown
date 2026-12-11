-- 휴지통 기능: notes 테이블에 삭제 시각 칸을 추가합니다. Supabase SQL Editor에서 한 번 실행하세요.
-- deleted_at이 비어 있으면 일반 노트, 값이 있으면 휴지통에 있는 노트입니다. (30일이 지나면 앱이 영구 삭제)
alter table notes add column if not exists deleted_at timestamptz;
