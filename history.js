// 버전 기록 창: 하단바 ↺ 버튼 → 오른쪽에서 밀려 나오는 창
// 목록에서 기록을 고르면 내용을 보여 주고, [이 버전으로 복구]를 누르면 app.js의 restore로 되돌림
import { loadVersions, versionsMissing } from './db.js';
import { plainText } from './conflict.js';

const $ = id => document.getElementById(id);

export function initHistory({ currentNote, currentContent, restore, toast, formatFull, formatAgo }) {
  const btn = $('history-btn');
  const panel = $('history-panel');
  const heading = $('history-heading');
  const back = $('history-back');
  const listView = $('history-list-view');
  const list = $('history-list');
  const detail = $('history-detail');
  const detailTime = $('history-detail-time');
  const detailTitle = $('history-detail-title');
  const detailBody = $('history-detail-body');
  const restoreBtn = $('history-restore');
  let versions = [];
  let selected = null;
  let loadSeq = 0;

  const isOpen = () => panel.classList.contains('open');

  function message(text) {
    list.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'history-empty';
    p.textContent = text;
    list.append(p);
  }

  // 에디터가 마크다운 표기를 조금 바꿔 저장하므로(목록 기호 등) 글자만 비교
  const bare = md => plainText((md || '').replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, '')).replace(/\s+/g, '');
  const sameText = (a, b) => (a || '') === (b || '') || bare(a) === bare(b);

  // 이미지 참조는 글자로만 보여 줌
  const readable = md => (md || '').replace(/!\[[^\]]*\]\(note-image:\/\/[^)\s]+[^)]*\)/g, '[이미지]');

  function showList() {
    selected = null;
    detail.hidden = true;
    listView.hidden = false;
    back.hidden = true;
    heading.textContent = '버전 기록';
  }

  function showDetail(v) {
    selected = v;
    listView.hidden = true;
    detail.hidden = false;
    back.hidden = false;
    heading.textContent = formatAgo(v.created_at);
    detailTime.textContent = `${formatFull(v.created_at)} · ${plainText(v.content).length}자`;
    detailTitle.textContent = v.title || '제목 없음';
    detailBody.textContent = readable(v.content) || '(내용 없음)';
    detailBody.scrollTop = 0;
    const cur = currentContent();
    const same = cur && (cur.title || '') === (v.title || '') && sameText(cur.content, v.content);
    restoreBtn.disabled = same;
    restoreBtn.textContent = same ? '지금 내용과 같아요' : '이 버전으로 복구';
  }

  function renderList() {
    list.innerHTML = '';
    if (!versions.length) { message('아직 기록이 없어요.\n고친 뒤 저장하면 10분마다 남아요.'); return; }
    for (const v of versions) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'history-item';
      const time = document.createElement('div');
      time.className = 'history-item-time';
      time.textContent = formatFull(v.created_at);
      const ago = document.createElement('span');
      ago.className = 'history-item-ago';
      const rel = formatAgo(v.created_at);
      if (rel !== time.textContent) { ago.textContent = rel; time.append(ago); }
      const meta = document.createElement('div');
      meta.className = 'history-item-meta';
      meta.textContent = `${v.title || '제목 없음'} · ${plainText(v.content).length}자`;
      const preview = document.createElement('div');
      preview.className = 'history-item-preview';
      preview.textContent = plainText(readable(v.content)).replace(/\s+/g, ' ').trim().slice(0, 120) || '내용 없음';
      item.append(time, meta, preview);
      item.addEventListener('click', () => showDetail(v));
      list.append(item);
    }
  }

  async function refresh() {
    const note = currentNote();
    showList();
    if (!note) { versions = []; message('노트를 열면 기록이 보여요.'); return; }
    const seq = ++loadSeq;
    message('불러오는 중…');
    try {
      const rows = await loadVersions(note.id);
      if (seq !== loadSeq) return;
      versions = rows;
      renderList();
    } catch (e) {
      if (seq !== loadSeq) return;
      console.error(e);
      versions = [];
      message(versionsMissing(e)
        ? '버전 기록을 쓰려면 note-versions.sql을 먼저 실행해야 해요.'
        : '기록을 불러오지 못했어요. 연결을 확인해 주세요.');
    }
  }

  function open() {
    const bar = document.getElementById('statusbar');
    if (bar && bar.offsetHeight) panel.style.setProperty('--statusbar-h', bar.offsetHeight + 'px');
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    btn.setAttribute('aria-expanded', 'true');
    refresh();
  }

  function close() {
    if (!isOpen()) return;
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    btn.setAttribute('aria-expanded', 'false');
    loadSeq++;
  }

  btn.addEventListener('click', () => (isOpen() ? close() : open()));
  $('history-close').addEventListener('click', close);
  back.addEventListener('click', showList);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !isOpen() || e.defaultPrevented) return;
    if (document.querySelector('dialog[open]')) return;
    if (selected) showList(); else close();
  });

  restoreBtn.addEventListener('click', async () => {
    if (!selected) return;
    restoreBtn.disabled = true;
    try {
      const ok = await restore(selected);
      if (ok) await refresh(); // 복구 직전 내용이 새 기록으로 남음
      else restoreBtn.disabled = false;
    } catch (e) {
      console.error(e);
      toast('복구하지 못했어요: ' + e.message);
      restoreBtn.disabled = false;
    }
  });

  return {
    // 다른 노트를 열거나 닫으면 그 노트의 기록으로 바꿈
    noteChanged() { if (isOpen()) refresh(); },
    close,
  };
}
