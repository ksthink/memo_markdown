// 저장 충돌 선택창에 쓰는 도우미 (화면과 무관한 순수 함수)

// 기기 이름: 사본 이름에 붙여서 어느 기기에서 만든 사본인지 알 수 있게 함
export function deviceLabel(ua = '') {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua))) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android 폰' : 'Android 태블릿';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux';
  return '다른 기기';
}

const pad = n => String(n).padStart(2, '0');
export function shortStamp(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// '둘 다 남기기'로 만드는 사본의 제목: 원래 제목 (충돌 2026-12-11 14:32 · Windows)
export function conflictCopyTitle(title, date = new Date(), ua = '') {
  return `${title || '제목 없음'} (충돌 ${shortStamp(date)} · ${deviceLabel(ua)})`;
}

// 미리보기용 평문: 이미지·링크 주소, 꾸밈 기호, <br />를 걷어냄
export function plainText(md) {
  return (md || '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '[이미지]')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/[#*`>_~|\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// 두 글이 처음 달라지는 곳 근처를 잘라 보여줌 → 어느 쪽이 최신인지 판단할 수 있게
export function diffSnippets(a, b, size = 70) {
  const x = plainText(a), y = plainText(b);
  if (x === y) return { mine: cut(x, 0, size), theirs: cut(y, 0, size), same: true };
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  const start = Math.max(0, i - 15);
  return { mine: cut(x, start, size), theirs: cut(y, start, size), same: false };
}
function cut(s, start, size) {
  if (!s) return '(내용 없음)';
  const body = s.slice(start, start + size);
  return (start > 0 ? '…' : '') + body + (start + size < s.length ? '…' : '');
}
