// 노트 테이블 접근 (Supabase REST)
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { getAccessToken, refreshSession } from './auth.js';

const TABLE = 'notes';

// 로그인한 사용자의 토큰으로 호출 → DB의 RLS 정책이 본인 노트만 허용
async function dbFetch(path, opts = {}, retry = true) {
  const token = await getAccessToken();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation',
    },
    ...opts,
  });
  if (res.status === 401 && retry) {
    await refreshSession();
    return dbFetch(path, opts, false);
  }
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  if (res.status === 204) return null;
  return res.json();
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
