// auth.js / db.js / storage.js 단위 테스트 — 가짜 fetch·localStorage만 사용하며 네트워크에 접속하지 않습니다.
// 실행: npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ---------- fake browser globals (installed BEFORE importing modules) ----------
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); },
  clear: () => store.clear(),
};
const loc = { hash: '', origin: 'https://memyo.test', pathname: '/app/', search: '?v=1', reloads: 0, reload() { this.reloads++; } };
globalThis.location = loc;
const sstore = new Map();
globalThis.sessionStorage = { getItem: k => sstore.get(k) ?? null, setItem: (k, v) => sstore.set(k, String(v)), removeItem: k => sstore.delete(k) };
const replaceCalls = [];
globalThis.history = { replaceState: (...a) => { replaceCalls.push(a); loc.hash = ''; } };

const calls = [];       // { url, opts, sessionAtCall }
let handlers = [];      // queue of (url, opts) => Response | Promise<Response>
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url: String(url), opts, sessionAtCall: store.get('md_session') ?? null });
  const h = handlers.shift();
  if (!h) throw new Error(`unexpected fetch (no fake queued): ${opts.method || 'GET'} ${url}`);
  return h(String(url), opts);
};
const json = (status, body) => () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const empty = status => () => new Response(null, { status });
const text = (status, body) => () => new Response(body, { status });
const queue = (...hs) => { handlers.push(...hs); };

// legacy key present before first import
store.set('md_user', 'old@example.com');
const auth = await import('../auth.js');
const legacyRemovedAtImport = !store.has('md_user');
const db = await import('../db.js');
const storage = await import('../storage.js');
const { SUPABASE_URL, SUPABASE_KEY } = await import('../config.js');
const { SESSION_KEY } = auth;
const AUTH = `${SUPABASE_URL}/auth/v1/`;
const REST = `${SUPABASE_URL}/rest/v1/`;

const now = () => Math.floor(Date.now() / 1000);
const b64url = s => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = payload => `${b64url('{"alg":"HS256"}')}.${b64url(JSON.stringify(payload))}.sig`;
const putSession = (o = {}) => store.set(SESSION_KEY, JSON.stringify({ access_token: 'AT1', refresh_token: 'RT1', expires_at: now() + 3600, ...o }));
const stored = () => JSON.parse(store.get(SESSION_KEY) ?? 'null');
const hdr = (c, name) => c.opts.headers?.[name];
const tick = () => new Promise(r => setImmediate(r));

beforeEach(() => {
  assert.equal(handlers.length, 0, 'previous test left unused fake responses');
  store.clear(); sstore.clear(); calls.length = 0; handlers = []; loc.reloads = 0; loc.hash = ''; replaceCalls.length = 0;
});

// ---------- session ----------
test('legacy md_user key removed at import', () => { assert.equal(legacyRemovedAtImport, true); });

test('session: none', () => {
  assert.equal(auth.getSession(), null);
  assert.equal(auth.isAuthed(), false);
});
test('session: corrupt JSON', () => {
  store.set(SESSION_KEY, '{not json');
  assert.equal(auth.getSession(), null);
  assert.equal(auth.isAuthed(), false);
});
test('session: valid', () => {
  putSession();
  assert.equal(auth.isAuthed(), true);
  assert.equal(auth.getSession().access_token, 'AT1');
});
test('session: without refresh_token is not authed', () => {
  store.set(SESSION_KEY, JSON.stringify({ access_token: 'x' }));
  assert.equal(auth.isAuthed(), false);
});
test('setSession keeps explicit expires_at and stores only 3 fields', () => {
  auth.setSession({ access_token: 'a', refresh_token: 'r', expires_at: 12345, expires_in: 99, user: { id: 1 } });
  assert.deepEqual(stored(), { access_token: 'a', refresh_token: 'r', expires_at: 12345 });
});
test('setSession computes expires_at from expires_in when expires_at is 0 or missing', () => {
  for (const extra of [{ expires_at: 0 }, {}]) {
    const t = now();
    auth.setSession({ access_token: 'a', refresh_token: 'r', expires_in: 600, ...extra });
    const e = stored().expires_at;
    assert.ok(e >= t + 600 && e <= t + 602, `expires_at=${e}`);
  }
});
test('setSession defaults to 1h when neither given', () => {
  const t = now();
  auth.setSession({ access_token: 'a', refresh_token: 'r' });
  const e = stored().expires_at;
  assert.ok(e >= t + 3600 && e <= t + 3602);
});
test('clearSession', () => { putSession(); auth.clearSession(); assert.equal(auth.getSession(), null); });

// ---------- import-time redirect ----------
test('redirect hash with both tokens: hash cleared, session stored only after confirming', async () => {
  store.set('md_user', 'x');
  loc.hash = '#access_token=HAT&refresh_token=HRT&expires_in=900&token_type=bearer&type=signup';
  const t = now();
  const m = await import('../auth.js?case=both');
  assert.equal(store.has(SESSION_KEY), false);
  assert.equal(m.hasRedirectLogin(), true);
  assert.equal(m.acceptRedirectLogin(), true);
  assert.equal(m.hasRedirectLogin(), false);
  const s = stored();
  assert.equal(s.access_token, 'HAT'); assert.equal(s.refresh_token, 'HRT');
  assert.ok(s.expires_at >= t + 900 && s.expires_at <= t + 902);
  assert.deepEqual(replaceCalls, [[null, '', '/app/?v=1']]);
  assert.equal(store.has('md_user'), false);
});
test('redirect hash with explicit expires_at uses it', async () => {
  loc.hash = '#access_token=HAT&refresh_token=HRT&expires_at=2000000000&expires_in=900';
  const m = await import('../auth.js?case=expat');
  m.acceptRedirectLogin();
  assert.equal(stored().expires_at, 2000000000);
});
test('redirect hash with only one token / unrelated / empty does nothing', async () => {
  let i = 0;
  for (const h of ['#access_token=only', '#refresh_token=only', '#note-12', '']) {
    loc.hash = h;
    await import(`../auth.js?case=none${i++}`);
    assert.equal(store.has(SESSION_KEY), false, h);
    assert.equal(replaceCalls.length, 0, h);
    assert.equal(loc.hash, h);
  }
});
test('redirect hash with an expired link → authRedirectError in Korean, hash cleared, no session', async () => {
  loc.hash = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';
  const m = await import('../auth.js?case=expired');
  assert.deepEqual(m.authRedirectError, { code: 'otp_expired', message: '인증 링크가 만료됐거나 이미 사용됐어요. 인증 메일을 다시 받아 주세요.' });
  assert.equal(store.has(SESSION_KEY), false);
  assert.deepEqual(replaceCalls, [[null, '', '/app/?v=1']]);
});
test('readAuthRedirect: errors in the query string too; query keeps other params on cleanup', () => {
  assert.deepEqual(auth.readAuthRedirect('', '?error=access_denied&error_description=nope'),
    { error: { code: 'access_denied', message: '인증하지 못했어요. 인증 메일을 다시 받아 주세요.' } });
  // 주소에 적힌 문구는 누구나 꾸밀 수 있으므로 화면 문구에 섞이지 않아야 함
  assert.equal(auth.readAuthRedirect('#error=EVILCODE&error_code=EVILCODE2&error_description=call+010-0000', '').error.message,
    '인증하지 못했어요. 잠시 후 다시 시도해 주세요.');
  assert.equal(auth.readAuthRedirect('#note', '?v=1'), null);
});
test('signUp: sends redirect_to = current app url, reports pending confirmation', async () => {
  queue(json(200, { id: 'u1', email: 'a@b.c', identities: [{ id: 'i1' }] }));
  assert.deepEqual(await auth.signUp('a@b.c', 'pw1234', '닉'), { session: null, existing: false });
  const c = calls[0];
  assert.equal(c.url, AUTH + 'signup?redirect_to=' + encodeURIComponent('https://memyo.test/app/'));
  assert.deepEqual(JSON.parse(c.opts.body), { email: 'a@b.c', password: 'pw1234', data: { nickname: '닉' } });
});
test('signUp: already-registered email (empty identities) → existing; with tokens → session', async () => {
  queue(json(200, { id: 'u1', identities: [] }), json(200, { access_token: 'A', refresh_token: 'R', user: { identities: [{}] } }));
  assert.deepEqual(await auth.signUp('a@b.c', 'pw1234', '닉'), { session: null, existing: true });
  const r = await auth.signUp('a@b.c', 'pw1234', '닉');
  assert.equal(r.existing, false); assert.equal(r.session.access_token, 'A');
});
test('password minimum: the hints in index.html match MIN_PASSWORD', async () => {
  const html = await (await import('node:fs/promises')).readFile(new URL('../index.html', import.meta.url), 'utf8');
  const hints = [...html.matchAll(/\((\d+)자 이상\)/g)].map(m => Number(m[1]));
  assert.deepEqual(hints, [auth.MIN_PASSWORD, auth.MIN_PASSWORD]);
});
test('email templates: no user-supplied text', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const f of ['confirm-signup.html', 'reset-password.html']) {
    const html = await readFile(new URL(`../email-templates/${f}`, import.meta.url), 'utf8');
    assert.deepEqual([...new Set(html.match(/\{\{.*?\}\}/g))], ['{{ .ConfirmationURL }}'], f);
  }
});
test('resendSignup: POST resend type=signup with redirect_to; rate limit → Korean error', async () => {
  queue(json(200, {}), json(429, { error_code: 'over_email_send_rate_limit' }));
  await auth.resendSignup('a@b.c');
  assert.equal(calls[0].url, AUTH + 'resend?redirect_to=' + encodeURIComponent('https://memyo.test/app/'));
  assert.deepEqual(JSON.parse(calls[0].opts.body), { type: 'signup', email: 'a@b.c' });
  await assert.rejects(auth.resendSignup('a@b.c'), { message: '메일 발송 한도를 넘었어요. 잠시 후 다시 시도해 주세요.' });
});
test('redirect hash from a password reset link → authRedirectType recovery, session after confirming', async () => {
  loc.hash = '#access_token=RAT&refresh_token=RRT&expires_in=3600&token_type=bearer&type=recovery';
  const m = await import('../auth.js?case=recovery');
  assert.equal(m.authRedirectType, 'recovery');
  assert.equal(store.has(SESSION_KEY), false);
  m.acceptRedirectLogin();
  assert.equal(stored().access_token, 'RAT');
});
test('redirect link never replaces an existing session (login CSRF)', async () => {
  putSession();
  loc.hash = '#access_token=EVIL&refresh_token=EVIL_R&expires_in=3600&type=signup';
  const m = await import('../auth.js?case=csrf');
  assert.equal(stored().access_token, 'AT1');
  assert.equal(m.acceptRedirectLogin(), false);
  assert.equal(stored().access_token, 'AT1');
  assert.equal(m.hasRedirectLogin(), false);
  assert.equal(calls.length, 0);
});
test('redirect link: cancelling drops the tokens', async () => {
  loc.hash = '#access_token=EVIL&refresh_token=EVIL_R&expires_in=3600&type=signup';
  const m = await import('../auth.js?case=cancel');
  m.dropRedirectLogin();
  assert.equal(m.acceptRedirectLogin(), false);
  assert.equal(store.has(SESSION_KEY), false);
});
test('redirectLoginEmail: uses the email the server reports, not the one inside the token', async () => {
  const token = jwt({ email: 'victim@b.c' });
  loc.hash = `#access_token=${token}&refresh_token=R&expires_in=3600&type=signup`;
  const m = await import('../auth.js?case=email');
  queue(json(200, { id: 'u9', email: 'attacker@b.c' }), json(403, { error_code: 'bad_jwt' }));
  assert.equal(await m.redirectLoginEmail(), 'attacker@b.c');
  assert.equal(calls[0].url, AUTH + 'user');
  assert.equal(hdr(calls[0], 'Authorization'), `Bearer ${token}`);
  await assert.rejects(m.redirectLoginEmail());
  assert.equal(store.has(SESSION_KEY), false);
});
test('idleExpired: 30 minutes since the last activity; no record → not expired', () => {
  const t = 1_800_000_000_000, min = 60_000;
  assert.equal(auth.idleExpired(String(t - 29 * min), t), false);
  assert.equal(auth.idleExpired(String(t - 30 * min), t), true);
  assert.equal(auth.idleExpired(String(t - 3 * 24 * 60 * min), t), true);
  for (const v of [null, '', 'x', String(t + min)]) assert.equal(auth.idleExpired(v, t), false, String(v));
});
test('logout({ reload: false }): clears and revokes the session without reloading', async () => {
  putSession();
  queue(empty(204));
  const p = auth.logout({ reload: false });
  assert.equal(store.has(SESSION_KEY), false);
  await p;
  assert.equal(calls[0].url, AUTH + 'logout?scope=local');
  assert.equal(loc.reloads, 0);
});
test('requestPasswordReset: POST recover with redirect_to', async () => {
  queue(json(200, {}));
  await auth.requestPasswordReset('a@b.c');
  assert.equal(calls[0].url, AUTH + 'recover?redirect_to=' + encodeURIComponent('https://memyo.test/app/'));
  assert.deepEqual(JSON.parse(calls[0].opts.body), { email: 'a@b.c' });
});
test('setNewPassword: PUT user with only the new password and the session token', async () => {
  putSession(); queue(json(200, { id: 'u' }), json(422, { error_code: 'same_password' }));
  await auth.setNewPassword('newpass1');
  assert.equal(calls[0].url, AUTH + 'user'); assert.equal(calls[0].opts.method, 'PUT');
  assert.equal(hdr(calls[0], 'Authorization'), 'Bearer AT1');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { password: 'newpass1' });
  await assert.rejects(auth.setNewPassword('newpass1'), { message: '새 비밀번호가 현재 비밀번호와 같아요.' });
});
test('unrelated hash does not clobber an existing session', async () => {
  putSession(); const before = store.get(SESSION_KEY);
  loc.hash = '#access_token=only';
  await import('../auth.js?case=keep');
  assert.equal(store.get(SESSION_KEY), before);
});

// ---------- authFetch ----------
test('authFetch: apikey header, no Authorization without token, POST default, JSON body', async () => {
  queue(json(200, { ok: 1 }));
  const r = await auth.authFetch('signup', { email: 'a@b.c' });
  assert.deepEqual(r, { ok: 1 });
  const c = calls[0];
  assert.equal(c.url, AUTH + 'signup');
  assert.equal(c.opts.method, 'POST');
  assert.equal(hdr(c, 'apikey'), SUPABASE_KEY);
  assert.equal(hdr(c, 'Content-Type'), 'application/json');
  assert.equal('Authorization' in c.opts.headers, false);
  assert.equal(c.opts.body, '{"email":"a@b.c"}');
});
test('authFetch: Authorization with token, method override, default body {}', async () => {
  queue(json(200, {}));
  await auth.authFetch('user', undefined, 'TOK', 'PUT');
  assert.equal(calls[0].opts.method, 'PUT');
  assert.equal(hdr(calls[0], 'Authorization'), 'Bearer TOK');
  assert.equal(calls[0].opts.body, '{}');
});
test('authFetch: maps every known error_code to Korean message and sets status', async () => {
  const map = {
    invalid_credentials: ['이메일 또는 비밀번호가 틀렸어요.', 400],
    email_not_confirmed: ['이메일 인증을 먼저 완료해 주세요.', 400],
    user_already_exists: ['이미 사용 중인 이메일이에요.', 422],
    email_exists: ['이미 사용 중인 이메일이에요.', 422],
    weak_password: ['비밀번호는 8자 이상이어야 해요.', 422],
    email_address_invalid: ['사용할 수 없는 이메일 주소예요.', 400],
    over_email_send_rate_limit: ['메일 발송 한도를 넘었어요. 잠시 후 다시 시도해 주세요.', 429],
    over_request_rate_limit: ['요청이 너무 많아요. 잠시 후 다시 시도해 주세요.', 429],
    signup_disabled: ['지금은 회원가입을 받지 않아요.', 422],
    same_password: ['새 비밀번호가 현재 비밀번호와 같아요.', 422],
    current_password_mismatch: ['현재 비밀번호가 틀렸어요.', 400],
  };
  for (const [code, [msg, status]] of Object.entries(map)) {
    queue(json(status, { error_code: code, msg: 'english text' }));
    await assert.rejects(auth.authFetch('x', {}), e => { assert.equal(e.message, msg); assert.equal(e.status, status); return true; });
  }
});
test('authFetch: fallbacks msg → error_description → generic', async () => {
  queue(json(400, { error_code: 'unknown_thing', msg: 'M', error_description: 'D' }));
  await assert.rejects(auth.authFetch('x'), { message: 'M', status: 400 });
  queue(json(401, { error: 'invalid_grant', error_description: 'D' }));
  await assert.rejects(auth.authFetch('x'), { message: 'D', status: 401 });
  queue(json(500, {}));
  await assert.rejects(auth.authFetch('x'), { message: '인증 오류 (500)', status: 500 });
  queue(text(502, '<html>Bad gateway</html>'));
  await assert.rejects(auth.authFetch('x'), { message: '인증 오류 (502)', status: 502 });
});
test('authFetch: tolerates empty 204 body', async () => {
  queue(empty(204));
  assert.deepEqual(await auth.authFetch('logout?scope=local', {}, 'T'), {});
});
test('authFetch: network error propagates without status', async () => {
  queue(() => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(auth.authFetch('x'), e => e instanceof TypeError && e.status === undefined);
});

// ---------- getAccessToken / refresh ----------
test('getAccessToken: no session throws, no network', async () => {
  await assert.rejects(auth.getAccessToken(), { message: '로그인이 필요해요.' });
  assert.equal(calls.length, 0);
});
test('getAccessToken: fresh token → no network', async () => {
  putSession({ expires_at: now() + 120 });
  assert.equal(await auth.getAccessToken(), 'AT1');
  assert.equal(calls.length, 0);
});
test('getAccessToken: expiring within 60s → one refresh for concurrent callers; rotated token saved', async () => {
  putSession({ expires_at: now() + 30 });
  let release;
  queue(() => new Promise(r => { release = () => r(json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 })()); }));
  const ps = [auth.getAccessToken(), auth.getAccessToken(), auth.refreshSession(), auth.getAccessToken()];
  await tick();
  assert.equal(calls.length, 1);
  release();
  assert.deepEqual(await Promise.all(ps), ['AT2', 'AT2', 'AT2', 'AT2']);
  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.url, AUTH + 'token?grant_type=refresh_token');
  assert.equal(c.opts.method, 'POST');
  assert.equal(c.opts.body, '{"refresh_token":"RT1"}');
  assert.equal(hdr(c, 'apikey'), SUPABASE_KEY);
  const s = stored();
  assert.equal(s.access_token, 'AT2'); assert.equal(s.refresh_token, 'RT2');
  assert.ok(s.expires_at >= now() + 3590);
  assert.equal(loc.reloads, 0);
  // now fresh: no further network
  assert.equal(await auth.getAccessToken(), 'AT2');
  assert.equal(calls.length, 1);
});
test('getAccessToken: already expired → refresh', async () => {
  putSession({ expires_at: now() - 10 });
  queue(json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }));
  assert.equal(await auth.getAccessToken(), 'AT2');
});
test('after a successful refresh a later refresh makes a new request with the rotated token', async () => {
  putSession();
  queue(json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }),
        json(200, { access_token: 'AT3', refresh_token: 'RT3', expires_in: 3600 }));
  await auth.refreshSession();
  assert.equal(await auth.refreshSession(), 'AT3');
  assert.equal(calls[1].opts.body, '{"refresh_token":"RT2"}');
});
for (const status of [400, 401]) {
  test(`refreshSession ${status} → session cleared, reload once (even for concurrent callers), then retryable`, async () => {
    putSession();
    queue(json(status, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }));
    const rs = await Promise.allSettled([auth.refreshSession(), auth.refreshSession()]);
    assert.ok(rs.every(r => r.status === 'rejected' && r.reason.status === status));
    assert.equal(calls.length, 1);
    assert.equal(auth.getSession(), null);
    assert.equal(loc.reloads, 1);
    // in-flight promise reset: a later call tries again
    putSession({ refresh_token: 'RTn' });
    queue(json(200, { access_token: 'AT9', refresh_token: 'RT9', expires_in: 3600 }));
    assert.equal(await auth.refreshSession(), 'AT9');
    assert.equal(calls.length, 2);
    assert.equal(loc.reloads, 1);
  });
}
test('refreshSession 429 → session kept, no reload, retryable', async () => {
  putSession(); const before = store.get(SESSION_KEY);
  queue(json(429, { error_code: 'over_request_rate_limit' }));
  await assert.rejects(auth.refreshSession(), { status: 429, message: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.' });
  assert.equal(store.get(SESSION_KEY), before);
  assert.equal(loc.reloads, 0);
  queue(json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }));
  assert.equal(await auth.refreshSession(), 'AT2');
});
test('refreshSession 500 → session kept, no reload', async () => {
  putSession(); const before = store.get(SESSION_KEY);
  queue(json(500, {}));
  await assert.rejects(auth.refreshSession(), { status: 500 });
  assert.equal(store.get(SESSION_KEY), before);
  assert.equal(loc.reloads, 0);
});
test('refreshSession network TypeError → session kept, no reload, retryable', async () => {
  putSession(); const before = store.get(SESSION_KEY);
  queue(() => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(auth.refreshSession(), TypeError);
  assert.equal(store.get(SESSION_KEY), before);
  assert.equal(loc.reloads, 0);
  queue(json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }));
  assert.equal(await auth.refreshSession(), 'AT2');
  assert.equal(calls.length, 2);
});

// ---------- db ----------
const dbHeaders = (c, token) => {
  assert.equal(hdr(c, 'apikey'), SUPABASE_KEY);
  assert.equal(hdr(c, 'Authorization'), `Bearer ${token}`);
  assert.notEqual(hdr(c, 'Authorization'), `Bearer ${SUPABASE_KEY}`);
  assert.equal(hdr(c, 'Content-Type'), 'application/json');
  assert.equal(hdr(c, 'Prefer'), 'return=representation');
};
test('loadNotes: GET with user token, returns rows', async () => {
  putSession();
  queue(json(200, [{ id: 1 }, { id: 2 }]));
  assert.deepEqual(await db.loadNotes(), [{ id: 1 }, { id: 2 }]);
  const c = calls[0];
  assert.equal(c.url, REST + 'notes?select=*&order=updated_at.desc');
  assert.ok(c.opts.method === undefined || c.opts.method === 'GET');
  assert.equal(c.opts.body, undefined);
  dbHeaders(c, 'AT1');
});
test('loadNotes: 204 → []', async () => {
  putSession(); queue(empty(204));
  assert.deepEqual(await db.loadNotes(), []);
});
test('createNoteDB: POST body, returns first row', async () => {
  putSession();
  queue(json(201, [{ id: 'n1', title: 't' }]));
  assert.deepEqual(await db.createNoteDB({ title: 't', content: '한글' }), { id: 'n1', title: 't' });
  const c = calls[0];
  assert.equal(c.url, REST + 'notes'); assert.equal(c.opts.method, 'POST');
  assert.equal(c.opts.body, JSON.stringify({ title: 't', content: '한글' }));
  dbHeaders(c, 'AT1');
});
test('patchNote: PATCH url/body, returns first row', async () => {
  putSession();
  queue(json(200, [{ id: 'n1', title: 'new' }]));
  assert.deepEqual(await db.patchNote('n1', { title: 'new' }), { id: 'n1', title: 'new' });
  const c = calls[0];
  assert.equal(c.url, REST + 'notes?id=eq.n1'); assert.equal(c.opts.method, 'PATCH');
  assert.equal(c.opts.body, '{"title":"new"}');
  dbHeaders(c, 'AT1');
});
test('patchNote: zero rows matched ([]) → rejects so the caller reports a failed save', async () => {
  putSession(); queue(json(200, []));
  await assert.rejects(db.patchNote('gone', { title: 'x' }), { message: '노트를 찾을 수 없어요. 다른 기기에서 삭제됐을 수 있어요.' });
});
test('patchNote: 204 without body → rejects with the same message, not a TypeError', async () => {
  putSession(); queue(empty(204));
  await assert.rejects(db.patchNote('n1', { title: 'x' }), { message: '노트를 찾을 수 없어요. 다른 기기에서 삭제됐을 수 있어요.' });
});
test('createNoteDB: 204 without body → undefined, not a TypeError', async () => {
  putSession(); queue(empty(204));
  assert.equal(await db.createNoteDB({ title: 'x' }), undefined);
});
test('removeNoteDB: DELETE, 204 → undefined without throwing', async () => {
  putSession(); queue(empty(204));
  assert.equal(await db.removeNoteDB('n1'), undefined);
  const c = calls[0];
  assert.equal(c.url, REST + 'notes?id=eq.n1'); assert.equal(c.opts.method, 'DELETE');
  assert.equal(c.opts.body, undefined);
  dbHeaders(c, 'AT1');
});
test('removeNoteDB: 200 with representation body also fine', async () => {
  putSession(); queue(json(200, [{ id: 'n1' }]));
  assert.equal(await db.removeNoteDB('n1'), undefined);
});
test('db: no session → throws, no network', async () => {
  await assert.rejects(db.loadNotes(), { message: '로그인이 필요해요.' });
  assert.equal(calls.length, 0);
});
test('db: expiring token is refreshed before the request', async () => {
  putSession({ expires_at: now() + 10 });
  queue(json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }), json(200, []));
  await db.loadNotes();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, AUTH + 'token?grant_type=refresh_token');
  dbHeaders(calls[1], 'AT2');
});
test('db: 401 → refresh → retried exactly once with new token and same method/body', async () => {
  putSession();
  queue(json(401, { message: 'JWT expired' }),
        json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }),
        json(200, [{ id: 'n1' }]));
  assert.deepEqual(await db.patchNote('n1', { title: 'z' }), { id: 'n1' });
  assert.equal(calls.length, 3);
  dbHeaders(calls[0], 'AT1');
  assert.equal(calls[1].url, AUTH + 'token?grant_type=refresh_token');
  assert.equal(calls[1].opts.body, '{"refresh_token":"RT1"}');
  assert.equal(calls[2].url, REST + 'notes?id=eq.n1');
  assert.equal(calls[2].opts.method, 'PATCH'); assert.equal(calls[2].opts.body, '{"title":"z"}');
  dbHeaders(calls[2], 'AT2');
  assert.equal(loc.reloads, 0);
});
test('db: second 401 surfaces as error (no infinite loop)', async () => {
  putSession();
  queue(json(401, { message: 'JWT expired' }),
        json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }),
        text(401, 'still unauthorized'));
  await assert.rejects(db.loadNotes(), e => { assert.match(e.message, /^401 still unauthorized/); return true; });
  assert.equal(calls.length, 3);
});
test('db: 401 then refresh rejected (400) → error, session cleared, reload once, no retry', async () => {
  putSession();
  queue(json(401, {}), json(400, { error_code: 'refresh_token_not_found', msg: 'gone' }));
  await assert.rejects(db.loadNotes(), { status: 400 });
  assert.equal(calls.length, 2);
  assert.equal(auth.getSession(), null);
  assert.equal(loc.reloads, 1);
});
test('db: concurrent requests hitting 401 share one refresh', async () => {
  putSession();
  let n401 = 0;
  const rest = (url, opts) => (opts.headers.Authorization === 'Bearer AT1' ? json(401, {})() : json(200, [])());
  const refresh = json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 });
  // route by URL rather than order
  const router = (url, opts) => (url.startsWith(AUTH) ? (n401++, refresh()) : rest(url, opts));
  queue(router, router, router, router, router);
  await Promise.all([db.loadNotes(), db.loadNotes()]);
  assert.equal(n401, 1);
  assert.equal(calls.length, 5);
});
test('db: non-OK throws with status and body text in message', async () => {
  putSession();
  queue(text(500, 'boom'));
  await assert.rejects(db.loadNotes(), { message: '500 boom' });
  queue(json(403, { code: '42501', message: 'rls' }));
  await assert.rejects(db.createNoteDB({}), e => e.message.startsWith('403 ') && e.message.includes('42501'));
  queue(json(409, {}));
  await assert.rejects(db.removeNoteDB('n1'), /^Error: 409 /);
  assert.equal(calls.length, 3);
});

// ---------- other sessions ----------
test('logoutOthers: POST logout?scope=others with this session token, keeps this session', async () => {
  putSession(); queue(empty(204));
  await auth.logoutOthers();
  assert.equal(calls[0].url, AUTH + 'logout?scope=others'); assert.equal(calls[0].opts.method, 'POST');
  assert.equal(hdr(calls[0], 'Authorization'), 'Bearer AT1');
  assert.equal(stored().access_token, 'AT1'); assert.equal(loc.reloads, 0);
});
test('checkSession: alive → true, GET without body', async () => {
  putSession(); queue(json(200, { id: 'u' }));
  assert.equal(await auth.checkSession(), true);
  assert.equal(calls[0].url, AUTH + 'user'); assert.equal(calls[0].opts.method, 'GET');
  assert.equal(calls[0].opts.body, undefined);
  assert.equal(loc.reloads, 0);
});
test('checkSession: session revoked elsewhere → saves draft via hook, clears, flags, reloads', async () => {
  putSession(); queue(json(403, { error_code: 'session_not_found' }));
  let hookSawSession = null;
  auth.onSessionEnd(() => { hookSawSession = !!auth.getSession(); });
  assert.equal(await auth.checkSession(), false);
  auth.onSessionEnd(null);
  assert.equal(hookSawSession, true, 'hook runs before the session is cleared');
  assert.equal(auth.getSession(), null); assert.equal(loc.reloads, 1);
  assert.equal(sessionStorage.getItem(auth.KICKED_KEY), '1');
});
test('checkSession: network / other errors keep the session', async () => {
  putSession(); queue(() => { throw new TypeError('Failed to fetch'); }, json(500, {}));
  assert.equal(await auth.checkSession(), true);
  assert.equal(await auth.checkSession(), true);
  assert.equal(stored().access_token, 'AT1'); assert.equal(loc.reloads, 0);
});
test('checkSession: no session → no request', async () => {
  assert.equal(await auth.checkSession(), true); assert.equal(calls.length, 0);
});
test('refresh revoked (refresh_token_not_found) → kicked flag; generic 400 → no flag', async () => {
  putSession({ expires_at: now() - 10 }); queue(json(400, { error_code: 'refresh_token_not_found' }));
  await assert.rejects(auth.getAccessToken());
  assert.equal(loc.reloads, 1); assert.equal(sessionStorage.getItem(auth.KICKED_KEY), '1');
  sstore.clear();
  putSession({ expires_at: now() - 10 }); queue(json(400, { error_code: 'validation_failed' }));
  await assert.rejects(auth.getAccessToken());
  assert.equal(loc.reloads, 2); assert.equal(sessionStorage.getItem(auth.KICKED_KEY), null);
});

// ---------- logout ----------
test('logout: clears session before network call, old token to logout endpoint, reloads', async () => {
  putSession({ access_token: 'OLD' });
  queue(empty(204));
  await auth.logout();
  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.sessionAtCall, null, 'session must already be cleared when fetch is called');
  assert.equal(c.url, AUTH + 'logout?scope=local'); assert.equal(c.opts.method, 'POST');
  assert.equal(hdr(c, 'Authorization'), 'Bearer OLD');
  assert.equal(hdr(c, 'apikey'), SUPABASE_KEY);
  assert.equal(auth.getSession(), null);
  assert.equal(loc.reloads, 1);
});
test('logout: server error / network error still reloads once', async () => {
  putSession(); queue(json(401, { msg: 'bad jwt' }));
  await auth.logout();
  assert.equal(loc.reloads, 1);
  putSession(); queue(() => { throw new TypeError('Failed to fetch'); });
  await auth.logout();
  assert.equal(loc.reloads, 2);
  assert.equal(auth.getSession(), null);
});
test('logout: request never resolves → still reloads within ~2s', async () => {
  putSession();
  queue(() => new Promise(() => {}));
  const t0 = Date.now();
  const p = auth.logout();
  await tick();
  assert.equal(auth.getSession(), null);
  assert.equal(loc.reloads, 0);
  await p;
  const dt = Date.now() - t0;
  assert.ok(dt >= 1900 && dt < 2600, `took ${dt}ms`);
  assert.equal(loc.reloads, 1);
});
test('logout: no session → no network, reloads', async () => {
  await auth.logout();
  assert.equal(calls.length, 0);
  assert.equal(loc.reloads, 1);
});
test('logout during an in-flight refresh must not resurrect the session', async () => {
  putSession({ expires_at: now() - 1 });
  let release;
  queue(() => new Promise(r => { release = () => r(json(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 })()); }),
        empty(204));
  const rp = auth.getAccessToken().catch(() => {});
  await tick();
  await auth.logout();
  release(); await rp;
  assert.equal(auth.getSession(), null);
});

// ---------- currentUserEmail ----------
test('currentUserEmail: none / malformed → ""', () => {
  assert.equal(auth.currentUserEmail(), '');
  for (const t of ['garbage', 'a.b.c', 'a.!!!!.c', `h.${b64url('not json')}.s`, `h.${b64url('{"sub":"1"}')}.s`, '']) {
    putSession({ access_token: t });
    assert.equal(auth.currentUserEmail(), '', JSON.stringify(t));
  }
  store.set(SESSION_KEY, JSON.stringify({ refresh_token: 'r' }));
  assert.equal(auth.currentUserEmail(), '');
  store.set(SESSION_KEY, '{bad');
  assert.equal(auth.currentUserEmail(), '');
});
test('currentUserEmail: payloads of every padding length', () => {
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    const email = `${'u'.repeat(i + 1)}@example.com`;
    const tok = jwt({ sub: 'abc', email });
    seen.add(tok.split('.')[1].length % 4);
    putSession({ access_token: tok });
    assert.equal(auth.currentUserEmail(), email);
  }
  assert.ok(seen.has(2) && seen.has(3) && seen.has(0), 'covered padded and unpadded payloads');
});
test('currentUserEmail: non-ASCII metadata and base64url -/_ characters', () => {
  let tok, i = 0;
  do {
    tok = jwt({ user_metadata: { name: '김메모 ✍️', bio: '??>>~~ÿÿ' + '?'.repeat(i++) }, email: 'kim@example.com', role: 'authenticated' });
  } while (!(tok.split('.')[1].includes('-') && tok.split('.')[1].includes('_')) && i < 50);
  const p = tok.split('.')[1];
  assert.ok(p.includes('-') && p.includes('_'), 'payload exercises url-safe alphabet');
  putSession({ access_token: tok });
  assert.equal(auth.currentUserEmail(), 'kim@example.com');
});

// ---------- changePassword ----------
test('changePassword: wrong current password → Korean error, no PUT, session untouched', async () => {
  putSession({ access_token: jwt({ email: 'me@example.com' }) });
  const before = store.get(SESSION_KEY);
  queue(json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' }));
  await assert.rejects(auth.changePassword('wrong', 'newpass1'), { message: '현재 비밀번호가 틀렸어요.' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, AUTH + 'token?grant_type=password');
  assert.equal(calls.some(c => c.opts.method === 'PUT'), false);
  assert.equal(store.get(SESSION_KEY), before);
  assert.equal(loc.reloads, 0);
});
test('changePassword: non-400 re-login failure passes through, session untouched', async () => {
  putSession({ access_token: jwt({ email: 'me@example.com' }) });
  const before = store.get(SESSION_KEY);
  queue(json(429, { error_code: 'over_request_rate_limit' }));
  await assert.rejects(auth.changePassword('cur', 'new'), { status: 429, message: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.' });
  queue(() => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(auth.changePassword('cur', 'new'), TypeError);
  assert.equal(store.get(SESSION_KEY), before);
});
test('changePassword: success → re-login with session email, session replaced, PUT user with new token + new password', async () => {
  putSession({ access_token: jwt({ email: 'me@example.com' }) });
  queue(json(200, { access_token: 'NEWAT', refresh_token: 'NEWRT', expires_in: 3600, user: {} }), json(200, { id: 'u1' }));
  assert.equal(await auth.changePassword('curpass', 'newpass1'), undefined);
  assert.equal(calls.length, 2);
  const [login, put] = calls;
  assert.equal(login.url, AUTH + 'token?grant_type=password'); assert.equal(login.opts.method, 'POST');
  assert.deepEqual(JSON.parse(login.opts.body), { email: 'me@example.com', password: 'curpass' });
  assert.equal('Authorization' in login.opts.headers, false);
  assert.equal(put.url, AUTH + 'user'); assert.equal(put.opts.method, 'PUT');
  assert.equal(hdr(put, 'Authorization'), 'Bearer NEWAT');
  assert.equal(hdr(put, 'apikey'), SUPABASE_KEY);
  assert.equal(JSON.parse(put.opts.body).password, 'newpass1');
  assert.equal(JSON.parse(put.sessionAtCall).access_token, 'NEWAT', 'session replaced before PUT');
  const s = stored();
  assert.equal(s.access_token, 'NEWAT'); assert.equal(s.refresh_token, 'NEWRT');
  assert.equal(loc.reloads, 0);
});
test('changePassword: server rejects PUT → mapped message surfaces', async () => {
  for (const [code, status, msg] of [['same_password', 422, '새 비밀번호가 현재 비밀번호와 같아요.'], ['weak_password', 422, '비밀번호는 8자 이상이어야 해요.']]) {
    putSession({ access_token: jwt({ email: 'me@example.com' }) });
    queue(json(200, { access_token: 'NEWAT', refresh_token: 'NEWRT', expires_in: 3600 }), json(status, { error_code: code, msg: 'en' }));
    await assert.rejects(auth.changePassword('cur', 'x'), { message: msg, status });
    assert.equal(stored().access_token, 'NEWAT');
  }
});
test('changePassword: PUT failing with 400 is NOT reported as wrong current password unless server says so', async () => {
  putSession({ access_token: jwt({ email: 'me@example.com' }) });
  queue(json(200, { access_token: 'NEWAT', refresh_token: 'NEWRT', expires_in: 3600 }), json(400, { error_code: 'validation_failed', msg: 'bad input' }));
  await assert.rejects(auth.changePassword('cur', 'x'), { message: 'bad input', status: 400 });
});

test('changePassword: re-login fails for another reason → that reason is shown, not "wrong password"', async () => {
  putSession({ access_token: jwt({ email: 'me@example.com' }) });
  const before = store.get(SESSION_KEY);
  queue(json(400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' }));
  await assert.rejects(auth.changePassword('right', 'newpass1'), { message: '이메일 인증을 먼저 완료해 주세요.' });
  assert.equal(calls.length, 1);
  assert.equal(store.get(SESSION_KEY), before);
});
test('authFetch: error carries the GoTrue error_code', async () => {
  queue(json(422, { error_code: 'weak_password', msg: 'x' }));
  await assert.rejects(auth.authFetch('signup', {}), e => e.code === 'weak_password' && e.status === 422);
});

test('patchNote: keepalive option is passed to fetch only when requested', async () => {
  putSession(); queue(json(200, [{ id: 'n1' }]), json(200, [{ id: 'n1' }]));
  await db.patchNote('n1', { title: 'a' });
  await db.patchNote('n1', { title: 'b' }, { keepalive: true });
  assert.equal(calls[0].opts.keepalive, false);
  assert.equal(calls[1].opts.keepalive, true);
});

// ---------- storage (note images, private bucket) ----------
const STORAGE = `${SUPABASE_URL}/storage/v1/`;
const img = (type = 'image/png', size = 10) => new File([new Uint8Array(size)], 'a', { type });
const U = '11111111-1111-4111-8111-111111111111';
const P1 = `${U}/22222222-2222-4222-8222-222222222222.png`;
const P2 = `${U}/33333333-3333-4333-8333-333333333333.jpg`;
const signed = (p, t = 'TOK') => `${SUPABASE_URL}/storage/v1/object/sign/note-images/${p}?token=${t}`;
const signResp = (...paths) => json(200, paths.map(p => ({ path: p, signedURL: `/object/sign/note-images/${p}?token=S-${p.slice(-8)}`, error: null })));
beforeEach(() => storage.clearSignedUrlCache());

test('currentUserId: reads sub from the token', () => {
  putSession({ access_token: jwt({ sub: 'user-123', email: 'me@example.com' }) });
  assert.equal(auth.currentUserId(), 'user-123');
  store.set(SESSION_KEY, '{bad');
  assert.equal(auth.currentUserId(), '');
});
test('imageObjectPath: user folder + id + extension from mime type', () => {
  assert.equal(storage.imageObjectPath('u1', img('image/jpeg'), 'X'), 'u1/X.jpg');
  assert.match(storage.imageObjectPath('u1', img()), /^u1\/[0-9a-f-]{36}\.png$/);
});
test('checkImage: rejects svg, non-images and files over the limit', () => {
  assert.throws(() => storage.checkImage(img('image/svg+xml')), /이미지만/);
  assert.throws(() => storage.checkImage(img('text/plain')), /이미지만/);
  assert.throws(() => storage.checkImage(img('image/png', storage.MAX_IMAGE_BYTES + 1)), /MB 이하/);
  storage.checkImage(img('image/png', storage.MAX_IMAGE_BYTES));
});

test('toImageRefs: signed URLs become note-image:// refs; other links untouched', () => {
  const md = `a ![x](${signed(P1, 'eyJ.a-b_c')}) b ![y](https://other.example/p.png) ![z](${signed(P2)})`;
  assert.equal(storage.toImageRefs(md), `a ![x](note-image://${P1}) b ![y](https://other.example/p.png) ![z](note-image://${P2})`);
  assert.equal(storage.toImageRefs('plain'), 'plain');
  assert.equal(storage.toImageRefs(null), '');
});
test('findImageRefs / applySignedUrls: round trip, unknown paths stay as refs', () => {
  const md = `![a](note-image://${P1}) ![b](note-image://${P1}) ![c](note-image://${P2}) ![d](note-image://../etc/x.png)`;
  assert.deepEqual(storage.findImageRefs(md), [P1, P2]);
  const out = storage.applySignedUrls(md, new Map([[P1, signed(P1)]]));
  assert.ok(out.includes(signed(P1)) && out.includes(`note-image://${P2}`) && out.includes('note-image://../etc/x.png'));
  assert.equal(storage.toImageRefs(out), md);
});

test('toDisplayMarkdown: one batch sign request, then served from cache', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  const md = `![a](note-image://${P1})\n![b](note-image://${P2})`;
  queue(signResp(P1, P2));
  const out = await storage.toDisplayMarkdown(md);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${STORAGE}object/sign/note-images`);
  assert.deepEqual(JSON.parse(calls[0].opts.body), { expiresIn: 3600, paths: [P1, P2] });
  assert.ok(!out.includes('note-image://'));
  assert.equal(storage.toImageRefs(out), md);
  assert.equal(await storage.toDisplayMarkdown(md), out);   // cached: no new request
  assert.equal(storage.toCachedDisplayMarkdown(md), out);
  assert.equal(calls.length, 1);
});
test('toDisplayMarkdown: no refs → no request', async () => {
  assert.equal(await storage.toDisplayMarkdown('hello'), 'hello');
  assert.equal(calls.length, 0);
});
test('toDisplayMarkdown: per-path errors keep the ref; request failure throws', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  queue(json(200, [{ path: P1, signedURL: null, error: 'Either the object does not exist or you do not have access to it' }]));
  assert.equal(await storage.toDisplayMarkdown(`![a](note-image://${P1})`), `![a](note-image://${P1})`);
  queue(json(500, { message: 'boom' }));
  await assert.rejects(storage.toDisplayMarkdown(`![a](note-image://${P1})`), /불러오지 못했어요. \(500 boom\)/);
});

test('uploadImage: uploads to own folder, returns a signed URL that saves as a ref', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  let uploadedPath;
  queue(url => { uploadedPath = url.split('/note-images/')[1]; return new Response('{}', { status: 200 }); },
        (url, opts) => signResp(JSON.parse(opts.body).paths[0])());
  const url = await storage.uploadImage(img());
  assert.equal(calls.length, 2);
  assert.match(uploadedPath, new RegExp(`^${U}/[0-9a-f-]{36}\\.png$`));
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(hdr(calls[0], 'Content-Type'), 'image/png');
  assert.equal(hdr(calls[0], 'x-upsert'), 'false');
  assert.ok(url.includes('/object/sign/note-images/') && !url.includes('/public/'));
  assert.equal(storage.toImageRefs(`![](${url})`), `![](note-image://${uploadedPath})`);
});
test('uploadImage: 401 → refresh once and retry with the new token', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  queue(json(401, { message: 'jwt expired' }),
        json(200, { access_token: jwt({ sub: U }) + 'N', refresh_token: 'RT2', expires_in: 3600 }),
        json(200, {}),
        (url, opts) => signResp(JSON.parse(opts.body).paths[0])());
  await storage.uploadImage(img());
  assert.ok(calls[1].url.startsWith(AUTH + 'token?grant_type=refresh_token'));
  assert.ok(hdr(calls[2], 'Authorization').endsWith('N'));
});
test('uploadImage: invalid file is rejected before any request', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  await assert.rejects(storage.uploadImage(img('image/svg+xml')), /이미지만/);
  assert.equal(calls.length, 0);
});
test('uploadImage: server errors become readable messages', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  queue(json(413, { message: 'Payload too large' }));
  await assert.rejects(storage.uploadImage(img()), /MB 이하/);
  queue(json(400, { message: 'Bucket not found' }));
  await assert.rejects(storage.uploadImage(img()), /저장소가 아직 준비되지/);
  queue(json(403, { message: 'new row violates row-level security policy' }));
  await assert.rejects(storage.uploadImage(img()), /올리지 못했어요. \(403/);
});

// ---------- 저장 충돌 확인 / 휴지통 / 이미지 정리 ----------
test('patchNote: expectedUpdatedAt adds an encoded updated_at filter', async () => {
  putSession(); queue(json(200, [{ id: 'n1', updated_at: 'T2' }]));
  await db.patchNote('n1', { title: 'x' }, { expectedUpdatedAt: '2026-12-11T01:02:03.456+00:00' });
  assert.equal(calls[0].url, REST + 'notes?id=eq.n1&updated_at=eq.2026-12-11T01%3A02%3A03.456%2B00%3A00');
});
test('patchNote: conflict → NoteConflictError carrying the server row', async () => {
  putSession(); queue(json(200, []), json(200, [{ id: 'n1', title: 'server', updated_at: 'T9' }]));
  await assert.rejects(db.patchNote('n1', { title: 'mine' }, { expectedUpdatedAt: 'T1' }), e => {
    assert.ok(e instanceof db.NoteConflictError);
    assert.deepEqual(e.server, { id: 'n1', title: 'server', updated_at: 'T9' });
    assert.match(e.message, /먼저 수정/);
    return true;
  });
  assert.equal(calls[1].url, REST + 'notes?id=eq.n1&select=*');
  assert.equal(calls[1].opts.method, undefined);
});
test('patchNote: conflict on a note deleted elsewhere → NoteConflictError with server null', async () => {
  putSession(); queue(json(200, []), json(200, []));
  await assert.rejects(db.patchNote('n1', { title: 'mine' }, { expectedUpdatedAt: 'T1' }), e => {
    assert.ok(e instanceof db.NoteConflictError); assert.equal(e.server, null); assert.match(e.message, /삭제/);
    return true;
  });
});
test('patchNote: trash/restore send deleted_at', async () => {
  putSession(); queue(json(200, [{ id: 'n1', deleted_at: 'D' }]), json(200, [{ id: 'n1', deleted_at: null }]));
  await db.patchNote('n1', { deleted_at: 'D' });
  await db.patchNote('n1', { deleted_at: null });
  assert.equal(calls[0].opts.body, '{"deleted_at":"D"}');
  assert.equal(calls[1].opts.body, '{"deleted_at":null}');
});
test('unusedImagePaths: only images no remaining note references', () => {
  const removed = [`![a](note-image://${P1}) ![b](note-image://${P2})`, `![a again](note-image://${P1})`];
  assert.deepEqual(storage.unusedImagePaths(removed, [`keep ![b](note-image://${P2})`, 'none']), [P1]);
  assert.deepEqual(storage.unusedImagePaths(removed, []), [P1, P2]);
  assert.deepEqual(storage.unusedImagePaths(['no images'], []), []);
});
test('deleteImages: one DELETE with prefixes, only own folder, clears cached URLs', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  queue(signResp(P1));
  await storage.signImagePaths([P1]);
  queue(json(200, [{ name: P1 }]));
  assert.equal(await storage.deleteImages([P1, 'someone-else/x.png']), 1);
  const c = calls[1];
  assert.equal(c.url, STORAGE + 'object/note-images'); assert.equal(c.opts.method, 'DELETE');
  assert.equal(c.opts.body, JSON.stringify({ prefixes: [P1] }));
  queue(signResp(P1));
  await storage.signImagePaths([P1]); // 캐시가 지워졌으니 다시 요청
  assert.equal(calls.length, 3);
});
test('deleteImages: nothing to delete → no request; failure → error', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  assert.equal(await storage.deleteImages([]), 0);
  assert.equal(await storage.deleteImages(['other/x.png']), 0);
  assert.equal(calls.length, 0);
  queue(json(403, { message: 'denied' }));
  await assert.rejects(storage.deleteImages([P1]), /이미지를 지우지 못했어요\. \(403 denied\)/);
});

// ---------- 내보내기 (zip) ----------
const zipMod = await import('../zip.js');
test('crc32: known value', () => {
  assert.equal(zipMod.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  assert.equal(zipMod.crc32(new Uint8Array()), 0);
});
test('makeZip: stored entries with UTF-8 names, readable central directory', () => {
  const enc = new TextEncoder();
  const files = [{ name: '한글 노트.md', data: enc.encode('# 안녕') }, { name: 'images/a.png', data: new Uint8Array([1, 2, 3]) }];
  const z = zipMod.makeZip(files, new Date(2026, 11, 11, 10, 20, 30));
  const v = new DataView(z.buffer);
  assert.equal(v.getUint32(0, true), 0x04034b50);
  assert.equal(v.getUint16(6, true), 0x0800);             // UTF-8 이름
  const end = z.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  assert.equal(v.getUint16(end + 10, true), 2);
  let p = v.getUint32(end + 16, true);
  const names = [];
  for (let i = 0; i < 2; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const len = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true), size = v.getUint32(p + 20, true);
    const name = new TextDecoder().decode(z.subarray(p + 46, p + 46 + len));
    names.push(name);
    const data = z.subarray(off + 30 + len, off + 30 + len + size);
    assert.deepEqual([...data], [...files[i].data]);
    assert.equal(v.getUint32(p + 16, true), zipMod.crc32(files[i].data));
    p += 46 + len;
  }
  assert.deepEqual(names, ['한글 노트.md', 'images/a.png']);
});
test('prepareExport: images fetched via signed URLs, refs rewritten to images/…; failures counted', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  const md = `a ![x](note-image://${P1}) b ![y](note-image://${P2}) c ![x again](note-image://${P1})`;
  queue(signResp(P1, P2),
    () => new Response(new Uint8Array([9, 8, 7]), { status: 200 }),
    empty(404));
  const r = await storage.prepareExport(md);
  const n1 = P1.split('/')[1];
  assert.equal(r.markdown, `a ![x](images/${n1}) b ![y](note-image://${P2}) c ![x again](images/${n1})`);
  assert.deepEqual(r.images.map(i => [i.name, [...i.data]]), [[`images/${n1}`, [9, 8, 7]]]);
  assert.equal(r.failed, 1);
  assert.match(calls[1].url, /\/object\/sign\/note-images\/.*token=S-/);
});
test('prepareExport: no images → no requests', async () => {
  assert.deepEqual(await storage.prepareExport('plain'), { markdown: 'plain', images: [], failed: 0 });
  assert.equal(calls.length, 0);
});

// ---------- 쓰이지 않는 이미지 정리 ----------
test('listMyImages: lists own folder, skips folder entries, pages by 1000', async () => {
  putSession({ access_token: jwt({ sub: U }) });
  const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: 'i' + i, name: `f${i}.png`, created_at: '2026-01-01T00:00:00Z' }));
  queue(json(200, page1), json(200, [{ id: null, name: 'sub' }, { id: 'x', name: 'last.png', created_at: '2026-02-01T00:00:00Z' }]));
  const r = await storage.listMyImages();
  assert.equal(r.length, 1001);
  assert.deepEqual(r[1000], { path: `${U}/last.png`, createdAt: Date.parse('2026-02-01T00:00:00Z') });
  assert.equal(calls[0].url, STORAGE + 'object/list/note-images'); assert.equal(calls[0].opts.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { prefix: U, limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } });
  assert.equal(JSON.parse(calls[1].opts.body).offset, 1000);
});
test('findOrphanImages: unreferenced and older than the grace period only', () => {
  const day = 86400000, now = 100 * day;
  const objs = [
    { path: P1, createdAt: now - 10 * day },   // 본문에서 씀 → 남김
    { path: P2, createdAt: now - 10 * day },   // 안 씀, 오래됨 → 정리
    { path: `${U}/44444444-4444-4444-8444-444444444444.png`, createdAt: now - 1 * day }, // 안 쓰지만 최근 → 남김
  ];
  assert.deepEqual(storage.findOrphanImages(objs, [`![a](note-image://${P1})`], now), [P2]);
});

// ---------- 저장 충돌 선택창 도우미 ----------
const conflict = await import('../conflict.js');
test('deviceLabel: common platforms', () => {
  const L = conflict.deviceLabel;
  assert.equal(L('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148'), 'iPhone');
  assert.equal(L('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'iPad');
  assert.equal(L('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit Mobile/15E148'), 'iPad');
  assert.equal(L('Mozilla/5.0 (Linux; Android 14; SM-S918N) Mobile Safari'), 'Android 폰');
  assert.equal(L('Mozilla/5.0 (Linux; Android 14; SM-X710) Safari'), 'Android 태블릿');
  assert.equal(L('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows');
  assert.equal(L('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'Mac');
  assert.equal(L('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)'), 'Chromebook');
  assert.equal(L('Mozilla/5.0 (X11; Linux x86_64)'), 'Linux');
  assert.equal(L(''), '다른 기기');
});
test('conflictCopyTitle: title + time + device', () => {
  assert.equal(conflict.conflictCopyTitle('회의 메모', new Date(2026, 11, 11, 14, 5), 'Windows NT'), '회의 메모 (충돌 2026-12-11 14:05 · Windows)');
  assert.equal(conflict.conflictCopyTitle('', new Date(2026, 0, 2, 9, 0), ''), '제목 없음 (충돌 2026-01-02 09:00 · 다른 기기)');
});
test('plainText: images, links, markup, <br /> removed', () => {
  assert.equal(conflict.plainText('# 제목\n\n**굵게** [링크](https://x.y) ![a](note-image://p)<br />끝'), '제목 굵게 링크 [이미지] 끝');
});
test('diffSnippets: starts near the first difference; marks identical text', () => {
  const base = '가'.repeat(100);
  const r = conflict.diffSnippets(base + ' 회의는 3시', base + ' 점심은 12시', 30);
  assert.ok(r.mine.startsWith('…') && r.mine.includes('회의는 3시'), r.mine);
  assert.ok(r.theirs.includes('점심은 12시'), r.theirs);
  assert.equal(r.same, false);
  const same = conflict.diffSnippets('같은 글', '같은 글');
  assert.deepEqual(same, { mine: '같은 글', theirs: '같은 글', same: true });
  assert.equal(conflict.diffSnippets('', 'x').mine, '(내용 없음)');
});

// ---------- editor bundle ----------
// milkdown-crepe.bundle.js는 vendor/milkdown-crepe.patched.js(한글 IME 수정이 들어간 원본)를
// 압축한 결과물이어야 함. npm 패키지에서 새로 빌드하면 이 수정이 빠지므로 여기서 막음.
test('editor bundle: minified, built from the patched source, exports what app.js imports', async () => {
  const { readFile, stat } = await import('node:fs/promises');
  const src = await readFile(new URL('../milkdown-crepe.bundle.js', import.meta.url), 'utf8');
  assert.ok(src.includes('__milkdownKoreanComposing'), 'Korean IME slash-menu patch is present');
  assert.ok(src.includes('compositionupdate'), 'IME composition listener is present');
  assert.match(src, /export\s*\{[^}]*\bas Crepe\b/);
  assert.match(src, /export\s*\{[^}]*\bas replaceAll\b/);
  assert.match(src, /export\s*\{[^}]*\bas editorViewCtx\b/);
  for (const name of ['callCommand', '$inputRule', 'InputRule', 'getEmoji', 'listItemBlockConfig']) {
    assert.match(src, new RegExp(`export\\s*\\{[^}]*\\bas ${name.replace('$', '\\$')}\\b`), `bundle exports ${name}`);
  }
  // 이미지 주소 입력 시 'Fragment is not defined' 오류가 나던 Milkdown 버그(7.20)가 새 버전에서도 없는지
  const patched = await readFile(new URL('../vendor/milkdown-crepe.patched.js', import.meta.url), 'utf8');
  assert.ok(!patched.includes('h(Fragment, null'), 'image link preview uses the Vue Fragment, not ProseMirror Fragment');
  const size = (await stat(new URL('../milkdown-crepe.bundle.js', import.meta.url))).size;
  assert.ok(size < 3_500_000, `bundle should be minified (got ${size} bytes)`);
});

// ---------- 번호 목록 모양 ----------
test('orderedMarker: 1. → 가. → ① by depth, falls back to the number', async () => {
  const { orderedMarker } = await import('../list-marker.js');
  assert.equal(orderedMarker('3.', 1), '3.');
  assert.equal(orderedMarker('1.', 2), '가.');
  assert.equal(orderedMarker('14.', 2), '하.');
  assert.equal(orderedMarker('15.', 2), '15.');
  assert.equal(orderedMarker('2.', 3), '②');
  assert.equal(orderedMarker('21.', 3), '21.');
  assert.equal(orderedMarker('2.', 4), '2.');   // 4단계부터 다시 숫자
  assert.equal(orderedMarker('2)', 2), '나)');
  assert.equal(orderedMarker('x', 2), 'x');
});

// ---------- 색상 테마 ----------
test('color schemes: same list in css/app/settings, same variables, readable contrast', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = f => readFile(new URL('../' + f, import.meta.url), 'utf8');
  const [css, app, html, styles] = await Promise.all(['color-schemes.css', 'app.js', 'index.html', 'styles.css'].map(read));
  const vars = body => Object.fromEntries([...body.matchAll(/--([\w-]+): (#\w+);/g)].map(m => [m[1], m[2]]));
  const schemes = Object.fromEntries([...css.matchAll(/\[data-scheme="([\w-]+)"\] \{([^}]*)\}/g)].map(([, key, body]) => [key, vars(body)]));
  // 기본 테마: 라이트는 다크(:root) 값에서 바꿀 것만 다시 정함
  const block = start => vars(styles.slice(styles.indexOf(start)).split('}')[0]);
  const dark = block(':root, [data-theme="dark"] {');
  const defaults = { dark, light: { ...dark, ...block('\n[data-theme="light"] {') } };
  const listed = mode => [...app.match(new RegExp(`${mode}: \\[(.*)\\],`))[1].matchAll(/'([\w-]+)'/g)].map(m => m[1]);
  const buttons = mode => [...html.matchAll(new RegExp(`data-mode="${mode}" data-key="([\\w-]+)"`, 'g'))].map(m => m[1]);
  for (const mode of ['light', 'dark']) assert.deepEqual(buttons(mode), ['default', ...listed(mode)]);
  assert.deepEqual(Object.keys(schemes).sort(), [...listed('light'), ...listed('dark')].sort());

  const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  for (const mode of ['light', 'dark']) {
    const names = Object.keys(schemes[listed(mode)[0]]);
    for (const key of ['default', ...listed(mode)]) {
      const c = key === 'default' ? defaults[mode] : schemes[key];
      if (key !== 'default') assert.deepEqual(Object.keys(c), names, `${key}: variables`);
      // WCAG 2.1: 본문·보조 글자 AAA(7), 나머지 글자 AA(4.5)
      const base = ['bg-primary', 'bg-secondary', 'bg-sidebar'], all = [...base, 'bg-hover', 'bg-active'];
      const rules = [['text-primary', all, 7], ['text-secondary', base, 7], ['text-muted', all, 4.5], ['accent', all, 4.5],
        ['danger', all, 4.5], ['success', base, 4.5], ['on-solid', ['solid'], 4.5], ['on-button', ['button'], 7],
        ['codeblock-muted', ['codeblock-bg', 'codeblock-gutter'], 4.5]];
      for (const [fg, bgs, min] of rules) for (const bg of bgs) {
        assert.ok(contrast(c[fg], c[bg]) >= min, `${mode} ${key}: ${fg} on ${bg} is ${contrast(c[fg], c[bg]).toFixed(2)}, needs ${min}`);
      }
    }
  }
});

// ---------- prefs.js (글꼴·색상을 계정에 저장) ----------
const prefs = await import('../prefs.js');
const asUser = id => { store.clear(); putSession({ access_token: jwt({ sub: id }) }); };
const sentData = i => JSON.parse(calls[i].opts.body).data;
const later = () => Date.now() + 1000; // 마지막 변경보다 뒤에 요청한 것으로 침

test('prefs: account values replace local ones, theme mode and font size untouched', () => {
  asUser('p1'); store.set('md_font', 'ridi'); store.set('md_theme', 'dark'); store.set('font-size-global', 'large');
  const user = { id: 'p1', user_metadata: { nickname: 'n', pref_font: 'eulyoo', pref_scheme_light: 'dayfox', pref_scheme_dark: 'miasma' } };
  assert.equal(prefs.receivePrefs(user, later()), true);
  assert.deepEqual(['md_font', 'md_scheme_light', 'md_scheme_dark', 'md_theme', 'font-size-global'].map(k => store.get(k)), ['eulyoo', 'dayfox', 'miasma', 'dark', 'large']);
  assert.equal(prefs.receivePrefs(user, later()), false);
  assert.equal(calls.length, 0);
});

test('prefs: account without values takes what this device was using', async () => {
  asUser('p1'); store.set('md_font', 'ridi');
  queue(json(200, {}));
  assert.equal(prefs.receivePrefs({ id: 'p1', user_metadata: {} }, later()), false);
  await prefs.sendPrefs();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${AUTH}user`); assert.equal(calls[0].opts.method, 'PUT');
  assert.deepEqual(sentData(0), { pref_font: 'ridi' });
  assert.equal(store.has('md_prefs_unsent:p1'), false);
});

test("prefs: another account's choices are not carried over", () => {
  asUser('p2'); store.set('md_font', 'ridi'); store.set('md_prefs_owner', 'p1');
  assert.equal(prefs.receivePrefs({ id: 'p2', user_metadata: {} }, later()), true);
  assert.equal(store.get('md_font'), 'monas'); assert.equal(calls.length, 0);
});

test('prefs: failed save is kept, wins over the account value, and is sent again', async () => {
  asUser('p1');
  prefs.savePref('md_font', 'kopub');
  queue(() => { throw new TypeError('offline'); });
  const warn = console.warn; console.warn = () => {};
  try { await prefs.sendPrefs(); } finally { console.warn = warn; }
  assert.deepEqual(JSON.parse(store.get('md_prefs_unsent:p1')), { md_font: 'kopub' });
  queue(json(200, {}));
  prefs.receivePrefs({ id: 'p1', user_metadata: { pref_font: 'monas' } }, later());
  await prefs.sendPrefs();
  assert.equal(store.get('md_font'), 'kopub'); assert.deepEqual(sentData(1), { pref_font: 'kopub' });
  assert.equal(store.has('md_prefs_unsent:p1'), false);
});

test('prefs: change made while saving is sent too; stale or foreign account data is ignored', async () => {
  asUser('p1');
  const asked = Date.now();
  prefs.savePref('md_scheme_dark', 'miasma');
  queue(() => { prefs.savePref('md_scheme_dark', 'nightfox'); return json(200, {})(); }, json(200, {}));
  await prefs.sendPrefs();
  assert.deepEqual([sentData(0), sentData(1)], [{ pref_scheme_dark: 'miasma' }, { pref_scheme_dark: 'nightfox' }]);
  assert.equal(prefs.receivePrefs({ id: 'p1', user_metadata: { pref_scheme_dark: 'miasma' } }, asked), false);
  assert.equal(prefs.receivePrefs({ id: 'p9', user_metadata: { pref_scheme_dark: 'miasma' } }, later()), false);
  assert.equal(store.get('md_scheme_dark'), 'nightfox');
});
