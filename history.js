// 버전 기록 창: 하단바 ↺ 버튼 → 오른쪽에서 밀려 나오는 목록
// 기록을 누르면 가운데 편집기에 그 버전을 그대로(읽기 전용) 보여 주고,
// [이 버전으로 복구]를 누르면 app.js의 restore로 되돌림. 맨 위 '지금 내용'을 누르면 원래대로.
import { loadVersions, versionsMissing } from './db.js';
import { plainText } from './conflict.js';

const $ = id => document.getElementById(id);

export function initHistory({ currentNote, currentContent, preview, endPreview, restore, toast, formatFull, formatAgo }) {
  const app = $('app');
  const btn = $('history-btn');
  const panel = $('history-panel');
  const list = $('history-list');
  const restoreBtn = $('history-restore');
  let versions = [];
  let selected = null; // 미리 보는 기록 (null이면 지금 내용)
  let loadSeq = 0;
  let previewSeq = 0;

  const isOpen = () => panel.classList.contains('open');

  // 에디터가 마크다운 표기를 조금 바꿔 저장하므로(목록 기호 등) 글자만 비교
  const bare = md => plainText((md || '').replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, '')).replace(/\s+/g, '');
  const sameText = (a, b) => (a || '') === (b || '') || bare(a) === bare(b);
  const firstLine = md => plainText(md).replace(/\s+/g, ' ').trim().slice(0, 120);

  function message(text) {
    list.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'history-empty';
    p.textContent = text;
    list.append(p);
  }

  function updateFooter() {
    if (!selected) {
      restoreBtn.disabled = true;
      restoreBtn.textContent = '기록을 누르면 편집기에 보여요';
      return;
    }
    const cur = currentContent();
    const same = cur && (cur.title || '') === (selected.title || '') && sameText(cur.content, selected.content);
    restoreBtn.disabled = !!same;
    restoreBtn.textContent = same ? '지금 내용과 같아요' : '이 버전으로 복구';
  }

  function markSelected() {
    for (const el of list.querySelectorAll('.history-item')) {
      const on = (el.dataset.id || null) === (selected ? selected.id : null);
      el.classList.toggle('active', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    updateFooter();
  }

  function item({ id = null, time, ago = '', meta, text }) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'history-item';
    if (id) el.dataset.id = id;
    const t = document.createElement('div');
    t.className = 'history-item-time';
    t.textContent = time;
    if (ago && ago !== time) { const a = document.createElement('span'); a.className = 'history-item-ago'; a.textContent = ago; t.append(a); }
    const m = document.createElement('div');
    m.className = 'history-item-meta';
    m.textContent = meta;
    const p = document.createElement('div');
    p.className = 'history-item-preview';
    p.textContent = text || '내용 없음';
    el.append(t, m, p);
    return el;
  }

  function renderList() {
    list.innerHTML = '';
    const cur = currentContent();
    const now = item({ time: '지금 내용', meta: `${cur?.title || '제목 없음'} · ${plainText(cur?.content).length}자`, text: firstLine(cur?.content) });
    now.classList.add('history-now');
    now.addEventListener('click', showCurrent);
    list.append(now);
    if (!versions.length) {
      const p = document.createElement('p');
      p.className = 'history-empty';
      p.textContent = '아직 기록이 없어요.\n고친 뒤 저장하면 10분마다 남아요.';
      list.append(p);
    }
    for (const v of versions) {
      const el = item({
        id: v.id,
        time: formatFull(v.created_at),
        ago: formatAgo(v.created_at),
        meta: `${v.title || '제목 없음'} · ${plainText(v.content).length}자`,
        text: firstLine(v.content),
      });
      el.addEventListener('click', () => select(v));
      list.append(el);
    }
    markSelected();
  }

  async function select(v) {
    const seq = ++previewSeq;
    selected = v;
    markSelected();
    try {
      const ok = await preview(v);
      if (seq !== previewSeq) return;
      if (!ok) { selected = null; markSelected(); }
    } catch (e) {
      console.error(e);
      if (seq !== previewSeq) return;
      toast('기록을 보여 주지 못했어요: ' + e.message);
      selected = null;
      endPreview();
      markSelected();
    }
  }

  function showCurrent() {
    previewSeq++;
    selected = null;
    endPreview();
    markSelected();
  }

  async function refresh() {
    const note = currentNote();
    selected = null;
    versions = [];
    if (!note) { message('노트를 열면 기록이 보여요.'); updateFooter(); return; }
    const seq = ++loadSeq;
    message('불러오는 중…');
    updateFooter();
    try {
      const rows = await loadVersions(note.id);
      if (seq !== loadSeq) return;
      versions = rows;
      renderList();
    } catch (e) {
      if (seq !== loadSeq) return;
      console.error(e);
      message(versionsMissing(e)
        ? '버전 기록을 쓰려면 note-versions.sql을 먼저 실행해야 해요.'
        : '기록을 불러오지 못했어요. 연결을 확인해 주세요.');
      updateFooter();
    }
  }

  function open() {
    const bar = $('statusbar');
    if (bar && bar.offsetHeight) panel.style.setProperty('--statusbar-h', bar.offsetHeight + 'px');
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    btn.setAttribute('aria-expanded', 'true');
    app.classList.add('history-open');
    refresh();
  }

  function close() {
    if (!isOpen()) return;
    showCurrent();
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    btn.setAttribute('aria-expanded', 'false');
    app.classList.remove('history-open');
    loadSeq++;
  }

  btn.addEventListener('click', () => (isOpen() ? close() : open()));
  $('history-close').addEventListener('click', close);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !isOpen() || e.defaultPrevented) return;
    if (document.querySelector('dialog[open]')) return;
    if (selected) showCurrent(); else close();
  });

  restoreBtn.addEventListener('click', async () => {
    if (!selected) return;
    restoreBtn.disabled = true;
    try {
      const ok = await restore(selected);
      if (ok) await refresh(); // 복구 직전 내용이 새 기록으로 남음
      else updateFooter();
    } catch (e) {
      console.error(e);
      toast('복구하지 못했어요: ' + e.message);
      updateFooter();
    }
  });

  return {
    // 다른 노트를 열거나 닫으면 그 노트의 기록으로 바꿈 (미리 보기는 app.js가 이미 끝냄)
    noteChanged() { previewSeq++; selected = null; if (isOpen()) refresh(); },
    close,
  };
}
