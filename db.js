// 노트 테이블 접근 (Supabase REST)
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { getAccessToken, refreshSession } from './auth.js';

const TABLE = 'notes';

// 로그인한 사용자의 토큰으로 호출 → DB의 RLS 정책이 본인 노트만 허용
async function dbFetch(path, opts = {}, retry = true) {
  const token = await getAccessToken();
  const { headers, ...rest } = opts;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...rest,
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation',
      ...headers,
    },
  });
  if (res.status === 401 && retry) {
    await refreshSession();
    return dbFetch(path, opts, false);
  }
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// 휴지통에 있는 노트(deleted_at이 있는 행)도 함께 불러옴 — 앱에서 목록과 휴지통으로 나눔
export async function loadNotes()         { return (await dbFetch(`${TABLE}?select=*&order=updated_at.desc`)) || []; }
export async function fetchNote(id)       { const [r] = (await dbFetch(`${TABLE}?id=eq.${id}&select=*`)) || []; return r || null; }
export async function createNoteDB(data)  { const [r] = (await dbFetch(TABLE, { method:'POST', body: JSON.stringify(data) })) || []; return r; }

// 저장 충돌: 다른 기기에서 먼저 바뀌었거나(server = 서버의 최신 행) 지워진 노트(server = null)
export class NoteConflictError extends Error {
  constructor(server) {
    super(server ? '다른 기기에서 먼저 수정된 노트예요.' : '노트를 찾을 수 없어요. 다른 기기에서 삭제됐을 수 있어요.');
    this.name = 'NoteConflictError';
    this.server = server;
  }
}

// expectedUpdatedAt: 마지막으로 알고 있던 수정 시각. 서버 값이 그사이 바뀌었으면 덮어쓰지 않고 NoteConflictError
// 수정된 행이 없으면(다른 기기에서 삭제된 노트 등) 저장 실패로 처리
// keepalive: 페이지를 떠나는 중에도 요청이 끝까지 전송되게 함 (본문 64KB 이하일 때만 가능)
export async function patchNote(id, data, { keepalive = false, expectedUpdatedAt } = {}) {
  let path = `${TABLE}?id=eq.${id}`;
  if (expectedUpdatedAt) path += `&updated_at=eq.${encodeURIComponent(expectedUpdatedAt)}`;
  const [r] = (await dbFetch(path, { method:'PATCH', body: JSON.stringify(data), keepalive })) || [];
  if (!r) {
    if (!expectedUpdatedAt) throw new Error('노트를 찾을 수 없어요. 다른 기기에서 삭제됐을 수 있어요.');
    throw new NoteConflictError(await fetchNote(id));
  }
  return r;
}
export async function removeNoteDB(id)    { await dbFetch(`${TABLE}?id=eq.${id}`, { method:'DELETE' }); }

// ─── 버전 기록 (note-versions.sql) ───
// 저장할 때 서버가 바뀌기 전 내용을 10분에 한 번씩 남기고, 앱은 충돌·복구 직전에 직접 남김
const VERSIONS = 'note_versions';
export async function loadVersions(noteId) {
  return (await dbFetch(`${VERSIONS}?note_id=eq.${noteId}&select=id,title,content,created_at&order=created_at.desc`)) || [];
}
export async function addVersion(noteId, { title, content }) {
  await dbFetch(VERSIONS, {
    method: 'POST',
    headers: { 'Prefer': 'return=minimal' },
    body: JSON.stringify({ note_id: noteId, title: title || '', content: content || '' }),
  });
}
// 이미지 정리용: 기록 중 이미지가 들어 있는 본문만
export async function loadVersionImageContents() {
  const rows = (await dbFetch(`${VERSIONS}?select=content&content=like.*note-image:*`)) || [];
  return rows.map(r => r.content || '');
}
// 버전 기록 테이블이 아직 없을 때 (SQL을 실행하기 전)
export function versionsMissing(e) {
  return /PGRST205|42P01/.test(String(e?.message || ''));
}
