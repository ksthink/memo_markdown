import {
  Crepe, replaceAll, editorViewCtx, $inputRule, InputRule,
  getEmoji, listItemBlockConfig,
} from './milkdown-crepe.bundle.js';
import { SESSION_KEY, setSession, isAuthed, authFetch, logout, currentUserEmail, currentUserId, changePassword, signUp, resendSignup, authRedirectError, authRedirectType, requestPasswordReset, setNewPassword, logoutOthers, checkSession, onSessionEnd, KICKED_KEY, IDLE_TIMEOUT, idleExpired, hasRedirectLogin, dropRedirectLogin, redirectLoginEmail, acceptRedirectLogin, MIN_PASSWORD } from './auth.js';
import { loadNotes, createNoteDB, patchNote, removeNoteDB, NoteConflictError, addVersion, loadVersionImageContents, versionsMissing } from './db.js';
import { initHistory } from './history.js';
import { savePref, sendPrefs, receivePrefs } from './prefs.js';
import { uploadImage, toImageRefs, toDisplayMarkdown, toCachedDisplayMarkdown, unusedImagePaths, deleteImages, prepareExport, listMyImages, findOrphanImages } from './storage.js';
import { makeZip } from './zip.js';
import { orderedMarker } from './list-marker.js';
import { conflictCopyTitle, diffSnippets, plainText, shortStamp } from './conflict.js';

// ─── THEME TOGGLE ─────────────────────────────────────────
const themeToggle = document.getElementById('theme-toggle');
const themeIcon   = document.getElementById('theme-icon');
const THEME_KEY   = 'md_theme';
const FONT_KEY    = 'md_font';
// 설정에서 고르는 글꼴: 제목과 본문에만 적용하고, 메뉴·목록 등 나머지는 늘 모나스(styles.css의 --font)
const FONT_MAP    = {
  monas: "'MonaS12', 'Segoe UI', sans-serif",
  mulmaru: "'Mulmaru', 'Segoe UI', sans-serif",
  iyagi: "'IyagiGGC', 'Segoe UI', sans-serif",
  dazel15: "'dazelDS15', 'Segoe UI', sans-serif",
  nanum: "'NanumSquareNeo aLt', 'Segoe UI', sans-serif",
  kopub: "'KoPubWorld Batang', 'Segoe UI', sans-serif",
  ridi: "'RIDIBatang', 'Segoe UI', sans-serif",
  eulyoo: "'Eulyoo1945', 'Segoe UI', sans-serif",
  gangwon: "'GangwonEdu Modu', 'Segoe UI', sans-serif",
};

// 색상 테마 (색은 color-schemes.css). 라이트와 다크에서 쓸 것을 하나씩 고름
const SCHEMES = {
  light: ['neobones-light', 'iceberg-light', 'dayfox', 'kanagawa-lotus', 'seoul256-light'],
  dark: ['everforest-dark', 'nightfox', 'rose-pine', 'noctis-bordo', 'miasma'],
};
const SCHEME_KEYS = { light: 'md_scheme_light', dark: 'md_scheme_dark' };

function savedScheme(mode) {
  const key = localStorage.getItem(SCHEME_KEYS[mode]);
  return SCHEMES[mode].includes(key) ? key : 'default';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const scheme = savedScheme(theme === 'light' ? 'light' : 'dark');
  if (scheme === 'default') document.documentElement.removeAttribute('data-scheme');
  else document.documentElement.setAttribute('data-scheme', scheme);
  document.querySelectorAll('.scheme-item').forEach(btn => {
    const active = btn.dataset.key === savedScheme(btn.dataset.mode);
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  themeIcon.textContent = theme === 'light' ? 'W' : 'D';
  themeToggle.title = theme === 'light' ? '다크 모드로 전환' : '라이트 모드로 전환';
  localStorage.setItem(THEME_KEY, theme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

const FONT_SIZE_MAP = {
  gangwon: '16.5px',
};
const DEFAULT_FONT_SIZE = '15.5px';
const FONT_SIZE_PREF_KEY = 'font-size-global'; // 'normal' | 'large'

function applyFontSize(size) {
  localStorage.setItem(FONT_SIZE_PREF_KEY, size);
  if (size === 'large') {
    document.documentElement.setAttribute('data-font-size', 'large');
  } else {
    document.documentElement.removeAttribute('data-font-size');
  }
  document.querySelectorAll('#global-size-btns .font-size-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.size === size);
  });
}

function applyFont(fontKey) {
  const resolved = FONT_MAP[fontKey] ? fontKey : 'monas';
  document.documentElement.style.setProperty('--note-font', FONT_MAP[resolved]);
  document.documentElement.style.setProperty('--font-size-base', FONT_SIZE_MAP[resolved] || DEFAULT_FONT_SIZE);
  localStorage.setItem(FONT_KEY, resolved);
  document.querySelectorAll('.font-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.fontKey === resolved);
  });
}

themeToggle.addEventListener('click', toggleTheme);

// 계정에 저장된 글꼴·색상을 받아 화면에 반영 (라이트/다크와 글꼴 크기는 기기마다 따로)
function syncPrefs(user, requestedAt) {
  if (!receivePrefs(user, requestedAt)) return;
  applyFont(localStorage.getItem(FONT_KEY));
  applyTheme(document.documentElement.getAttribute('data-theme'));
}

// 저장된 테마 복원
(function() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved) applyTheme(saved);
  else applyTheme('light');

  const savedFont = localStorage.getItem(FONT_KEY);
  applyFont(savedFont || 'monas');

  const savedSize = localStorage.getItem(FONT_SIZE_PREF_KEY) || 'normal';
  applyFontSize(savedSize);
})();

// ─── LOGIN SCREEN ─────────────────────────────────────────
const loginScreen       = document.getElementById('login-screen');
const loginFormEl       = document.getElementById('login-form');
const registerFormEl    = document.getElementById('register-form');
const authBox           = document.getElementById('auth-box');
const authTitle         = document.getElementById('auth-title');

const idInput           = document.getElementById('id-input');
const pwInput           = document.getElementById('pw-input');
const loginBtn          = document.getElementById('login-btn');
const loginError        = document.getElementById('login-error');
const loginNotice       = document.getElementById('login-notice');
const resendBtn         = document.getElementById('resend-btn');

const regEmailInput     = document.getElementById('reg-email-input');
const regNicknameInput  = document.getElementById('reg-nickname-input');
const regPwInput        = document.getElementById('reg-pw-input');
const registerBtn       = document.getElementById('register-btn');
const registerError     = document.getElementById('register-error');
const registerSuccess   = document.getElementById('register-success');

// 다른 탭에서 로그아웃하면 이 탭도 로그인 화면으로
window.addEventListener('storage', e => {
  if (e.key === SESSION_KEY && !e.newValue) location.reload();
});

/* ─── AUTO-LOGOUT (30분 미입력 시) ─── */
const ACTIVE_KEY = 'md_last_active'; // 탭끼리 공유하는 마지막 활동 시각
let idleTimer = null;
let lastActiveWrite = 0;
// 막 로그인했을 때: 예전 활동 시각이 남아 있어도 지금부터 다시 셈
function startIdleTimer() {
  localStorage.setItem(ACTIVE_KEY, Date.now());
  resetIdleTimer();
}
// 자동 로그아웃: 쓰던 글을 먼저 기기에 보관하고, 로그아웃이 끝날 때까지 더 입력하지 못하게 막음
function idleLogout() {
  try { syncFromEditor(); stashCurrent(); } catch (e) { console.error(e); }
  app.inert = true;
  loading.style.display = 'flex';
  logout();
}
function resetIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  if (!isAuthed()) return;
  // 절전 등으로 타이머가 멈춘 사이 시간이 지났으면, 다시 움직여도 이어 쓰지 않고 로그아웃
  if (idleExpired(localStorage.getItem(ACTIVE_KEY))) { idleLogout(); return; }
  const now = Date.now();
  if (now - lastActiveWrite > 10000) { lastActiveWrite = now; localStorage.setItem(ACTIVE_KEY, now); }
  idleTimer = setTimeout(onIdleTimeout, IDLE_TIMEOUT);
}
function onIdleTimeout() {
  // 다른 탭에서 쓰고 있었다면 로그아웃하지 않고 남은 시간만큼 다시 대기
  const remaining = IDLE_TIMEOUT - (Date.now() - Number(localStorage.getItem(ACTIVE_KEY) || 0));
  if (remaining > 0) idleTimer = setTimeout(onIdleTimeout, remaining);
  else idleLogout();
}
['mousemove','mousedown','keydown','touchstart','scroll','click'].forEach(evt =>
  document.addEventListener(evt, resetIdleTimer, { passive: true })
);

async function doLogin() {
  const email    = idInput.value.trim();
  const password = pwInput.value;
  if (!email || !password) {
    showLoginMessage({ error: '이메일과 비밀번호를 입력해 주세요.' });
    return;
  }
  loginBtn.disabled = true;
  try {
    setSession(await authFetch('token?grant_type=password', { email, password }));
    dropRedirectLogin();
    startIdleTimer();
    loginScreen.style.display = 'none';
    initApp();
  } catch(e) {
    // 오류 문구는 다시 입력할 때까지 남겨 둠 (빨간 테두리만 잠깐)
    showLoginMessage({ error: e.message, resend: e.code === 'email_not_confirmed' });
    idInput.classList.add('error');
    pwInput.classList.add('error');
    pwInput.value = '';
    setTimeout(() => {
      idInput.classList.remove('error');
      pwInput.classList.remove('error');
    }, 1800);
    (e.code === 'email_not_confirmed' ? resendBtn : idInput).focus();
  } finally {
    loginBtn.disabled = false;
  }
}

async function doRegister() {
  const email    = regEmailInput.value.trim();
  const nickname = regNicknameInput.value.trim();
  const password = regPwInput.value;
  registerError.textContent = '';
  registerSuccess.textContent = '';
  if (!email || !nickname || !password) {
    registerError.textContent = '모든 항목을 입력해 주세요.';
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    registerError.textContent = '올바른 이메일 형식이 아니에요.';
    flashError(regEmailInput);
    return;
  }
  if (nickname.length < 2) {
    registerError.textContent = '닉네임은 2자 이상이어야 해요.';
    flashError(regNicknameInput);
    return;
  }
  if (password.length < MIN_PASSWORD) {
    registerError.textContent = `비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`;
    flashError(regPwInput);
    return;
  }
  registerBtn.disabled = true;
  try {
    const { session, existing } = await signUp(email, password, nickname);
    regNicknameInput.value = '';
    regPwInput.value = '';
    regEmailInput.value = '';
    idInput.value = email;
    showLoginForm();
    if (existing) {
      showLoginMessage({ error: '이미 가입된 이메일이에요. 로그인해 주세요.\n인증을 아직 안 했다면 아래 버튼으로 인증 메일을 다시 받을 수 있어요.', resend: true });
      pwInput.focus();
    } else if (session) {
      showLoginMessage({ notice: '가입 완료! 로그인해 주세요 🎉' });
      pwInput.focus();
    } else {
      // 이메일 인증이 켜져 있으면 토큰 없이 응답이 오고, 인증 메일이 발송됨
      showLoginMessage({ notice: `${email} 로 인증 메일을 보냈어요.\n메일의 링크를 누르고 계정을 확인하면 로그인돼요.\n메일이 안 보이면 스팸함도 확인해 주세요.`, resend: true });
    }
  } catch(e) {
    registerError.textContent = e.message;
    flashError(e.code === 'weak_password' ? regPwInput : regEmailInput);
  } finally {
    registerBtn.disabled = false;
  }
}

// 입력칸에 잠깐 빨간 테두리. 오류 문구는 다시 입력할 때까지 남겨 둠
function flashError(input) {
  input.classList.add('error');
  setTimeout(() => input.classList.remove('error'), 1800);
  input.focus();
}

// 로그인 화면 안내: error(빨간 글씨) / notice(초록 글씨), resend: '인증 메일 다시 보내기' 버튼 표시
function showLoginMessage({ error = '', notice = '', resend = false } = {}) {
  loginError.textContent = error;
  loginNotice.textContent = notice;
  resendBtn.style.display = resend ? '' : 'none';
}

// 메일 발송 한도에 걸리지 않도록 버튼을 잠시 잠금
function cooldown(btn, label, seconds = 60) {
  let left = seconds;
  btn.disabled = true;
  btn.textContent = `${label} (${left}초)`;
  clearInterval(btn._cooldown);
  btn._cooldown = setInterval(() => {
    left--;
    if (left > 0) { btn.textContent = `${label} (${left}초)`; return; }
    clearInterval(btn._cooldown);
    btn.textContent = btn.dataset.label;
    btn.disabled = false;
  }, 1000);
}
resendBtn.dataset.label = resendBtn.textContent;

resendBtn.addEventListener('click', async () => {
  const email = idInput.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showLoginMessage({ error: '인증 메일을 받을 이메일을 위 칸에 입력해 주세요.', resend: true });
    idInput.focus();
    return;
  }
  resendBtn.disabled = true;
  try {
    await resendSignup(email);
    showLoginMessage({ notice: `${email} 로 인증 메일을 다시 보냈어요.\n메일이 안 보이면 스팸함도 확인해 주세요.`, resend: true });
    cooldown(resendBtn, '다시 보내기');
  } catch (e) {
    showLoginMessage({ error: e.message, resend: true });
    resendBtn.disabled = false;
  }
});

// 비밀번호 찾기: 이메일만 받아 재설정 메일을 보내고 팝업으로 알림
// (가입하지 않은 이메일이어도 서버가 성공으로 답하므로 화면에서도 구분하지 않음)
const forgotFormEl     = document.getElementById('forgot-form');
const forgotEmailInput = document.getElementById('forgot-email-input');
const forgotSubmitBtn  = document.getElementById('forgot-submit-btn');
const forgotError      = document.getElementById('forgot-error');
const forgotDialog     = document.getElementById('forgot-dialog');
forgotSubmitBtn.dataset.label = forgotSubmitBtn.textContent;

async function doForgot() {
  if (forgotSubmitBtn.disabled) return;
  const email = forgotEmailInput.value.trim();
  forgotError.textContent = '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    forgotError.textContent = email ? '올바른 이메일 형식이 아니에요.' : '이메일을 입력해 주세요.';
    forgotEmailInput.focus();
    return;
  }
  forgotSubmitBtn.disabled = true;
  try {
    await requestPasswordReset(email);
    cooldown(forgotSubmitBtn, forgotSubmitBtn.dataset.label);
    forgotDialog.showModal();
  } catch (e) {
    forgotError.textContent = e.message;
    forgotSubmitBtn.disabled = false;
  }
}
forgotSubmitBtn.addEventListener('click', doForgot);
forgotEmailInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doForgot(); } });
forgotDialog.addEventListener('close', () => showLoginForm());

// 다시 입력을 시작하면 오류 문구를 지움
[idInput, pwInput].forEach(el => el.addEventListener('input', () => { loginError.textContent = ''; }));
[regEmailInput, regNicknameInput, regPwInput].forEach(el => el.addEventListener('input', () => { registerError.textContent = ''; }));
forgotEmailInput.addEventListener('input', () => { forgotError.textContent = ''; });

function showLoginForm() {
  loginFormEl.style.display = '';
  registerFormEl.style.display = 'none';
  forgotFormEl.style.display = 'none';
  authBox.classList.remove('register-mode');
  authTitle.textContent = 'memyo';
  idInput.focus();
}

function showForgotForm() {
  showLoginMessage();
  loginFormEl.style.display = 'none';
  forgotFormEl.style.display = '';
  authTitle.textContent = '비밀번호 찾기';
  forgotError.textContent = '';
  forgotEmailInput.value = idInput.value.trim(); // 로그인 칸에 적어 둔 이메일을 이어서 씀
  forgotEmailInput.focus();
}

function showRegisterForm() {
  loginFormEl.style.display = 'none';
  registerFormEl.style.display = '';
  authBox.classList.add('register-mode');
  authTitle.textContent = '회원가입';
  regEmailInput.focus();
}

loginBtn.addEventListener('click', doLogin);
idInput.addEventListener('keydown', e => { if (e.key === 'Enter') pwInput.focus(); });
pwInput.addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });

registerBtn.addEventListener('click', doRegister);
regEmailInput.addEventListener('keydown', e => { if (e.key === 'Enter') regNicknameInput.focus(); });
regNicknameInput.addEventListener('keydown', e => { if (e.key === 'Enter') regPwInput.focus(); });
regPwInput.addEventListener('keydown', e => { if (e.key === 'Enter') doRegister(); });

document.getElementById('show-register-btn').addEventListener('click', showRegisterForm);
document.getElementById('show-login-btn').addEventListener('click', showLoginForm);
document.getElementById('forgot-btn').addEventListener('click', showForgotForm);
document.getElementById('forgot-back-btn').addEventListener('click', showLoginForm);

// ─── STATE ────────────────────────────────────────────────
let notes = [];              // 목록에 보이는 노트
let trash = [];              // 휴지통 (deleted_at이 있는 노트)
let trashMode = false;       // 사이드바에 휴지통을 보여주는 중인지
const TRASH_DAYS = 30;       // 휴지통에서 이 기간이 지나면 영구 삭제
let currentNoteId = null;
let crepe = null;
let searchQuery = '';
let editorReady = false;
let previewing = null; // 버전 기록 미리 보기 중이면 { noteId } (history.js)
let activeTag = null;
let sortOrder = 'created_desc';
let dirty = false;            // 현재 노트에 아직 저장하지 않은 변경이 있는지
let lastSavedContent = '';
let lastSavedTitle = '';

// ─── DOM ──────────────────────────────────────────────────
const app         = document.getElementById('app');
const loading     = document.getElementById('loading');
const noteList    = document.getElementById('note-list');
const noteCountEl = document.getElementById('note-count');
const titleBar    = document.getElementById('title-bar');
const noteTitle   = document.getElementById('note-title');
const editorWrap  = document.getElementById('editor-wrap');
const emptyEditor = document.getElementById('empty-editor');
const saveLabel   = document.getElementById('save-label');
const charCountEl = document.getElementById('char-count');
const toastEl     = document.getElementById('toast');
const contextMenu = document.getElementById('context-menu');
const hashtagPanel = document.getElementById('hashtag-panel');
const tagListEl   = document.getElementById('tag-list');

let toastTimer;
// action: { label, onClick } — 토스트 안에 '되돌리기' 같은 버튼을 붙임
function showToast(msg, action) {
  toastEl.textContent = msg;
  toastEl.classList.toggle('has-action', !!action);
  if (action) {
    const btn = document.createElement('button');
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', e => {
      e.stopPropagation();
      toastEl.classList.remove('show');
      action.onClick();
    });
    toastEl.append(btn);
  }
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), action ? 6000 : 2200);
}

function setSaveStatus(state) {
  const dot = document.querySelector('#save-status .dot');
  dot.className = 'dot';
  if (state === 'saving')     { dot.classList.add('saving');  saveLabel.textContent = '저장 중...'; }
  else if (state === 'saved') { dot.classList.add('saved');   saveLabel.textContent = '저장 완료'; }
  else if (state === 'pending') { dot.classList.add('pending'); saveLabel.textContent = '기기에 보관 중 · 연결되면 저장'; }
  else                        { dot.classList.add('unsaved'); saveLabel.textContent = '대기 중'; }
}

// <br /> → 줄바꿈으로 치환 (Obsidian 등 순수 마크다운 호환)
function toPlainMarkdown(md) {
  return (md || '').replace(/<br\s*\/?>/gi, '\n');
}

// 에디터 내용(이미지는 잠시 유효한 서명 주소) → 저장용 본문(이미지는 note-image:// 참조)
function editorMarkdown() {
  return toImageRefs(crepe.getMarkdown());
}

function getMarkdown() {
  if (!crepe) return '';
  try { return toPlainMarkdown(editorMarkdown()); } catch { return ''; }
}

function updateCharCount() {
  charCountEl.textContent = `${getMarkdown().length}자`;
}

// ─── KOREAN DATE ──────────────────────────────────────────
function toKST(dateStr) {
  const d = new Date(dateStr);
  return new Date(d.getTime() + (d.getTimezoneOffset() + 540) * 60000);
}

function formatKoreanFull(dateStr) {
  const kr = toKST(dateStr);
  const y = kr.getFullYear();
  const m = String(kr.getMonth() + 1).padStart(2, '0');
  const day = String(kr.getDate()).padStart(2, '0');
  const h = String(kr.getHours()).padStart(2, '0');
  const min = String(kr.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${h}:${min}`;
}

function formatRelative(dateStr) {
  const d = new Date(dateStr);
  const now = new Date();
  const diff = now - d;
  if (diff < 60000) return '방금 전';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}분 전`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}시간 전`;
  return formatKoreanFull(dateStr);
}

// ─── HASHTAG ──────────────────────────────────────────────
function extractTags(content) {
  const matches = (content || '').match(/#[가-힣a-zA-Z0-9_]+/g);
  return matches ? [...new Set(matches)] : [];
}

function collectAllTags() {
  const tagMap = {};
  notes.forEach(n => {
    extractTags(n.content).forEach(tag => {
      tagMap[tag] = (tagMap[tag] || 0) + 1;
    });
  });
  return Object.entries(tagMap).sort((a, b) => b[1] - a[1]);
}

function renderHashtags() {
  const tags = collectAllTags();
  tagListEl.innerHTML = '';
  if (tags.length === 0) {
    tagListEl.innerHTML = '<span style="font-size:0.72rem;color:var(--text-muted);">해시태그가 없습니다</span>';
    return;
  }
  tags.forEach(([tag, count]) => {
    const el = document.createElement('span');
    el.className = 'tag-item' + (activeTag === tag ? ' active' : '');
    el.innerHTML = `${tag} <span class="tag-count">${count}</span>`;
    el.addEventListener('click', () => {
      activeTag = activeTag === tag ? null : tag;
      renderHashtags();
      renderNoteList();
    });
    tagListEl.appendChild(el);
  });
  if (activeTag) {
    const clear = document.createElement('div');
    clear.className = 'tag-clear';
    clear.textContent = '✕ 필터 해제';
    clear.addEventListener('click', () => { activeTag = null; renderHashtags(); renderNoteList(); });
    tagListEl.appendChild(clear);
  }
}

document.getElementById('hashtag-btn').addEventListener('click', () => {
  hashtagPanel.classList.toggle('active');
  if (hashtagPanel.classList.contains('active')) renderHashtags();
});

// ─── SIDEBAR ──────────────────────────────────────────────
function escHtml(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

let ctxNoteId = null;

function renderNoteList() {
  if (trashMode) return renderTrashList();
  noteList.innerHTML = '';
  let filtered = notes.filter(n =>
    !searchQuery ||
    n.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    n.content.toLowerCase().includes(searchQuery.toLowerCase())
  );
  if (activeTag) {
    filtered = filtered.filter(n => extractTags(n.content).includes(activeTag));
  }

  // 정렬 (생성일 기준 또는 제목순)
  filtered.sort((a, b) => {
    if (sortOrder === 'created_desc') return new Date(b.created_at) - new Date(a.created_at);
    if (sortOrder === 'created_asc')  return new Date(a.created_at) - new Date(b.created_at);
    if (sortOrder === 'title_asc')    return (a.title || '').localeCompare(b.title || '', 'ko');
    if (sortOrder === 'title_desc')   return (b.title || '').localeCompare(a.title || '', 'ko');
    return 0;
  });

  filtered.forEach(n => {
    const item = document.createElement('div');
    item.className = 'note-item' + (n.id === currentNoteId ? ' active' : '');

    const preview = (n.content || '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')   // 이미지는 미리보기에서 뺌
      .replace(/<[^>]*>/g, '')
      .replace(/[#*`>_\-\[\]()!~|\\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .substring(0, 60);
    const updatedStr = formatRelative(n.updated_at);
    const createdStr = formatKoreanFull(n.created_at);

    item.innerHTML = `
      <div class="note-item-title">${escHtml(n.title || '제목 없음')}</div>
      <div class="note-item-meta">수정: ${updatedStr}<br>생성: ${createdStr}</div>
      <div class="note-item-preview">${escHtml(preview) || '내용 없음'}</div>
      <button class="delete-btn" title="휴지통으로">✕</button>
    `;

    item.addEventListener('click', e => {
      if (e.target.closest('.delete-btn')) return;
      selectNote(n.id);
    });
    item.querySelector('.delete-btn').addEventListener('click', e => {
      e.stopPropagation();
      removeNote(n.id);
    });
    item.addEventListener('contextmenu', e => {
      e.preventDefault();
      ctxNoteId = n.id;
      contextMenu.style.display = 'block';
      contextMenu.style.left = e.clientX + 'px';
      contextMenu.style.top = e.clientY + 'px';
    });

    noteList.appendChild(item);
  });

  noteCountEl.textContent = `${notes.length}개의 노트`;
  updateTrashButton();
}

// ─── TRASH ────────────────────────────────────────────────
const trashBtn = document.getElementById('trash-btn');

function updateTrashButton() {
  trashBtn.textContent = trashMode ? '← 노트' : (trash.length ? `휴지통 ${trash.length}` : '휴지통');
  trashBtn.classList.toggle('active', trashMode);
}

function daysLeft(n) {
  const left = TRASH_DAYS - Math.floor((Date.now() - new Date(n.deleted_at)) / 86400000);
  return Math.max(left, 0);
}

function renderTrashList() {
  noteList.innerHTML = '';
  const bar = document.createElement('div');
  bar.className = 'trash-bar';
  bar.innerHTML = `
    <span>지운 노트는 ${TRASH_DAYS}일 뒤 완전히 삭제돼요.</span>
    <button class="trash-empty-btn" ${trash.length ? '' : 'disabled'}>비우기</button>
  `;
  bar.querySelector('.trash-empty-btn').addEventListener('click', emptyTrash);
  noteList.appendChild(bar);

  const q = searchQuery.toLowerCase();
  const items = trash
    .filter(n => !q || (n.title || '').toLowerCase().includes(q) || (n.content || '').toLowerCase().includes(q))
    .sort((a, b) => new Date(b.deleted_at) - new Date(a.deleted_at));

  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'trash-empty';
    empty.textContent = '휴지통이 비어 있어요.';
    noteList.appendChild(empty);
  }
  items.forEach(n => {
    const item = document.createElement('div');
    item.className = 'note-item trash-item';
    item.innerHTML = `
      <div class="note-item-title">${escHtml(n.title || '제목 없음')}</div>
      <div class="note-item-meta">삭제: ${formatRelative(n.deleted_at)} · ${daysLeft(n)}일 남음</div>
      <div class="trash-actions">
        <button class="trash-restore">복원</button>
        <button class="trash-purge">영구 삭제</button>
      </div>
    `;
    item.querySelector('.trash-restore').addEventListener('click', () => restoreNote(n.id));
    item.querySelector('.trash-purge').addEventListener('click', () => {
      if (confirm(`'${n.title || '제목 없음'}' 노트를 완전히 삭제할까요?\n노트 속 이미지도 함께 지워지며 되돌릴 수 없어요.`)) purgeNotes([n.id]);
    });
    noteList.appendChild(item);
  });
  noteCountEl.textContent = `휴지통 ${trash.length}개`;
  updateTrashButton();
}

trashBtn.addEventListener('click', () => {
  trashMode = !trashMode;
  renderNoteList();
});

// ─── CONTEXT MENU ─────────────────────────────────────────
document.addEventListener('click', () => { contextMenu.style.display = 'none'; });

// 파일 이름에 쓸 수 없는 글자를 바꿈
function safeFileName(name) {
  return (name || '제목 없음').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 100) || '제목 없음';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  // 문서에 붙여서 눌러야 비동기 작업 뒤에도 브라우저가 파일 이름을 지킴
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// 이미지가 없으면 .md 하나, 있으면 .md + images/ 폴더를 묶은 .zip으로 내려받음
async function exportNote(note) {
  const base = safeFileName(note.title);
  const md = toPlainMarkdown(note.content || '');
  try {
    const { markdown, images, failed } = await (md.includes('note-image://')
      ? (showToast('이미지를 모으는 중…'), prepareExport(md))
      : Promise.resolve({ markdown: md, images: [], failed: 0 }));
    if (!images.length) {
      downloadBlob(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
    } else {
      const zip = makeZip([{ name: `${base}.md`, data: new TextEncoder().encode(markdown) }, ...images]);
      downloadBlob(new Blob([zip], { type: 'application/zip' }), `${base}.zip`);
    }
    showToast(failed ? `내보냈어요. 이미지 ${failed}개는 받지 못했어요.`
      : images.length ? `이미지 ${images.length}개와 함께 zip으로 내보냈어요!` : '마크다운을 내보냈어요!');
  } catch (e) {
    console.error(e);
    showToast('내보내기 오류: ' + e.message);
  }
}

document.getElementById('ctx-export').addEventListener('click', () => {
  if (ctxNoteId === currentNoteId) syncFromEditor();
  const note = notes.find(n => n.id === ctxNoteId);
  if (note) exportNote(note);
});

document.getElementById('ctx-delete').addEventListener('click', () => {
  if (ctxNoteId) removeNote(ctxNoteId);
});

// ─── SIDEBAR TOGGLE ───────────────────────────────────────
document.getElementById('sidebar-toggle').addEventListener('click', () => {
  app.classList.toggle('sidebar-collapsed');
});

// ─── MOBILE HAMBURGER ─────────────────────────────────────
const mobileHamburger = document.getElementById('mobile-hamburger');
const mobileHamburgerIcon = document.getElementById('mobile-hamburger-icon');

function isMobileView() {
  return window.innerWidth <= 768;
}

function updateMobileHamburgerIcon() {
  const isEditor = app.classList.contains('mobile-editor');
  if (isEditor) {
    // 에디터 모드 → 목록 아이콘 (햄버거)
    mobileHamburgerIcon.innerHTML = '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>';
  } else {
    // 목록 모드 → 연필 아이콘
    mobileHamburgerIcon.innerHTML = '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/>';
  }
}

mobileHamburger.addEventListener('click', () => {
  if (!isMobileView()) return;
  app.classList.toggle('mobile-editor');
  updateMobileHamburgerIcon();
});

// 모바일에서 노트 선택시 자동으로 에디터로 전환
const origSelectNote = selectNote;
selectNote = function(id) {
  origSelectNote(id);
  if (isMobileView()) {
    app.classList.add('mobile-editor');
    updateMobileHamburgerIcon();
  }
};

// 화면 크기 변경 시 모바일 클래스 정리
window.addEventListener('resize', () => {
  if (!isMobileView()) {
    app.classList.remove('mobile-editor');
  }
  updateMobileHamburgerIcon();
});

// ─── FOCUS MODE ───────────────────────────────────────────
document.getElementById('focus-btn').addEventListener('click', () => {
  if (app.classList.contains('focus-mode')) {
    app.classList.remove('focus-mode');
    document.getElementById('focus-btn').textContent = '집중 켬';
    showToast('집중 모드 해제');
  } else {
    app.classList.add('focus-mode');
    document.getElementById('focus-btn').textContent = '집중 끔';
    showToast('집중 모드 · Esc로 해제');
  }
});

// ─── EDITOR ───────────────────────────────────────────────
function setupEditorExtras(editor) {
  editor
    .config(ctx => {
      // 번호 목록 모양 (Crepe 기본 그리기 함수를 감싸서 번호 목록만 바꿈)
      const prev = ctx.get(listItemBlockConfig.key);
      ctx.set(listItemBlockConfig.key, {
        ...prev,
        renderLabel: props => (props.listType === 'ordered' && props.checked == null)
          ? orderedMarker(props.label, props.depth)
          : prev.renderLabel(props),
      });
    })
    .use(emojiInputRule)
    .use(linkInputRule);
}

// :이름: → 이모지 문자 (예: :smile: → 😄). 이미지가 아닌 기기 기본 이모지라 외부 요청이 없음
const emojiInputRule = $inputRule(() => new InputRule(/:([a-z0-9_+-]+):$/, (state, match, start, end) => {
  const emoji = getEmoji(match[1]);
  if (!emoji) return null;
  return state.tr.insertText(emoji, start, end);
}));

// [글자](주소) 를 치면 바로 링크로 (닫는 괄호를 칠 때)
const linkInputRule = $inputRule(() => new InputRule(/\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)$/, (state, match, start, end) => {
  const link = state.schema.marks.link;
  if (!link) return null;
  const [, text, href] = match;
  return state.tr
    .replaceWith(start, end, state.schema.text(text, [link.create({ href })]))
    .removeStoredMark(link);
}));

async function initEditor() {
  crepe = new Crepe({
    root: document.getElementById('milkdown-editor'),
    defaultValue: '',
    features: { placeholder: false }, // 빈 줄의 'Please enter...' 안내 문구 대신 굵은 커서만 보여 줌
    featureConfigs: {
      // 편집기 자체의 회색 가상 커서는 끄고, 직접 그리는 굵은 커서(#custom-caret)만 보여 줌
      cursor: { virtual: false },
      'link-tooltip': {
        inputPlaceholder: '링크 붙여넣기',
        onCopyLink: () => showToast('링크를 복사했어요.'),
      },
      'block-edit': {
        textGroup: {
          label: '텍스트',
          text: { label: '본문' },
          h1: { label: '제목 1' },
          h2: { label: '제목 2' },
          h3: { label: '제목 3' },
          h4: { label: '제목 4' },
          h5: { label: '제목 5' },
          h6: { label: '제목 6' },
          quote: { label: '인용문' },
          divider: { label: '구분선' },
        },
        listGroup: {
          label: '목록',
          bulletList: { label: '글머리 기호' },
          orderedList: { label: '번호 목록' },
          taskList: { label: '할 일 목록' },
        },
        advancedGroup: {
          label: '고급',
          image: { label: '이미지' },
          codeBlock: { label: '코드 블록' },
          table: { label: '표' },
          math: { label: '수식' },
        },
      },
      // 이미지 버튼·붙여넣기·끌어다 놓기 모두 여기로 올라감 (기본값은 새로고침하면 사라지는 blob: 주소)
      'image-block': {
        // Crepe 설정 이름은 block…/inline… 접두사가 붙어야 적용됨
        blockUploadButton: '이미지 올리기',
        blockConfirmButton: '확인',
        blockUploadPlaceholderText: '또는 이미지 주소 붙여넣기',
        blockCaptionPlaceholderText: '이미지 설명',
        inlineUploadButton: '올리기',
        inlineConfirmButton: '확인',
        inlineUploadPlaceholderText: '또는 이미지 주소 붙여넣기',
        onUpload: async (file) => {
          showToast('이미지를 올리는 중…');
          try {
            const url = await uploadImage(file);
            showToast('이미지를 올렸어요.');
            return url;
          } catch (e) {
            console.error(e);
            showToast(e.message);
            throw e;
          }
        },
      },
    },
  });

  setupEditorExtras(crepe.editor);
  await crepe.create();
  editorReady = true;
  document.querySelector('#milkdown-editor .ProseMirror')?.setAttribute('spellcheck', 'false');

  // TOC: 에디터 스크롤 시 활성 헤딩 업데이트
  document.getElementById('milkdown-editor').addEventListener('scroll', () => {
    updateTocActive();
  }, { passive: true });

  // ─── Heading / Blockquote Backspace Fix ───
  crepe.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dom.addEventListener('keydown', (e) => {
      if (e.key !== 'Backspace') return;
      // CodeMirror 코드 블록 내부는 건드리지 않음
      if (e.target && e.target.closest && e.target.closest('.cm-editor')) return;
      const { state } = view;
      const { $from, empty } = state.selection;
      if (!empty || $from.parentOffset !== 0) return;

      // Fix 1: heading → paragraph 직변환
      if ($from.parent.type.name === 'heading') {
        const pos = $from.before();
        const tr = state.tr.setNodeMarkup(pos, state.schema.nodes.paragraph);
        view.dispatch(tr);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }

      // Fix 2: blockquote 첫 단락 맨 앞 → blockquote 해제
      if ($from.depth >= 2 && $from.node(-1).type.name === 'blockquote') {
        const bqNode = $from.node(-1);
        const bqPos = $from.before(-1);
        const firstChild = bqNode.firstChild;
        if (!firstChild) return;
        let tr = state.tr;
        if (bqNode.childCount === 1) {
          // 자식이 하나면 blockquote 전체를 해당 노드로 대체
          tr = tr.replaceWith(bqPos, bqPos + bqNode.nodeSize, firstChild);
        } else {
          // 자식이 여럿이면 첫 번째만 blockquote 밖으로 꺼냄
          tr = tr.delete(bqPos + 1, bqPos + 1 + firstChild.nodeSize);
          tr = tr.insert(bqPos, state.schema.nodes.paragraph.create(null, firstChild.content));
        }
        view.dispatch(tr);
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
  });

  crepe.on((listener) => {
    listener.markdownUpdated(() => {
      if (!currentNoteId || previewing) return; // 기록 미리 보기 중에는 노트에 반영하지 않음
      // 알림이 0.2초 늦게 오므로 그사이 에디터가 바뀌었을 수 있음 → 지금 에디터 내용을 읽음
      let md;
      try { md = editorMarkdown(); } catch { return; }
      const note = notes.find(n => n.id === currentNoteId);
      if (note) note.content = md;
      updateCharCount();
      scheduleHighlight();
      scheduleGrips();
      scheduleToc();
      if (md !== lastSavedContent) {
        debounceSave();
      }
    });
  });
}

let hlTimer = null;
function scheduleHighlight() {
  clearTimeout(hlTimer);
  hlTimer = setTimeout(() => {
    applyHashtagHighlight();
  }, 300);
}

// ─── IMAGE RESIZE GRIP ──────────────────────────────────
function setupImageResizeGrips() {
  const editorEl = document.querySelector('#milkdown-editor .ProseMirror');
  if (!editorEl) return;

  // 모든 이미지에 referrerpolicy 추가 (핫링크 차단 우회)
  editorEl.querySelectorAll('img:not([referrerpolicy])').forEach(img => {
    img.setAttribute('referrerpolicy', 'no-referrer');
  });

  editorEl.querySelectorAll('.milkdown-image-block > .image-wrapper').forEach(wrapper => {
    if (wrapper.querySelector('.img-resize-grip')) return;
    const img = wrapper.querySelector('img');
    if (!img) return;
    const grip = document.createElement('div');
    grip.className = 'img-resize-grip';
    wrapper.style.position = 'relative';
    wrapper.appendChild(grip);

    let startX, startY, startW, startH;
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      startX = e.clientX;
      startY = e.clientY;
      startW = img.offsetWidth;
      startH = img.offsetHeight;
      const ratio = startW / startH;

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const newW = Math.max(80, startW + dx);
        img.style.width = newW + 'px';
        img.style.height = (newW / ratio) + 'px';
      };
      const onUp = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    });
  });
}

let gripTimer = null;
function scheduleGrips() {
  clearTimeout(gripTimer);
  gripTimer = setTimeout(setupImageResizeGrips, 500);
}

// ─── TOC OVERLAY ────────────────────────────────────────
let tocTimer = null;
function scheduleToc() {
  clearTimeout(tocTimer);
  tocTimer = setTimeout(buildToc, 400);
}

function buildToc() {
  const toc = document.getElementById('toc-overlay');
  const editorEl = document.querySelector('#milkdown-editor .ProseMirror');
  if (!toc || !editorEl) return;

  const headings = editorEl.querySelectorAll('h1, h2, h3, h4, h5, h6');
  if (headings.length === 0) { toc.innerHTML = ''; return; }

  let html = '';
  headings.forEach((h, i) => {
    const level = parseInt(h.tagName[1]);
    const text = h.textContent.trim();
    if (!text) return;
    html += `<div class="toc-item" data-level="${level}" data-toc-idx="${i}">${escHtml(text)}</div>`;
  });
  toc.innerHTML = html;

  // 클릭 시 해당 헤딩으로 스크롤
  toc.querySelectorAll('.toc-item').forEach(item => {
    item.addEventListener('click', () => {
      const idx = parseInt(item.dataset.tocIdx);
      const target = editorEl.querySelectorAll('h1, h2, h3, h4, h5, h6')[idx];
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  });

  // 현재 보이는 헤딩 하이라이트
  updateTocActive();
}

function updateTocActive() {
  const toc = document.getElementById('toc-overlay');
  const scrollEl = document.getElementById('milkdown-editor');
  const editorEl = document.querySelector('#milkdown-editor .ProseMirror');
  if (!toc || !scrollEl || !editorEl) return;

  const headings = editorEl.querySelectorAll('h1, h2, h3, h4, h5, h6');
  const scrollTop = scrollEl.scrollTop;
  const offset = scrollEl.getBoundingClientRect().top + 80;
  let activeIdx = -1;

  headings.forEach((h, i) => {
    const rect = h.getBoundingClientRect();
    if (rect.top <= offset) activeIdx = i;
  });

  toc.querySelectorAll('.toc-item').forEach(item => {
    const idx = parseInt(item.dataset.tocIdx);
    item.classList.toggle('active', idx === activeIdx);
  });
}

function applyHashtagHighlight() {
  if (!CSS.highlights) return;
  const editorEl = document.querySelector('#milkdown-editor .ProseMirror');
  if (!editorEl) return;
  const ranges = [];
  const walker = document.createTreeWalker(editorEl, NodeFilter.SHOW_TEXT, null);
  const re = /#[가-힣a-zA-Z0-9_]+/g;
  let node;
  while ((node = walker.nextNode())) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(node.textContent)) !== null) {
      const r = new Range();
      r.setStart(node, m.index);
      r.setEnd(node, m.index + m[0].length);
      ranges.push(r);
    }
  }
  if (ranges.length > 0) {
    CSS.highlights.set('editor-hashtag', new Highlight(...ranges));
  } else {
    CSS.highlights.delete('editor-hashtag');
  }
}

// ─── AUTO SAVE ────────────────────────────────────────────
let saveTimer = null;

function debounceSave() {
  dirty = true;
  setSaveStatus('unsaved');
  schedulePending();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; saveCurrentNote(); }, 1000);
}

// 에디터의 최신 내용을 현재 노트에 반영.
// Milkdown의 변경 알림(markdownUpdated)은 입력 후 조금 늦게 오므로, 노트를 바꾸거나 페이지를 떠나기 직전에는 직접 읽는다.
function syncFromEditor() {
  if (!currentNoteId || !crepe || !editorReady || previewing) return;
  const note = notes.find(n => n.id === currentNoteId);
  if (!note) return;
  let md;
  try { md = editorMarkdown(); } catch { return; }
  if (md !== lastSavedContent) { note.content = md; dirty = true; }
}

// 노트별로 저장 요청은 한 번에 하나씩: 겹쳐 보내면 앞 요청이 바꾼 수정 시각 때문에 뒤 요청이 충돌로 오인됨
const savesInFlight = new Set();   // 저장 중인 노트 id
const resaveQueued = new Set();    // 저장 중에 또 바뀌어서, 끝나면 한 번 더 저장할 노트 id
const conflictPending = new Set(); // 충돌 창에서 고르기를 기다리는 노트 id

async function saveCurrentNote({ keepalive = false } = {}) {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  if (!note) return;
  // 페이지를 떠나는 중이면 기다릴 수 없으므로 바로 보냄 (앞 요청이 성공한다고 보고 그 시각을 기준으로)
  if (conflictPending.has(note.id)) return; // 충돌 창에서 고를 때까지 저장하지 않음
  if (savesInFlight.has(note.id) && !keepalive) { resaveQueued.add(note.id); return; }
  dirty = false; // 저장 중에 다시 편집하면 debounceSave가 true로 되돌림
  await saveNote(note, { keepalive });
}

async function saveNote(note, { keepalive = false } = {}) {
  const title = note.title;
  const content = note.content;
  const expected = note.updated_at;          // 마지막으로 알고 있던 서버의 수정 시각
  const stamp = new Date().toISOString();
  // 서버가 마지막으로 확인해 준 시각 (떠날 때 임시 보관에 씀). updated_at은 아래에서 미리 바꿔 두므로 따로 기억
  if (note._confirmed === undefined) note._confirmed = expected;
  note.updated_at = stamp;                   // 다음 저장은 이 시각을 기준으로 확인
  savesInFlight.add(note.id);
  if (currentNoteId === note.id) setSaveStatus('saving');
  try {
    const updated = await patchNote(note.id, { title, content, updated_at: stamp }, {
      keepalive: keepalive && new Blob([title || '', content || '']).size < 60000,
      expectedUpdatedAt: expected,
    });
    if (note.updated_at === stamp) note.updated_at = updated.updated_at;
    note._confirmed = updated.updated_at;
    settlePending(note, title, content);
    // 저장을 기다리는 동안 다른 노트로 옮겼다면, 지금 열린 노트의 저장 상태는 건드리지 않음
    if (currentNoteId === note.id) {
      lastSavedContent = content || '';
      lastSavedTitle = title || '';
      setSaveStatus(dirty ? 'unsaved' : 'saved');
    }
    renderNoteList();
    if (hashtagPanel.classList.contains('active')) renderHashtags();
    if (saveFailing) { saveFailing = false; retryPending(); } // 연결이 돌아왔으면 다른 노트도 저장
  } catch(e) {
    if (note.updated_at === stamp) note.updated_at = expected;
    if (e instanceof NoteConflictError) {
      resaveQueued.delete(note.id);
      conflictPending.add(note.id);
      resolveConflict(note, { title, content }, e.server, { fromEditor: true });
    } else {
      console.error(e);
      writePending(note); // 보낸 내용이 기기에 남아 있게 함 → 연결되면 다시 저장
      if (currentNoteId === note.id) { dirty = true; setSaveStatus('pending'); }
      saveFailed(e);
    }
  } finally {
    savesInFlight.delete(note.id);
    if (resaveQueued.delete(note.id) && notes.includes(note)) {
      if (currentNoteId === note.id) dirty = false;
      saveNote(note);
    }
  }
}

// ─── 저장 충돌: 남길 쪽 카드를 고르는 창 ───────────────────
// 다른 기기에서 먼저 바뀌었거나(changed), 휴지통으로 옮겼거나(trashed), 지운(deleted) 노트를 저장하려 할 때
const conflictDialog = document.getElementById('conflict-dialog');
const conflictTitle  = document.getElementById('conflict-title');
const conflictMine   = document.getElementById('conflict-mine');
const conflictTheirs = document.getElementById('conflict-theirs');
const conflictBoth   = document.getElementById('conflict-both');
const conflictError  = document.getElementById('conflict-error');
let conflictQueue = Promise.resolve(); // 여러 노트가 충돌하면 하나씩 차례로 물어봄

// 반드시 하나를 골라야 함 (Esc로 닫으면 어느 쪽도 저장되지 않은 채 남으므로)
conflictDialog.addEventListener('cancel', e => e.preventDefault());

function resolveConflict(note, mine, server, opts = {}) {
  conflictPending.add(note.id);
  conflictQueue = conflictQueue
    .then(() => runConflict(note, mine, server, opts))
    .catch(e => console.error(e))
    .finally(() => conflictPending.delete(note.id));
  return conflictQueue;
}

const fillCard = (card, { snippet, meta, gone = false }) => {
  card.classList.toggle('gone', gone);
  card.querySelector('.conflict-snippet').textContent = snippet;
  card.querySelector('.conflict-meta').textContent = meta;
};

async function runConflict(note, mine, server, { fromEditor = false } = {}) {
  // 화면에 열려 있는 노트면 에디터의 최신 내용이 '이 기기' 쪽
  if (fromEditor && currentNoteId === note.id) {
    syncFromEditor();
    clearTimeout(saveTimer); saveTimer = null;
    mine = { title: note.title, content: note.content };
  }
  // 앞서 보낸 저장이 실제로는 반영됐는데 응답만 못 받은 경우 — 내용이 같으면 충돌이 아님
  if (server && !server.deleted_at && server.title === mine.title && server.content === mine.content) {
    note.updated_at = server.updated_at;
    if (currentNoteId === note.id) { lastSavedContent = mine.content || ''; lastSavedTitle = mine.title || ''; dirty = false; setSaveStatus('saved'); }
    clearPending(note.id);
    return;
  }

  const state = !server ? 'deleted' : server.deleted_at ? 'trashed' : 'changed';
  const snip = diffSnippets(mine.content, server?.content || '');
  conflictTitle.textContent = {
    changed: '다른 기기에서도 수정됐어요',
    trashed: '다른 기기에서 휴지통으로 옮겼어요',
    deleted: '다른 기기에서 삭제했어요',
  }[state];
  fillCard(conflictMine, { snippet: snip.mine, meta: `지금 · ${plainText(mine.content).length}자` });
  fillCard(conflictTheirs, state === 'changed'
    ? { snippet: snip.theirs, meta: `${shortStamp(new Date(server.updated_at))} · ${plainText(server.content).length}자` }
    : { snippet: state === 'trashed' ? '🗑' : '✕', meta: server ? shortStamp(new Date(server.deleted_at)) : '', gone: true });
  conflictBoth.hidden = state === 'deleted';
  conflictError.textContent = '';
  [conflictMine, conflictTheirs, conflictBoth].forEach(b => { b.disabled = false; });
  if (currentNoteId === note.id) setSaveStatus('unsaved'); // 고를 때까지는 저장되지 않은 상태
  conflictDialog.showModal();
  conflictMine.focus();

  // 고를 때까지 기다림. 실패하면 창을 그대로 두고 다시 고르게 함
  while (true) {
    const choice = await new Promise(resolve => {
      const pick = c => () => resolve(c);
      conflictMine.onclick = pick('mine');
      conflictTheirs.onclick = pick('theirs');
      conflictBoth.onclick = pick('both');
    });
    [conflictMine, conflictTheirs, conflictBoth].forEach(b => { b.disabled = true; });
    try {
      if (choice === 'mine') await keepMine(note, mine, server);
      else if (choice === 'theirs') await keepTheirs(note, mine, server, state);
      else await keepBoth(note, mine, server, state);
      break;
    } catch (e) {
      console.error(e);
      conflictError.textContent = e.message;
      [conflictMine, conflictTheirs, conflictBoth].forEach(b => { b.disabled = false; });
    }
  }
  conflictDialog.close();
  clearPending(note.id);
  renderNoteList();
  if (hashtagPanel.classList.contains('active')) renderHashtags();
}

// 로컬 목록에서 노트를 바꿔 끼움 (없으면 맨 앞에 추가)
function putNote(row, replaceId = row.id) {
  row._confirmed = row.updated_at;
  trash = trash.filter(n => n.id !== replaceId && n.id !== row.id);
  const i = notes.findIndex(n => n.id === replaceId);
  if (i >= 0) notes[i] = row; else notes.unshift(row);
}

// 지금 에디터 내용이 이미 저장된 상태로 표시
function markSaved(id, title, content) {
  if (currentNoteId !== id) return;
  lastSavedTitle = title || '';
  lastSavedContent = content || '';
  dirty = false;
  syncFromEditor(); // 고르는 사이 바뀐 게 있으면 다시 저장 대상
  if (dirty) debounceSave(); else setSaveStatus('saved');
}

// 이 기기 내용으로 저장 (휴지통에 있었으면 꺼내고, 지워졌으면 새 노트로)
async function writeMine(id, mine, exists) {
  const now = new Date().toISOString();
  const row = exists
    ? await patchNote(id, { title: mine.title, content: mine.content, deleted_at: null, updated_at: now })
    : await createNoteDB({ user_email: currentUserEmail(), title: mine.title, content: mine.content, updated_at: now });
  if (!row) throw new Error('저장하지 못했어요.');
  return row;
}

// 충돌 창에서 고르면 한쪽 내용이 사라지므로, 고르기 직전에 버린 쪽을 버전 기록에 남김 (실패해도 고르기는 진행)
async function keepAsVersion(noteId, side) {
  try { await addVersion(noteId, side); }
  catch (e) { if (!versionsMissing(e)) console.error('버전 기록 실패', e); }
}

async function keepMine(note, mine, server) {
  const oldId = note.id;
  if (server) await keepAsVersion(oldId, server); // 다른 기기 내용
  const row = await writeMine(oldId, mine, !!server);
  Object.assign(note, row);                       // 지워졌던 노트면 새 id를 받음
  if (currentNoteId === oldId) currentNoteId = row.id;
  putNote(note, oldId);
  markSaved(row.id, row.title, row.content);
  showToast('이 기기 내용으로 저장했어요.');
}

async function keepTheirs(note, mine, server, state) {
  if (server) await keepAsVersion(note.id, mine); // 이 기기 내용
  if (state === 'changed') {
    Object.assign(note, server);
    putNote(note);
    if (currentNoteId === note.id) await showNoteInEditor(note.id);
  } else {
    notes = notes.filter(n => n.id !== note.id);
    if (state === 'trashed') trash = [server, ...trash.filter(n => n.id !== server.id)];
    if (currentNoteId === note.id) closeEditor();
  }
  // 실수로 눌렀을 때를 위해 이 기기 내용으로 되돌릴 수 있게 함
  showToast('다른 기기 내용을 남겼어요.', { label: '되돌리기', onClick: async () => {
    try {
      const row = await writeMine(note.id, mine, !!server);
      putNote(row, note.id);
      await selectNote(row.id);
      renderNoteList();
      showToast('이 기기 내용으로 되돌렸어요.');
    } catch (e) { showToast('되돌리기 오류: ' + e.message); }
  } });
}

async function keepBoth(note, mine, server, state) {
  const copy = await createNoteDB({
    user_email: currentUserEmail(),
    title: conflictCopyTitle(mine.title, new Date(), navigator.userAgent),
    content: mine.content || '',
    updated_at: new Date().toISOString(),
  });
  if (!copy) throw new Error('사본을 만들지 못했어요.');
  if (state === 'trashed') { notes = notes.filter(n => n.id !== note.id); trash = [server, ...trash.filter(n => n.id !== server.id)]; }
  else { Object.assign(note, server); putNote(note); }
  notes.unshift(copy);
  if (currentNoteId === note.id) {
    // 에디터에 보이는 내용(이 기기 쪽)은 그대로 두고 사본 노트로 이어서 씀
    currentNoteId = copy.id;
    noteTitle.value = copy.title;
    markSaved(copy.id, copy.title, copy.content);
  }
  showToast('사본을 만들었어요.');
}

// 열려 있는 노트를 서버 내용으로 다시 그림 (지금 에디터 내용은 버림)
async function showNoteInEditor(id) {
  dirty = false;
  clearTimeout(saveTimer); saveTimer = null;
  try { lastSavedContent = editorMarkdown(); } catch {}
  await selectNote(id);
}

// ─── 저장하지 못한 내용 기기에 보관 ───────────────────────
// 입력할 때마다 바뀐 노트를 노트별로 기기(localStorage)에 남겨 둠. 서버에 저장되면 지움.
// 인터넷이 끊겨 저장에 실패해도 남아 있다가, 연결되면(또는 다음에 열 때) 다시 저장함.
// 그사이 다른 기기에서 바뀌었으면 충돌 창으로 물어봄.
const PENDING_PREFIX = 'md_pending:';
const OLD_DRAFT_KEY = 'md_unsaved_draft'; // 예전 방식(노트 하나만 보관)
const pendingKey = id => PENDING_PREFIX + id;
function readPending(id) { try { return JSON.parse(localStorage.getItem(pendingKey(id))); } catch { return null; } }
function readAllPending() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(PENDING_PREFIX)) continue;
    try { const d = JSON.parse(localStorage.getItem(k)); if (d?.id) out.push(d); else localStorage.removeItem(k); } catch { localStorage.removeItem(k); }
  }
  return out;
}
function myPending() { const me = currentUserId(); return me ? readAllPending().filter(d => d.user === me) : []; }
function clearPending(id) { localStorage.removeItem(pendingKey(id)); }
function writePending(note) {
  if (!currentUserId()) return; // 이미 로그아웃된 뒤라면 앞서 남긴 보관본을 덮어쓰지 않음
  try {
    localStorage.setItem(pendingKey(note.id), JSON.stringify({
      user: currentUserId(), id: note.id, title: note.title, content: note.content,
      expected: note._confirmed ?? note.updated_at, // 서버가 마지막으로 확인해 준 수정 시각
    }));
  } catch {} // 저장 공간이 꽉 찬 경우 등
}
// 저장 성공: 보낸 뒤로 더 고치지 않았으면 보관본을 지우고, 더 고쳤으면 새 기준 시각으로 다시 보관
function settlePending(note, title, content) {
  if (note.title === title && note.content === content) clearPending(note.id);
  else if (readPending(note.id)) writePending(note);
}

let pendingTimer = null;
function schedulePending() {
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(stashCurrent, 300);
}
// 열려 있는 노트에 저장 안 된 변경이 있으면 지금 바로 기기에 보관
function stashCurrent() {
  clearTimeout(pendingTimer); pendingTimer = null;
  const note = currentNoteId && notes.find(n => n.id === currentNoteId);
  if (note && (dirty || note.content !== lastSavedContent || note.title !== lastSavedTitle)) writePending(note);
}

// 저장이 네트워크 문제로 실패: 조금 뒤 다시 시도 (알림은 1분에 한 번만)
let saveFailing = false, retryTimer = null, lastFailToast = 0;
function saveFailed(e) {
  saveFailing = true;
  if (Date.now() - lastFailToast > 60000) {
    lastFailToast = Date.now();
    showToast(navigator.onLine ? '저장 오류: ' + e.message + ' (기기에 보관했다가 다시 저장해요)' : '인터넷 연결이 없어요. 쓴 내용은 기기에 보관했다가 연결되면 저장해요.');
  }
  if (!retryTimer) retryTimer = setTimeout(() => { retryTimer = null; retryPending(); }, 15000);
}

// 기기에 보관된 노트를 다시 저장 (연결이 돌아왔을 때, 화면으로 돌아왔을 때, 주기적으로)
function retryPending() {
  if (!currentUserId() || !app.classList.contains('active')) return;
  const items = myPending();
  if (!items.length) return;
  syncFromEditor();
  for (const d of items) {
    if (savesInFlight.has(d.id) || conflictPending.has(d.id)) continue;
    if (d.id === currentNoteId) { clearTimeout(saveTimer); saveTimer = null; saveCurrentNote(); continue; }
    const note = notes.find(n => n.id === d.id);
    if (note) saveNote(note);
  }
}
window.addEventListener('online', () => { retryPending(); sendPrefs(); });

// 앱을 열 때: 보관된 노트를 서버와 비교해 저장하거나 충돌이면 물어봄
async function recoverPending(all) {
  try { // 예전 방식 보관본을 새 방식으로 옮김
    const old = JSON.parse(localStorage.getItem(OLD_DRAFT_KEY));
    if (old?.id && !readPending(old.id)) localStorage.setItem(pendingKey(old.id), JSON.stringify(old));
  } catch {}
  localStorage.removeItem(OLD_DRAFT_KEY);

  for (const d of readAllPending()) {
    if (d.user !== currentUserId()) { clearPending(d.id); continue; }
    const server = all.find(n => n.id === d.id) || null;
    if (server && !server.deleted_at && server.title === d.title && server.content === d.content) { clearPending(d.id); continue; }
    const mine = { title: d.title, content: d.content };
    // 그사이 서버가 그대로면 저장 요청이 닿지 않은 것 → 조용히 저장 (실패하면 보관한 채로 다시 시도)
    if (server && !server.deleted_at && sameTime(server.updated_at, d.expected)) {
      const note = notes.find(n => n.id === d.id);
      if (note) { Object.assign(note, mine); await saveNote(note); }
      continue;
    }
    const note = notes.find(n => n.id === d.id) || { ...(server || {}), id: d.id, title: d.title, content: d.content };
    await resolveConflict(note, mine, server);
  }
  renderNoteList();
}

// 저장하지 않은 변경이 있으면 지금 바로 저장 (탭을 닫거나 다른 탭·앱으로 넘어갈 때)
function flushSave() {
  syncFromEditor();
  if (!dirty) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  stashCurrent();
  saveCurrentNote({ keepalive: true });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
// 다른 기기에서 이 세션을 끊어 강제 로그아웃될 때: 쓰던 내용을 백업해 두고 다시 로그인하면 복구
onSessionEnd(() => {
  try { syncFromEditor(); stashCurrent(); } catch {}
});
window.addEventListener('pagehide', flushSave);

// ─── NOTE ACTIONS ─────────────────────────────────────────
async function addNote() {
  try {
    const note = await createNoteDB({
      user_email: currentUserEmail(),
      title: '제목 없음',
      content: '',
      updated_at: new Date().toISOString(),
    });
    notes.unshift(note);
    await selectNote(note.id);
    renderNoteList();
    noteTitle.focus();
    noteTitle.select();
    showToast('새 노트를 만들었어요!');
  } catch(e) {
    console.error(e);
    showToast('오류: ' + e.message);
  }
}

// 노트를 여는 순서 번호 — 이미지 주소를 받는 동안 다른 노트를 누르면 앞의 요청은 버림
let selectSeq = 0;

async function selectNote(id) {
  const seq = ++selectSeq;
  const target = notes.find(n => n.id === id);
  if (!target) return;
  // 본문 이미지의 서명 주소를 미리 받아 둠 (이 동안 에디터·상태는 그대로)
  try {
    await toDisplayMarkdown(target.content || '');
  } catch (e) {
    console.error(e);
    showToast(e.message);
  }
  if (seq !== selectSeq) return;

  // 열려 있던 노트에 저장하지 않은 변경이 있을 때만 저장
  syncFromEditor();
  stashCurrent();
  clearTimeout(saveTimer);
  saveTimer = null;
  if (dirty) saveCurrentNote();
  endPreview({ redraw: false });

  currentNoteId = id;
  const note = notes.find(n => n.id === id);
  if (!note) return;

  titleBar.style.display = 'flex';
  editorWrap.style.display = 'flex';
  emptyEditor.style.display = 'none';
  noteTitle.value = note.title;

  lastSavedContent = note.content || '';
  if (crepe && editorReady) {
    // 기다리는 동안 내용이 바뀌었을 수 있으므로 최신 본문에 받아 둔 주소를 적용
    crepe.editor.action(replaceAll(toCachedDisplayMarkdown(note.content || '')));
    // 에디터가 마크다운을 다시 써 내면 저장된 원문과 표기가 조금 다를 수 있다.
    // 그 결과를 기준으로 삼아야, 열기만 한 노트가 '변경됨'으로 판단돼 저장되지 않는다.
    try { lastSavedContent = editorMarkdown(); } catch {}
  }
  lastSavedTitle = note.title || '';
  dirty = false;
  updateCharCount();
  setSaveStatus('saved');
  renderNoteList();
  setTimeout(() => { applyHashtagHighlight(); setupImageResizeGrips(); buildToc(); }, 300);
  versionPanel.noteChanged();
}

function closeEditor() {
  endPreview({ redraw: false });
  currentNoteId = null;
  dirty = false;
  titleBar.style.display = 'none';
  editorWrap.style.display = 'none';
  emptyEditor.style.display = 'flex';
  if (crepe && editorReady) crepe.editor.action(replaceAll(''));
  setSaveStatus('unsaved');
  versionPanel.noteChanged();
}

function deletedColumnMissing(e) {
  return /deleted_at/.test(e.message) && /column|schema/i.test(e.message);
}

// 삭제 = 휴지통으로 옮기기 (되돌리기 가능). 영구 삭제는 휴지통에서
async function removeNote(id) {
  const note = notes.find(n => n.id === id);
  if (!note) return;
  if (currentNoteId === id) { syncFromEditor(); clearTimeout(saveTimer); saveTimer = null; }
  const stamp = new Date().toISOString();
  try {
    // 아직 저장하지 않은 내용도 함께 넣어서 휴지통에서 복원했을 때 그대로 남게 함
    const updated = await patchNote(id, { title: note.title, content: note.content, deleted_at: stamp, updated_at: stamp },
      { expectedUpdatedAt: savesInFlight.has(id) ? undefined : note.updated_at });
    notes = notes.filter(n => n.id !== id);
    trash = [updated, ...trash.filter(n => n.id !== id)];
    clearPending(id);
    if (currentNoteId === id) closeEditor();
    renderNoteList();
    showToast('휴지통으로 옮겼어요.', { label: '되돌리기', onClick: () => restoreNote(id) });
  } catch(e) {
    console.error(e);
    if (e instanceof NoteConflictError) {
      showToast('다른 기기에서 먼저 바뀐 노트예요. 목록을 새로 불러왔어요. 다시 시도해 주세요.');
      refreshFromServer({ force: true });
    } else if (deletedColumnMissing(e)) {
      showToast('휴지통을 쓰려면 notes-trash.sql을 먼저 실행해야 해요.');
    } else {
      showToast('삭제 오류: ' + e.message);
    }
  }
}

async function restoreNote(id) {
  const note = trash.find(n => n.id === id);
  if (!note) return;
  try {
    const updated = await patchNote(id, { deleted_at: null, updated_at: new Date().toISOString() });
    trash = trash.filter(n => n.id !== id);
    notes = [updated, ...notes.filter(n => n.id !== id)];
    renderNoteList();
    showToast('노트를 복원했어요.');
  } catch(e) {
    console.error(e);
    showToast('복원 오류: ' + e.message);
  }
}

// 영구 삭제: 노트 행을 지우고, 다른 노트에서 쓰지 않는 이미지 파일도 함께 지움
async function purgeNotes(ids, { quiet = false } = {}) {
  const targets = trash.filter(n => ids.includes(n.id));
  const done = [];
  for (const n of targets) {
    try { await removeNoteDB(n.id); done.push(n); }
    catch (e) { console.error(e); if (!quiet) showToast('삭제 오류: ' + e.message); }
  }
  trash = trash.filter(n => !done.includes(n));
  renderNoteList();
  if (done.length && !quiet) showToast(done.length > 1 ? `노트 ${done.length}개를 완전히 삭제했어요.` : '노트를 완전히 삭제했어요.');
  if (done.length) cleanupImages(done.map(n => n.content || ''));
}

// 다른 기기에서 같은 이미지를 다른 노트에 붙여 넣었을 수 있으므로 서버의 최신 본문으로 확인한 뒤 지움
async function cleanupImages(removedContents) {
  try {
    const remaining = await loadNotes();
    const kept = await versionImageContents();
    const paths = unusedImagePaths(removedContents, [...remaining.map(n => n.content || ''), ...kept]);
    if (paths.length) await deleteImages(paths);
  } catch (e) {
    console.error('이미지 정리 실패', e);
  }
}

// 버전 기록에 남은 본문이 쓰는 이미지는 지우지 않음 (기록에서 복구할 수 있으므로)
async function versionImageContents() {
  try { return await loadVersionImageContents(); }
  catch (e) { if (versionsMissing(e)) return []; throw e; }
}

async function emptyTrash() {
  if (!trash.length) return;
  if (!confirm(`휴지통의 노트 ${trash.length}개를 완전히 삭제할까요?\n노트 속 이미지도 함께 지워지며 되돌릴 수 없어요.`)) return;
  await purgeNotes(trash.map(n => n.id));
}

// 본문에서 지운 이미지는 파일이 남으므로, 앱을 열 때 일주일에 한 번 조용히 정리
// (allNotes: 방금 서버에서 받은 전체 노트, 휴지통 포함)
const IMAGE_CLEANUP_DAYS = 7;
async function cleanupOrphanImages(allNotes) {
  const key = `md_img_cleanup_${currentUserId()}`;
  if (Date.now() - Number(localStorage.getItem(key) || 0) < IMAGE_CLEANUP_DAYS * 86400000) return;
  try {
    const kept = await versionImageContents();
    const orphans = findOrphanImages(await listMyImages(), [...allNotes.map(n => n.content || ''), ...kept]);
    if (orphans.length) await deleteImages(orphans);
    localStorage.setItem(key, String(Date.now()));
  } catch (e) {
    console.error('이미지 정리 실패', e);
  }
}

// 휴지통에서 기간이 지난 노트는 앱을 열 때 조용히 정리
function purgeExpiredTrash() {
  const expired = trash.filter(n => Date.now() - new Date(n.deleted_at) > TRASH_DAYS * 86400000).map(n => n.id);
  if (expired.length) purgeNotes(expired, { quiet: true });
}

// ─── 다른 기기와 맞추기 ─────────────────────────────────────
// 탭으로 돌아오면 서버의 최신 노트를 받아옴. 편집 중인(저장 안 된) 노트는 건드리지 않고, 저장할 때 충돌로 처리됨
const sameTime = (a, b) => Date.parse(a) === Date.parse(b);
let refreshing = false;

async function refreshFromServer({ force = false } = {}) {
  if (refreshing || conflictPending.size || (!force && savesInFlight.size)) return;
  refreshing = true;
  try {
    const all = await loadNotes();
    if (savesInFlight.size && !force) return;
    syncFromEditor();
    const editing = currentNoteId && (dirty || savesInFlight.has(currentNoteId)) ? notes.find(n => n.id === currentNoteId) : null;
    const before = notes.find(n => n.id === currentNoteId);
    // 저장 못 하고 기기에 보관 중인 노트도 이 기기 내용을 유지 (다시 저장할 때 충돌이면 물어봄)
    const kept = new Map(myPending().map(d => [d.id, notes.find(n => n.id === d.id)]).filter(([, n]) => n));
    if (editing) kept.set(editing.id, editing);
    notes = all.filter(n => !n.deleted_at).map(n => kept.get(n.id) || n);
    trash = all.filter(n => n.deleted_at && !kept.has(n.id));
    for (const n of kept.values()) if (!notes.includes(n)) notes.unshift(n); // 서버에서 지워졌어도 저장 시 사본으로 살림

    if (currentNoteId && !editing) {
      const fresh = notes.find(n => n.id === currentNoteId);
      if (!fresh) closeEditor();
      else if (!before || !sameTime(before.updated_at, fresh.updated_at)) await selectNote(currentNoteId);
    }
    renderNoteList();
    if (hashtagPanel.classList.contains('active')) renderHashtags();
  } catch (e) {
    console.error('새로고침 실패', e);
  } finally {
    refreshing = false;
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && app.classList.contains('active')) {
    // 돌아왔을 때 이미 자동 로그아웃 시간이 지났으면 노트를 새로 받지 않고 로그아웃
    if (isAuthed() && idleExpired(localStorage.getItem(ACTIVE_KEY))) { idleLogout(); return; }
    checkSession(syncPrefs).then(alive => { if (alive) { retryPending(); refreshFromServer(); } });
  }
});

// ─── TITLE EDIT ───────────────────────────────────────────
noteTitle.addEventListener('input', () => {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  if (note) note.title = noteTitle.value;
  if (noteTitle.value !== lastSavedTitle) {
    debounceSave();
  }
});

// ─── SEARCH ───────────────────────────────────────────────
document.getElementById('sidebar-search').addEventListener('input', e => {
  searchQuery = e.target.value.trim();
  renderNoteList();
});

// ─── SORT ─────────────────────────────────────────────────
const sortDateBtn  = document.getElementById('sort-date-btn');
const sortTitleBtn = document.getElementById('sort-title-btn');

function updateSortButtons() {
  const isDate = sortOrder.startsWith('created');
  sortDateBtn.classList.toggle('active', isDate);
  sortTitleBtn.classList.toggle('active', !isDate);
  sortDateBtn.textContent  = sortOrder === 'created_asc' ? '생성일 ▲' : '생성일 ▼';
  sortTitleBtn.textContent = sortOrder === 'title_desc' ? '제목순(ㅎ)' : '제목순(ㄱ)';
}

sortDateBtn.addEventListener('click', () => {
  sortOrder = sortOrder === 'created_desc' ? 'created_asc' : 'created_desc';
  updateSortButtons();
  renderNoteList();
});

sortTitleBtn.addEventListener('click', () => {
  sortOrder = sortOrder === 'title_asc' ? 'title_desc' : 'title_asc';
  updateSortButtons();
  renderNoteList();
});

// ─── BUTTONS ──────────────────────────────────────────────
document.getElementById('new-note-btn').addEventListener('click', addNote);

// 설정: 노트 목록이 왼쪽으로 닫히고 그 자리에 설정 패널이 밀려 나옴
const settingsBtn = document.getElementById('settings-btn');
const settingsClose = document.getElementById('settings-close');
const settingsView = document.getElementById('settings-view');

function toggleSettings(open) {
  document.getElementById('sidebar').classList.toggle('settings-open', open);
  settingsBtn.setAttribute('aria-expanded', String(open));
  // 밀려 들어오는 중인 버튼으로 초점을 옮겨도 사이드바가 스크롤되지 않게 함
  (open ? settingsClose : settingsBtn).focus({ preventScroll: true });
}

settingsBtn.addEventListener('click', () => toggleSettings(true));
settingsClose.addEventListener('click', () => toggleSettings(false));
settingsView.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  e.preventDefault(); // 버전 기록 창까지 함께 닫히지 않게 함
  toggleSettings(false);
});

document.querySelectorAll('.settings-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.settings-tab').forEach(t => {
      t.classList.toggle('active', t === tab);
      if (t === tab) t.setAttribute('aria-current', 'true');
      else t.removeAttribute('aria-current');
    });
    document.querySelectorAll('.settings-pane').forEach(pane => {
      pane.hidden = pane.dataset.pane !== tab.dataset.pane;
    });
  });
});

document.querySelectorAll('.font-item').forEach(btn => {
  btn.addEventListener('click', () => {
    applyFont(btn.dataset.fontKey);
    savePref(FONT_KEY, btn.dataset.fontKey);
    showToast('폰트가 변경되었습니다.');
  });
});

// 다른 모드의 테마를 골라도 바로 보이게 그 모드로 바꿈
document.querySelectorAll('.scheme-item').forEach(btn => {
  btn.addEventListener('click', () => {
    savePref(SCHEME_KEYS[btn.dataset.mode], btn.dataset.key);
    applyTheme(btn.dataset.mode);
  });
});

document.querySelectorAll('#global-size-btns .font-size-btn').forEach(btn => {
  btn.addEventListener('click', () => applyFontSize(btn.dataset.size));
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  // 로그아웃 전에 저장하지 않은 변경을 먼저 저장
  syncFromEditor();
  clearTimeout(saveTimer);
  saveTimer = null;
  if (dirty) await saveCurrentNote();
  const left = myPending().length;
  if (left && !confirm(`아직 저장하지 못한 노트가 ${left}개 있어요.\n로그아웃해도 이 기기에 보관했다가, 다음에 로그인하면 저장해요.\n로그아웃할까요?`)) return;
  logout();
});

// ─── 비밀번호 변경 ────────────────────────────────────────
const pwDialog  = document.getElementById('pw-dialog');
const pwForm    = document.getElementById('pw-form');
const pwCurrent = document.getElementById('pw-current');
const pwNew     = document.getElementById('pw-new');
const pwNew2    = document.getElementById('pw-new2');
const pwError   = document.getElementById('pw-error');
const pwSubmit  = document.getElementById('pw-submit');

const pwTitle   = document.getElementById('pw-dialog-title');
const pwHint    = document.getElementById('pw-hint');
let pwResetMode = false; // 재설정 메일의 링크로 들어온 경우: 현재 비밀번호 없이 새 비밀번호만 정함

function openPwDialog({ reset = false } = {}) {
  pwResetMode = reset;
  pwForm.reset();
  pwError.textContent = '';
  pwTitle.textContent = reset ? '새 비밀번호 설정' : '비밀번호 변경';
  pwHint.style.display = reset ? '' : 'none';
  pwCurrent.style.display = reset ? 'none' : '';
  pwCurrent.required = !reset;
  pwSubmit.textContent = reset ? '저장' : '변경';
  pwDialog.showModal();
  (reset ? pwNew : pwCurrent).focus();
}

document.getElementById('change-pw-btn').addEventListener('click', () => {
  openPwDialog();
});
document.getElementById('pw-cancel').addEventListener('click', () => pwDialog.close());

pwForm.addEventListener('submit', async e => {
  e.preventDefault();
  pwError.textContent = '';
  if (pwNew.value.length < MIN_PASSWORD) { pwError.textContent = `새 비밀번호는 ${MIN_PASSWORD}자 이상이어야 해요.`; pwNew.focus(); return; }
  if (pwNew.value !== pwNew2.value) { pwError.textContent = '새 비밀번호가 서로 달라요.'; pwNew2.focus(); return; }
  if (!pwResetMode && pwNew.value === pwCurrent.value) { pwError.textContent = '새 비밀번호가 현재 비밀번호와 같아요.'; pwNew.focus(); return; }
  pwSubmit.disabled = true;
  try {
    if (pwResetMode) await setNewPassword(pwNew.value);
    else await changePassword(pwCurrent.value, pwNew.value);
    pwDialog.close();
    pwForm.reset();
    // 비밀번호가 새어 바꾸는 경우를 위해 다른 기기는 모두 로그아웃
    const others = await logoutOthers().then(() => true, () => false);
    showToast((pwResetMode ? '새 비밀번호를 저장했어요.' : '비밀번호를 변경했어요.')
      + (others ? ' 다른 기기는 로그아웃했어요.' : ''));
    pwResetMode = false;
  } catch (err) {
    pwError.textContent = err.message;
  } finally {
    pwSubmit.disabled = false;
  }
});

// ─── HELP POPUP ─────────────────────────────────────────
// 단축키 표: 지금 기기에 맞는 쪽(Windows/Mac)을 먼저 보여 주고 전환 가능
const KEY_LABELS = {
  win: { Mod: 'Ctrl', Alt: 'Alt', Shift: 'Shift' },
  mac: { Mod: '⌘', Alt: '⌥', Shift: '⇧' },
};
function renderShortcuts(os) {
  document.querySelectorAll('.kbd-os-btn').forEach(b => b.classList.toggle('active', b.dataset.os === os));
  document.querySelectorAll('.kbd-table td[data-keys]').forEach(td => {
    td.replaceChildren(...td.dataset.keys.split('+').flatMap((k, i) => {
      const kbd = document.createElement('kbd');
      kbd.textContent = KEY_LABELS[os][k] || k;
      return i ? [document.createTextNode(os === 'mac' ? '' : '+'), kbd] : [kbd];
    }));
  });
}
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
renderShortcuts(isMac ? 'mac' : 'win');
document.querySelectorAll('.kbd-os-btn').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); renderShortcuts(b.dataset.os); }));

// ─── 버전 기록 ─────────────────────────────────────────────
// 고른 기록으로 되돌림. 되돌리기 전 지금 내용을 기록에 남겨서 복구도 다시 되돌릴 수 있음
// 미리 보기: 고른 기록을 가운데 편집기에 읽기 전용으로 보여 줌. 노트(note.title/content)는 그대로 두고,
// 그동안 에디터 변경 알림·동기화는 건너뜀 → 저장은 계속 지금 내용 기준

function refreshEditorExtras() {
  updateCharCount();
  setTimeout(() => { applyHashtagHighlight(); setupImageResizeGrips(); buildToc(); }, 300);
}

async function previewVersion(v) {
  const note = notes.find(n => n.id === currentNoteId);
  if (!note || !crepe || !editorReady) return false;
  if (!previewing) {
    // 방금 입력한 내용은 에디터 변경 알림(0.2초 뒤)이 오기 전일 수 있음 → 직접 읽어 저장 예약
    syncFromEditor();
    if (dirty) debounceSave();
    previewing = { noteId: note.id };
  }
  const display = await toDisplayMarkdown(v.content || '');
  if (!previewing || currentNoteId !== previewing.noteId) return false;
  crepe.setReadonly(true);
  crepe.editor.action(replaceAll(display));
  noteTitle.value = v.title || '';
  noteTitle.disabled = true;
  editorWrap.classList.add('previewing');
  editorWrap.querySelector('.milkdown')?.scrollTo?.(0, 0);
  refreshEditorExtras();
  return true;
}

// redraw: 지금 내용을 에디터에 다시 그림 (다른 노트를 열 때처럼 곧 바뀔 거면 false)
function endPreview({ redraw = true } = {}) {
  if (!previewing) return;
  const { noteId } = previewing;
  editorWrap.classList.remove('previewing');
  noteTitle.disabled = false;
  if (crepe && editorReady) crepe.setReadonly(false);
  const note = notes.find(n => n.id === noteId);
  if (redraw && note && currentNoteId === noteId && crepe && editorReady) {
    noteTitle.value = note.title || '';
    crepe.editor.action(replaceAll(toCachedDisplayMarkdown(note.content || '')));
    if (!dirty) { try { lastSavedContent = editorMarkdown(); } catch {} }
    refreshEditorExtras();
  }
  previewing = null;
}

// 고른 기록으로 되돌림. 되돌리기 전 지금 내용을 기록에 남겨서 복구도 다시 되돌릴 수 있음
async function restoreVersion(v) {
  const note = notes.find(n => n.id === currentNoteId);
  if (!note || !crepe || !editorReady) return false;
  if (conflictPending.has(note.id)) { showToast('저장 충돌을 먼저 정리해 주세요.'); return false; }
  if (!navigator.onLine) { showToast('인터넷에 연결된 뒤 복구할 수 있어요.'); return false; }
  if (!previewing) syncFromEditor(); // 미리 보는 중이면 note에 지금 내용이 그대로 있음
  await addVersion(note.id, { title: note.title || '', content: note.content || '' });
  const display = await toDisplayMarkdown(v.content || '');
  if (currentNoteId !== note.id) return false;
  endPreview({ redraw: false });
  clearTimeout(saveTimer); saveTimer = null;
  note.title = v.title || '';
  noteTitle.value = note.title;
  crepe.editor.action(replaceAll(display));
  try { note.content = editorMarkdown(); } catch { note.content = v.content || ''; }
  dirty = true;
  setSaveStatus('unsaved');
  schedulePending();
  await saveCurrentNote();
  renderNoteList();
  refreshEditorExtras();
  showToast(`${formatKoreanFull(v.created_at)} 버전으로 복구했어요.`);
  return true;
}

const versionPanel = initHistory({
  currentNote: () => (currentNoteId ? notes.find(n => n.id === currentNoteId) || null : null),
  currentContent: () => {
    const note = notes.find(n => n.id === currentNoteId);
    if (!note) return null;
    let content = note.content || '';
    if (previewing) return { title: note.title || '', content };
    try { if (crepe && editorReady) content = editorMarkdown(); } catch {}
    return { title: noteTitle.value, content };
  },
  preview: previewVersion,
  endPreview: () => endPreview(),
  restore: restoreVersion,
  toast: showToast,
  formatFull: formatKoreanFull,
  formatAgo: formatRelative,
});

const helpBtn = document.getElementById('help-btn');
const helpPopup = document.getElementById('help-popup');
const helpPopupClose = document.getElementById('help-popup-close');

helpBtn.addEventListener('click', e => {
  e.stopPropagation();
  helpPopup.classList.toggle('open');
  helpPopup.setAttribute('aria-hidden', helpPopup.classList.contains('open') ? 'false' : 'true');
});

helpPopupClose.addEventListener('click', () => {
  helpPopup.classList.remove('open');
  helpPopup.setAttribute('aria-hidden', 'true');
});

helpPopup.addEventListener('click', e => e.stopPropagation());

document.addEventListener('click', e => {
  if (!helpPopup.classList.contains('open')) return;
  if (helpPopup.contains(e.target) || helpBtn.contains(e.target)) return;
  helpPopup.classList.remove('open');
  helpPopup.setAttribute('aria-hidden', 'true');
});

// ─── KEYBOARD ─────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'n') { e.preventDefault(); e.stopPropagation(); addNote(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault(); e.stopPropagation();
    syncFromEditor();
    clearTimeout(saveTimer);
    saveTimer = null;
    if (dirty) saveCurrentNote();
    else if (currentNoteId) setSaveStatus('saved');
  }
  if (e.key === 'Escape' && app.classList.contains('focus-mode')) {
    app.classList.remove('focus-mode');
    document.getElementById('focus-btn').textContent = '집중 켬';
    showToast('집중 모드 해제');
  }
}, true);

// ─── INIT ─────────────────────────────────────────────────
async function initApp() {
  app.classList.add('active');
  loading.style.display = 'flex';

  checkSession(syncPrefs);
  try {
    await initEditor();
    const all = await loadNotes();
    notes = all.filter(n => !n.deleted_at);
    trash = all.filter(n => n.deleted_at);
    renderNoteList();
    purgeExpiredTrash();
    cleanupOrphanImages(all);
    await recoverPending(all);
    if (notes.length > 0 && !currentNoteId) selectNote(notes[0].id);
  } catch(e) {
    console.error(e);
    showToast('로딩 오류: ' + e.message);
  } finally {
    loading.style.display = 'none';
  }
}

// ─── CUSTOM CARET ─────────────────────────────────────────
const customCaret = document.getElementById('custom-caret');
const caretBox = document.getElementById('milkdown-editor'); // 스크롤되는 상자 — 커서도 이 안에 있어 글과 함께 움직임

let caretObserved = null;
const caretResize = new ResizeObserver(() => updateCustomCaret());
function updateCustomCaret() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
    customCaret.style.display = 'none';
    return;
  }
  const proseMirror = document.querySelector('#milkdown-editor .ProseMirror');
  if (!proseMirror || !proseMirror.contains(sel.anchorNode)) {
    customCaret.style.display = 'none';
    return;
  }
  // 코드 블록은 자체 커서(굵게 꾸며 둠)를 그리므로 겹치지 않게 숨김
  const anchorEl = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
  if (anchorEl?.closest('.cm-editor')) { customCaret.style.display = 'none'; return; }
  if (customCaret.parentElement !== caretBox) caretBox.appendChild(customCaret); // 편집기가 다시 그려져도 제자리 유지
  // 이미지가 늦게 로드되는 등 글 높이가 바뀌면 커서 위치도 다시 계산
  if (caretObserved !== proseMirror) { caretObserved = proseMirror; caretResize.disconnect(); caretResize.observe(proseMirror); }
  const range = sel.getRangeAt(0);
  let rect = range.getClientRects()[0] || range.getBoundingClientRect();
  if (!rect || rect.height === 0) rect = emptyLineCaretRect(sel);
  const boxRect = caretBox.getBoundingClientRect();
  if (!rect || rect.height === 0) { customCaret.style.display = 'none'; return; }
  customCaret.style.display = 'block';
  customCaret.style.left = (rect.left - boxRect.left + caretBox.scrollLeft) + 'px';
  customCaret.style.top = (rect.top - boxRect.top + caretBox.scrollTop) + 'px';
  customCaret.style.height = rect.height + 'px';
}

// 빈 줄에서는 선택 영역의 크기가 0이라 줄(문단) 자체의 위치로 커서를 그림
function emptyLineCaretRect(sel) {
  const node = sel.anchorNode;
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (!el) return null;
  const br = el.childNodes[sel.anchorOffset];
  if (br?.nodeName === 'BR') {
    const r = br.getBoundingClientRect();
    if (r.height) return r;
  }
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const lineHeight = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5;
  const top = r.top + parseFloat(cs.paddingTop || 0);
  return { left: r.left + parseFloat(cs.paddingLeft || 0), top, height: Math.min(lineHeight, r.height || lineHeight) };
}

document.addEventListener('selectionchange', updateCustomCaret);
document.addEventListener('keyup', updateCustomCaret);
document.addEventListener('click', () => requestAnimationFrame(updateCustomCaret));
window.addEventListener('resize', () => requestAnimationFrame(updateCustomCaret));

// 인증·재설정 메일의 링크로 들어온 경우: 어느 계정인지 보여 주고 확인받은 뒤 로그인
const linkDialog = document.getElementById('link-login-dialog');
async function confirmRedirectLogin() {
  if (!hasRedirectLogin()) return; // 다시 확인하기를 기다리는 동안 직접 로그인함
  let email;
  showLoginMessage({ notice: '인증 링크를 확인하는 중…' });
  try {
    email = await redirectLoginEmail();
  } catch (e) {
    console.error(e);
    if (!hasRedirectLogin()) return;
    // 서버가 거절한 것이 아니면(연결 끊김 등) 링크를 버리지 않고 다시 확인 — 주소에서는 이미 지웠으므로 버리면 메일을 다시 받아야 함
    if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) {
      showLoginMessage({ error: '서버에 연결하지 못했어요. 연결되면 인증 링크를 다시 확인할게요.' });
      setTimeout(confirmRedirectLogin, 5000);
      return;
    }
    dropRedirectLogin();
    showLoginMessage({ error: '인증 링크를 확인하지 못했어요. 로그인하거나 메일을 다시 받아 주세요.', resend: authRedirectType !== 'recovery' });
    return;
  }
  if (!hasRedirectLogin()) return; // 확인하는 동안 직접 로그인함
  showLoginMessage();
  document.getElementById('link-login-email').textContent = email;
  linkDialog.returnValue = '';
  linkDialog.showModal();
}
linkDialog.addEventListener('close', () => {
  if (linkDialog.returnValue !== 'ok') { dropRedirectLogin(); idInput.focus(); return; }
  if (!acceptRedirectLogin()) { location.reload(); return; } // 그사이 다른 탭에서 로그인함 → 그 계정으로 열기
  startIdleTimer();
  loginScreen.style.display = 'none';
  initApp();
  // 비밀번호 재설정 메일이면 바로 새 비밀번호를 정하게 함
  if (authRedirectType === 'recovery') openPwDialog({ reset: true });
});

// 앱을 닫아 둔 사이 자동 로그아웃 시간이 지났으면 로그아웃 (저장 못 한 글은 기기에 남아 다시 로그인하면 저장됨)
const idleLoggedOut = isAuthed() && idleExpired(localStorage.getItem(ACTIVE_KEY));
if (idleLoggedOut) logout({ reload: false });

if (isAuthed()) {
  resetIdleTimer();
  loginScreen.style.display = 'none';
  const opened = initApp();
  // 이미 로그인돼 있으면 링크의 계정으로 바꾸지 않음
  if (hasRedirectLogin()) {
    dropRedirectLogin();
    opened.then(() => showToast(authRedirectType === 'recovery'
      ? '이미 로그인돼 있어요. 비밀번호를 재설정하려면 로그아웃한 뒤 메일을 다시 받아 주세요.'
      : '이미 로그인돼 있어서 메일의 링크로는 로그인하지 않았어요.', { label: '확인', onClick() {} }));
  }
} else {
  loading.style.display = 'none';
  if (hasRedirectLogin()) confirmRedirectLogin();
  // 만료된 인증 링크 등으로 돌아온 경우 안내
  else if (authRedirectError) showLoginMessage({ error: authRedirectError.message, resend: true });
  else if (idleLoggedOut) showLoginMessage({ notice: '30분 넘게 쓰지 않아 로그아웃했어요.' });
  else if (sessionStorage.getItem(KICKED_KEY)) showLoginMessage({ notice: '다른 기기에서 로그아웃됐어요.' });
  sessionStorage.removeItem(KICKED_KEY);
  idInput.focus();
}
