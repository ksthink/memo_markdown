// 글꼴 종류와 색상을 계정(Supabase Auth 사용자 정보)에 저장해 기기끼리 맞춤
// 화면에는 늘 localStorage 값을 쓰고, 계정 값은 세션을 확인할 때(앱을 열 때·돌아올 때) 받아서 덮어씀
import { authFetch, getAccessToken, currentUserId } from './auth.js';

// localStorage 키 → 계정에 저장하는 이름과 기본값
export const PREFS = {
  md_font: { name: 'pref_font', fallback: 'monas' },
  md_scheme_light: { name: 'pref_scheme_light', fallback: 'default' },
  md_scheme_dark: { name: 'pref_scheme_dark', fallback: 'default' },
};
const OWNER_KEY = 'md_prefs_owner'; // 이 브라우저의 설정이 어느 계정 것인지
const unsentKey = uid => `md_prefs_unsent:${uid}`; // 아직 계정에 저장하지 못한 변경

function readUnsent(uid) {
  try { return JSON.parse(localStorage.getItem(unsentKey(uid))) || {}; } catch { return {}; }
}
function writeUnsent(uid, unsent) {
  if (Object.keys(unsent).length) localStorage.setItem(unsentKey(uid), JSON.stringify(unsent));
  else localStorage.removeItem(unsentKey(uid));
}

let touchedAt = 0; // 마지막으로 바꾸거나 저장을 마친 시각
let timer = null;
let sending = null;

// 사용자가 고른 값: 바로 기억하고, 이어서 고르는 동안 요청이 몰리지 않게 잠시 뒤 저장
export function savePref(key, value) {
  localStorage.setItem(key, value);
  const uid = currentUserId();
  if (!uid) return;
  writeUnsent(uid, { ...readUnsent(uid), [key]: value });
  touchedAt = Date.now();
  clearTimeout(timer);
  timer = setTimeout(sendPrefs, 500);
}

// 저장하지 못한 변경을 계정에 보냄. 실패하면 남겨 두고 다음 기회(연결될 때·돌아올 때)에 다시 보냄
export function sendPrefs() {
  sending ??= (async () => {
    try {
      for (;;) {
        const uid = currentUserId();
        const sent = uid ? readUnsent(uid) : {};
        const keys = Object.keys(sent).filter(k => PREFS[k]);
        if (!keys.length) return;
        const token = await getAccessToken();
        if (currentUserId() !== uid) return; // 그사이 다른 계정으로 바뀜
        await authFetch('user', { data: Object.fromEntries(keys.map(k => [PREFS[k].name, sent[k]])) }, token, 'PUT');
        touchedAt = Date.now();
        // 보내는 동안 다시 바꾼 값은 남겨 두고 한 번 더 보냄
        writeUnsent(uid, Object.fromEntries(Object.entries(readUnsent(uid)).filter(([k, v]) => PREFS[k] && sent[k] !== v)));
      }
    } catch (e) {
      console.warn('설정 저장 실패, 나중에 다시 시도', e);
    } finally {
      sending = null;
    }
  })();
  return sending;
}

// 계정 정보를 받았을 때: 이 브라우저의 값을 계정에 맞춤. 바뀐 것이 있으면 true
// requestedAt: 계정 정보를 요청한 시각 — 그 뒤에 이 기기에서 바꿨다면 받은 값은 옛것이므로 쓰지 않음
export function receivePrefs(user, requestedAt) {
  if (!user?.id || user.id !== currentUserId()) return false;
  if (requestedAt <= touchedAt) return false;
  const owner = localStorage.getItem(OWNER_KEY);
  const unsent = readUnsent(user.id);
  let changed = false;
  for (const [key, { name, fallback }] of Object.entries(PREFS)) {
    const local = localStorage.getItem(key) || fallback;
    const remote = user.user_metadata?.[name];
    let next = fallback;
    if (key in unsent) next = unsent[key];
    else if (typeof remote === 'string') next = remote;
    else if (!owner || owner === user.id) {
      // 계정에 아직 없음: 이 기기에서 쓰던 값을 올림 (다른 계정이 쓰던 값이면 기본값으로)
      next = local;
      if (local !== fallback) unsent[key] = local;
    }
    if (next !== local) { localStorage.setItem(key, next); changed = true; }
  }
  localStorage.setItem(OWNER_KEY, user.id);
  writeUnsent(user.id, unsent);
  if (Object.keys(unsent).length) sendPrefs();
  return changed;
}
