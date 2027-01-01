-- 버전 기록: 노트의 예전 내용을 남겨 두고 되돌릴 수 있게 합니다.
-- Supabase 대시보드 → SQL Editor에 전체를 붙여 넣고 한 번 실행합니다. 여러 번 실행해도 안전합니다.
--
-- - 노트를 저장하면(내용·제목이 바뀌면) 서버가 바뀌기 전 내용을 기록으로 남깁니다.
--   계속 고치는 중에는 10분에 한 번만 남기고, 바로 앞 기록과 같으면 남기지 않습니다.
-- - 앱은 충돌 창에서 한쪽을 고르기 전, 기록에서 복구하기 전에 지금 내용을 직접 남깁니다.
-- - 바뀐 게 없으면(바로 앞 기록과 제목·본문이 같으면) 남기지 않습니다.
-- - 노트마다 최근 30개만 보관하고, 노트를 완전히 지우면 기록도 함께 지워집니다.
-- - 기록은 본인 것만 읽고 남길 수 있고, 고치거나 지울 수는 없습니다.

create table if not exists note_versions (
  id          uuid        primary key default gen_random_uuid(),
  note_id     uuid        not null references notes(id) on delete cascade,
  user_id     uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  title       text        not null default '',
  content     text        not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists note_versions_note_idx on note_versions (note_id, created_at desc);
create index if not exists note_versions_user_idx on note_versions (user_id);

alter table note_versions enable row level security;
grant select, insert on note_versions to authenticated; -- 읽기·남기기만 (고치기·지우기 없음)
revoke update, delete on note_versions from anon, authenticated;

drop policy if exists note_versions_select_own on note_versions;
create policy note_versions_select_own on note_versions
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- 본인 노트에 대한 기록만 남길 수 있음
drop policy if exists note_versions_insert_own on note_versions;
create policy note_versions_insert_own on note_versions
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from notes n where n.id = note_id and n.user_id = (select auth.uid()))
  );

-- 바로 앞 기록과 제목·본문이 같으면 남기지 않음 (바뀐 게 없으면 기록하지 않음)
create or replace function note_versions_skip_same() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from (
      select title, content from public.note_versions
      where note_id = new.note_id order by created_at desc limit 1
    ) last_v
    where last_v.title = new.title and last_v.content = new.content
  ) then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists note_versions_skip_same on note_versions;
create trigger note_versions_skip_same
  before insert on note_versions
  for each row execute function note_versions_skip_same();

-- 노트마다 최근 30개만 남김
create or replace function note_versions_trim() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.note_versions
  where note_id = new.note_id
    and id not in (
      select id from public.note_versions
      where note_id = new.note_id
      order by created_at desc
      limit 30
    );
  return null;
end $$;

drop trigger if exists note_versions_trim on note_versions;
create trigger note_versions_trim
  after insert on note_versions
  for each row execute function note_versions_trim();

-- 노트가 바뀌면 바뀌기 전 내용을 기록 (10분에 한 번, 바로 앞 기록과 같으면 건너뜀)
create or replace function notes_keep_version() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  last_v public.note_versions%rowtype;
begin
  if old.title is not distinct from new.title and old.content is not distinct from new.content then
    return null;
  end if;
  if old.content = '' and old.title in ('', '제목 없음') then
    return null; -- 빈 새 노트는 남기지 않음
  end if;
  select * into last_v from public.note_versions
  where note_id = old.id order by created_at desc limit 1;
  if found and (last_v.created_at > now() - interval '10 minutes'
                or (last_v.title = old.title and last_v.content = old.content)) then
    return null;
  end if;
  insert into public.note_versions (note_id, user_id, title, content)
  values (old.id, old.user_id, old.title, old.content);
  return null;
end $$;

drop trigger if exists notes_keep_version on notes;
create trigger notes_keep_version
  after update of title, content on notes
  for each row
  when (old.user_id is not null)
  execute function notes_keep_version();

-- 위 함수들은 트리거로만 쓰므로 API(/rest/v1/rpc/...)로 직접 부르지 못하게 막음 (트리거는 그대로 동작)
revoke execute on function public.note_versions_skip_same() from public, anon, authenticated;
revoke execute on function public.note_versions_trim()      from public, anon, authenticated;
revoke execute on function public.notes_keep_version()      from public, anon, authenticated;
