// Milkdown 패치: npm 원본 번들(vendor/milkdown-crepe.upstream.js)에 적용해 vendor/milkdown-crepe.patched.js를 만듭니다.
// 실행: npm run bundle:upstream (원본 생성 + 이 패치) → npm run bundle (압축)
//
// 고치는 문제: 한글은 조합 중(composing)에 입력 이벤트가 늦게 확정돼서, '/' 다음에 한글을 치면
// 슬래시 메뉴가 필터링되지 않거나(조합 중엔 업데이트를 건너뜀) 결과가 0개로 보여 메뉴가 닫힘.
// 각 패치는 원본에서 정확히 한 번만 찾아야 하며, 못 찾으면 실패합니다 (Milkdown을 올린 뒤 위치가 바뀐 경우).
import { readFileSync, writeFileSync } from 'node:fs';

const SRC = new URL('./milkdown-crepe.upstream.js', import.meta.url);
const OUT = new URL('./milkdown-crepe.patched.js', import.meta.url);
let code = readFileSync(SRC, 'utf8');

function replaceOnce(name, find, replace, { after } = {}) {
  let from = 0;
  if (after) {
    from = code.indexOf(after);
    if (from < 0) throw new Error(`[${name}] 기준 위치를 못 찾음: ${after}`);
  }
  const at = code.indexOf(find, from);
  if (at < 0) throw new Error(`[${name}] 패치 위치를 못 찾음`);
  const again = code.indexOf(find, at + find.length);
  if (!after && again >= 0) throw new Error(`[${name}] 패치 위치가 여러 곳`);
  code = code.slice(0, at) + replace + code.slice(at + find.length);
  console.log(`✓ ${name}`);
}

// 1) 슬래시 입력 감지(SlashProvider): 조합 중에도 모델 텍스트로 필터를 갱신
replaceOnce('slash-provider: composing', '    if (composing || isSame) return;', `    if (composing) {
      try {
        var _$from2 = view.state.selection.$from;
        var _modelTxt = _$from2.parent.textBetween(0, _$from2.parentOffset, void 0, '\\uFFFC');
        if (_modelTxt.startsWith('/') && this._compFilterCb) {
          this._compFilterCb(_modelTxt.slice(1));
          if (this.element) this.element.dataset.show = 'true';
        }
      } catch(_e) {}
      return;
    }
    if (isSame) return;`, { after: '// node_modules/@milkdown/plugin-slash/lib/index.js' });

// 2) 메뉴 컴포넌트: 조합 중엔 결과 0개여도 닫지 않음 (조합이 끝나면 다시 판단)
replaceOnce('slash-menu: keep open while composing', '      if (size2 === 0 && show.value) hide2();', `      if (size2 === 0 && show.value) {
        if (!(window.__milkdownKoreanComposing && window.__milkdownKoreanComposing())) hide2();
      }`);

// 3) 메뉴 생성자: 조합 텍스트(compositionupdate)를 합쳐 실시간 필터링
replaceOnce('slash-menu: composition listeners', `    this.update(view);
    ctx.set(menuAPI.key, {`, `    var _self2 = this;
    __privateGet$5(this, _slashProvider)._compFilterCb = function(ft) {
      __privateGet$5(_self2, _mount$1).call(_self2);
      filter2.value = ft;
    };
    var _compText = '';
    var _isKoreanComposing = false;
    var _imeFilter = function() {
      try {
        var _$f = view.state.selection.$from;
        var _modelText = _$f.parent.textBetween(0, _$f.parentOffset, void 0, '\\uFFFC');
        var _full = _modelText + (_compText || '');
        if (_full.startsWith('/')) {
          __privateGet$5(_self2, _mount$1).call(_self2);
          filter2.value = _full.slice(1);
          show.value = true;
          var _sp = __privateGet$5(_self2, _slashProvider);
          if (_sp && _sp.element) _sp.element.dataset.show = 'true';
        }
      } catch(_e) {}
    };
    view.dom.addEventListener('compositionstart', function() { _isKoreanComposing = true; _compText = ''; });
    view.dom.addEventListener('compositionupdate', function(e) { _compText = e.data || ''; _imeFilter(); });
    view.dom.addEventListener('compositionend', function() {
      _isKoreanComposing = false; _compText = '';
      var _sp2 = __privateGet$5(_self2, _slashProvider);
      requestAnimationFrame(function() { _sp2.update(view); });
    });
    view.dom.addEventListener('input', function(e) { if (e.isComposing) _imeFilter(); });
    window.__milkdownKoreanComposing = function() { return _isKoreanComposing; };
    this.update(view);
    ctx.set(menuAPI.key, {`);

// 4) plugin-diff: 글자를 지우기만 한 변경(다른 기기 쪽 길이 0)은 ✕(버리기)가 먹지 않는 문제
//    겹침 검사가 길이 0 구간을 놓침 → 길이 0이면 구간 안에 있는지로 판단
replaceOnce('diff: reject deletion-only change',
  `  return rejectedRanges.some((r3) => change.fromB < r3.toB && change.toB > r3.fromB);`,
  `  return rejectedRanges.some((r3) => change.fromB < r3.toB && change.toB > r3.fromB || (change.fromB === change.toB || r3.fromB === r3.toB) && change.fromB >= r3.fromB && change.toB <= r3.toB);`);

writeFileSync(OUT, code);
console.log(`→ ${OUT.pathname}`);
