// Supabase Auth: 세션 보관, 로그인·가입 API 호출, 토큰 갱신
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// 세션: { access_token, refresh_token, expires_at(초) }
export const SESSION_KEY = 'md_session';
localStorage.removeItem('md_user'); // 예전 방식(이메일만 저장하던) 세션 제거

export function getSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { return null; }
}
export function setSession(data) {
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
  }));
}
export function clearSession() { localStorage.removeItem(SESSION_KEY); }

// 이메일 인증 링크를 누르고 돌아온 경우: 주소의 #access_token=... 을 읽어 두기만 함
// 누구나 자기 토큰을 붙인 링크를 만들 수 있으므로 바로 로그인하지 않고, 앱이 계정을 보여 주고 확인받은 뒤 acceptRedirectLogin으로 저장
// 링크가 만료됐거나 이미 쓴 경우에는 #error=...&error_code=otp_expired 로 돌아옴 → 안내 문구로 바꿔 둠
export let authRedirectError = null; // { code, message } | null
export let authRedirectType = null;  // 'signup' | 'recovery' 등 — recovery면 새 비밀번호를 정하게 함
let redirectSession = null;          // 링크로 받은, 아직 확인받지 않은 세션

const REDIRECT_ERRORS = {
  otp_expired: '인증 링크가 만료됐거나 이미 사용됐어요. 인증 메일을 다시 받아 주세요.',
  access_denied: '인증하지 못했어요. 인증 메일을 다시 받아 주세요.',
};

export function readAuthRedirect(hash, search) {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const q = new URLSearchParams(search.replace(/^\?/, ''));
  const get = k => p.get(k) ?? q.get(k);
  if (p.get('access_token') && p.get('refresh_token')) {
    return { type: p.get('type'), session: {
      access_token: p.get('access_token'),
      refresh_token: p.get('refresh_token'),
      expires_at: Number(p.get('expires_at')) || 0,
      expires_in: Number(p.get('expires_in')) || 0,
    } };
  }
  if (get('error') || get('error_code')) {
    const code = get('error_code') || get('error');
    // 주소는 누구나 꾸밀 수 있으므로 주소에 적힌 문구(error_description 등)는 화면에 보여 주지 않음
    return { error: { code, message: REDIRECT_ERRORS[code] || REDIRECT_ERRORS[get('error')] || '인증하지 못했어요. 잠시 후 다시 시도해 주세요.' } };
  }
  return null;
}

(function consumeAuthRedirect() {
  const r = readAuthRedirect(location.hash, location.search);
  if (!r) return;
  if (r.session) { redirectSession = r.session; authRedirectType = r.type || null; }
  if (r.error) authRedirectError = r.error;
  // 주소창에서 토큰·오류 정보를 지움 (다른 쿼리는 유지)
  const q = new URLSearchParams(location.search);
  ['error', 'error_code', 'error_description'].forEach(k => q.delete(k));
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
})();

export function hasRedirectLogin() { return !!redirectSession; }
export function dropRedirectLogin() { redirectSession = null; }

// 링크가 어느 계정 것인지 서버에 물어봄 (토큰 안의 이메일은 꾸밀 수 있어 믿지 않음)
export async function redirectLoginEmail() {
  const user = await authFetch('user', null, redirectSession.access_token, 'GET');
  return user.email || '';
}

// 사용자가 확인한 뒤 로그인. 이미 로그인된 상태(그사이 다른 탭에서 로그인한 경우 포함)면 덮어쓰지 않고 false
export function acceptRedirectLogin() {
  const s = redirectSession;
  redirectSession = null;
  if (!s || isAuthed()) return false;
  setSession(s);
  return true;
}

// 인증 메일의 링크가 돌아올 주소: 지금 열려 있는 앱 주소
// (Supabase의 Authentication → URL Configuration → Redirect URLs에 없으면 Site URL로 돌아감)
export function appUrl() { return location.origin + location.pathname; }

// 가입. 이메일 인증이 켜져 있으면 토큰 없이 사용자 정보만 옴.
// 이미 인증까지 마친 이메일로 다시 가입하면 Supabase는 오류 대신 identities가 빈 가짜 응답을 줌 → existing으로 알려줌
export async function signUp(email, password, nickname) {
  const data = await authFetch(`signup?redirect_to=${encodeURIComponent(appUrl())}`, { email, password, data: { nickname } });
  const user = data.user || data;
  return {
    session: data.access_token ? data : null,
    existing: Array.isArray(user.identities) && user.identities.length === 0,
  };
}

// 비밀번호 재설정 메일 보내기. 가입하지 않은 이메일이어도 Supabase는 성공으로 응답함(가입 여부를 드러내지 않음)
export async function requestPasswordReset(email) {
  await authFetch(`recover?redirect_to=${encodeURIComponent(appUrl())}`, { email });
}

// 재설정 메일의 링크로 로그인한 상태에서 새 비밀번호 저장
export async function setNewPassword(password) {
  await authFetch('user', { password }, await getAccessToken(), 'PUT');
}

// 가입 인증 메일 다시 보내기
export async function resendSignup(email) {
  await authFetch(`resend?redirect_to=${encodeURIComponent(appUrl())}`, { type: 'signup', email });
}

export function isAuthed() { return !!getSession()?.refresh_token; }

// 새로 정하는 비밀번호의 최소 길이 (Supabase의 Minimum password length와 같게 유지). 로그인할 때는 검사하지 않음
export const MIN_PASSWORD = 8;

// Supabase Auth(GoTrue) 호출
const AUTH_ERRORS = {
  invalid_credentials: '이메일 또는 비밀번호가 틀렸어요.',
  email_not_confirmed: '이메일 인증을 먼저 완료해 주세요.',
  user_already_exists: '이미 사용 중인 이메일이에요.',
  email_exists: '이미 사용 중인 이메일이에요.',
  weak_password: `비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`,
  email_address_invalid: '사용할 수 없는 이메일 주소예요.',
  over_email_send_rate_limit: '메일 발송 한도를 넘었어요. 잠시 후 다시 시도해 주세요.',
  over_request_rate_limit: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.',
  signup_disabled: '지금은 회원가입을 받지 않아요.',
  same_password: '새 비밀번호가 현재 비밀번호와 같아요.',
  current_password_mismatch: '현재 비밀번호가 틀렸어요.',
};

export async function authFetch(path, body, token, method = 'POST') {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method,
    headers: {
      'apikey': SUPABASE_KEY,
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body || {}) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(AUTH_ERRORS[data.error_code] || data.msg || data.error_description || `인증 오류 (${res.status})`);
    err.status = res.status;
    err.code = data.error_code;
    throw err;
  }
  return data;
}

// 액세스 토큰 갱신 (동시에 여러 번 호출돼도 요청은 한 번만)
let refreshPromise = null;
export function refreshSession() {
  refreshPromise ??= (async () => {
    try {
      const refreshToken = getSession()?.refresh_token;
      const data = await authFetch('token?grant_type=refresh_token', { refresh_token: refreshToken });
      // 갱신을 기다리는 동안 로그아웃(또는 다른 계정 로그인)했다면 세션을 되살리지 않음
      if (getSession()?.refresh_token !== refreshToken) throw new Error('로그인이 필요해요.');
      setSession(data);
      return data.access_token;
    } catch (e) {
      // 갱신 토큰이 만료·폐기된 경우에만 로그아웃 (네트워크 오류·요청 제한은 유지)
      if (e.status >= 400 && e.status < 500 && e.status !== 429) {
        endSession({ kicked: ['session_not_found', 'refresh_token_not_found'].includes(e.code) });
      }
      throw e;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

// 세션이 서버에서 끊겼을 때(다른 기기에서 로그아웃 등) 정리 — 앱이 미저장 내용을 먼저 보관할 수 있게 훅 제공
let sessionEndHandler = null;
export function onSessionEnd(fn) { sessionEndHandler = fn; }
export const KICKED_KEY = 'md_signed_out_elsewhere';
function endSession({ kicked = false } = {}) {
  try { sessionEndHandler?.(); } catch {}
  clearSession();
  if (kicked) try { sessionStorage.setItem(KICKED_KEY, '1'); } catch {}
  location.reload();
}

// 이 기기만 남기고 같은 계정의 다른 세션 모두 폐기
export async function logoutOthers() {
  await authFetch('logout?scope=others', {}, await getAccessToken());
}

// 서버에 이 세션이 아직 살아 있는지 확인 — 다른 기기에서 끊었으면 바로 로그아웃
// (액세스 토큰은 만료 전까지 유효해서 그대로 두면 최대 1시간 동안 계속 쓸 수 있음)
// onUser: 받은 계정 정보와 요청한 시각을 넘겨줌
export async function checkSession(onUser) {
  const s = getSession();
  if (!s) return true;
  try {
    const token = await getAccessToken();
    const requestedAt = Date.now();
    const user = await authFetch('user', null, token, 'GET');
    try { onUser?.(user, requestedAt); } catch (e) { console.error(e); }
    return true;
  } catch (e) {
    if (getSession()?.refresh_token !== s.refresh_token) return true; // 그사이 로그아웃·재로그인
    if (e.code === 'session_not_found' || e.code === 'user_not_found') { endSession({ kicked: true }); return false; }
    return true; // 네트워크 오류 등은 그대로 유지
  }
}

export async function getAccessToken() {
  const s = getSession();
  if (!s) throw new Error('로그인이 필요해요.');
  if (s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  return refreshSession();
}

// 마지막 활동 뒤로 자동 로그아웃 시간이 지났는지 (기록이 없으면 지나지 않은 것으로 봄)
export const IDLE_TIMEOUT = 30 * 60 * 1000;
export function idleExpired(lastActive, now = Date.now()) {
  const t = Number(lastActive);
  return t > 0 && now - t >= IDLE_TIMEOUT;
}

// reload: false — 앱을 아직 열기 전이라 화면을 새로 고칠 필요가 없을 때
export async function logout({ reload = true } = {}) {
  const s = getSession();
  clearSession();
  // 서버 세션 폐기는 최대 2초만 기다림 (연결이 느려도 화면은 바로 전환)
  if (s) await Promise.race([
    authFetch('logout?scope=local', {}, s.access_token).catch(() => {}),
    new Promise(r => setTimeout(r, 2000)),
  ]);
  if (reload) location.reload();
}

// 토큰(JWT) 내용 읽기 — 표시·경로 계산용이며 접근 권한은 서버(RLS)가 판단
function tokenClaims() {
  try {
    const payload = getSession().access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(payload))));
  } catch { return {}; }
}
export function currentUserEmail() { return tokenClaims().email || ''; }
export function currentUserId() { return tokenClaims().sub || ''; }

// 현재 비밀번호를 확인한 뒤 새 비밀번호로 변경
export async function changePassword(currentPassword, newPassword) {
  // 현재 비밀번호로 다시 로그인해 본인 확인 (새 세션으로 교체)
  let session;
  try {
    session = await authFetch('token?grant_type=password', { email: currentUserEmail(), password: currentPassword });
  } catch (e) {
    if (e.code === 'invalid_credentials') throw new Error('현재 비밀번호가 틀렸어요.');
    throw e;
  }
  setSession(session);
  await authFetch('user', { password: newPassword, current_password: currentPassword }, session.access_token, 'PUT');
}
