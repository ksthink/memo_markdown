// 번호 목록 단계별 모양: 1. → 가. → ① (마크다운에는 숫자로 저장되고 보이는 모양만 바뀜)
const HANGUL_MARKS = '가나다라마바사아자차카타파하';
const CIRCLED_MARKS = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
export function orderedMarker(label, depth) {
  const m = /^(\d+)(.*)$/.exec(label);
  if (!m) return label;
  const n = Number(m[1]);
  const level = (Math.max(depth, 1) - 1) % 3;
  if (level === 1 && n >= 1 && n <= HANGUL_MARKS.length) return HANGUL_MARKS[n - 1] + m[2];
  if (level === 2 && n >= 1 && n <= CIRCLED_MARKS.length) return CIRCLED_MARKS[n - 1];
  return label;
}
