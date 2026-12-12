export { Crepe } from '@milkdown/crepe';
export { replaceAll, callCommand, $inputRule } from '@milkdown/utils';
export { editorViewCtx } from '@milkdown/core';
export { InputRule } from '@milkdown/prose/inputrules';
// 변경 검토(충돌 시 두 기기 내용을 덩어리별로 합치기)
export { diff, startDiffReviewCmd, acceptAllDiffsCmd, clearDiffReviewCmd, getPendingChanges, diffPluginKey } from '@milkdown/kit/plugin/diff';
export { diffComponent, diffComponentConfig } from '@milkdown/kit/component/diff';
// :이름: → 이모지 (이미지 대신 기기 기본 이모지 문자로)
export { get as getEmoji } from 'node-emoji';
// 번호 목록 단계별 모양(1. → 가. → ①)
export { listItemBlockConfig } from '@milkdown/kit/component/list-item-block';
