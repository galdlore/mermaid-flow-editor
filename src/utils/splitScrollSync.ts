export interface ScrollAnchor {
  leftY: number;
  rightY: number;
}

/**
 * 1行のMarkdownテキストが等幅テキストエリアで占める表示桁数を見積もる。
 * タブは `tabSize`、全角・東アジア文字はおおむね2桁、半角文字は1桁として扱う。
 */
export function estimateLineDisplayColumns(line: string, tabSize: number): number {
  const safeTab = Math.max(1, tabSize);
  let cols = 0;
  for (let i = 0; i < line.length; i += 1) {
    const code = line.charCodeAt(i);
    if (code === 9) {
      cols += safeTab;
    } else if (code > 0x2e7f) {
      cols += 2;
    } else {
      cols += 1;
    }
  }
  return cols;
}

/**
 * テキストエリア内の各論理行(1行目=index 0)の先頭Y座標(padding除くコンテンツ基準)を算出する。
 * 折り返し行数を考慮した上で実際の `actualContentHeight` に正規化し、累積誤差を防ぐ。
 */
export function computeLineVisualTops(
  markdown: string,
  contentWidth: number,
  fontSize: number,
  actualContentHeight: number,
  tabSize: number
): number[] {
  const lines = markdown.split(/\r?\n/);
  const lineCount = lines.length;
  const cumRows = new Array<number>(lineCount + 1);
  cumRows[0] = 0;

  const canEstimateWrap = contentWidth > 0 && fontSize > 0;
  const colsPerLine = canEstimateWrap
    ? Math.max(8, Math.floor(contentWidth / (fontSize * 0.56)))
    : 0;

  for (let i = 0; i < lineCount; i += 1) {
    const visualRows = canEstimateWrap
      ? Math.max(1, Math.ceil(estimateLineDisplayColumns(lines[i], tabSize) / colsPerLine))
      : 1;
    cumRows[i + 1] = cumRows[i] + visualRows;
  }

  const totalVisualRows = cumRows[lineCount];
  const rowHeight =
    actualContentHeight > 0 && totalVisualRows > 0
      ? actualContentHeight / totalVisualRows
      : Math.max(1, fontSize * 1.65);

  const tops = new Array<number>(lineCount);
  for (let i = 0; i < lineCount; i += 1) {
    tops[i] = cumRows[i] * rowHeight;
  }
  return tops;
}

/**
 * 収集した `(leftY, rightY)` ペアから、先頭 `(0, 0)` と末尾 `(leftMaxScroll, rightMaxScroll)` を持つ
 * 狭義単調増加アンカー列を構築する。順序逆転や重複点は自動的に除外する。
 */
export function buildScrollAnchors(
  rawPairs: ReadonlyArray<ScrollAnchor>,
  leftMaxScroll: number,
  rightMaxScroll: number
): ScrollAnchor[] {
  if (leftMaxScroll <= 0 || rightMaxScroll <= 0) {
    return [{ leftY: 0, rightY: 0 }];
  }

  const sorted = [...rawPairs].sort((a, b) =>
    a.leftY !== b.leftY ? a.leftY - b.leftY : a.rightY - b.rightY
  );

  const anchors: ScrollAnchor[] = [{ leftY: 0, rightY: 0 }];

  for (const pair of sorted) {
    if (!Number.isFinite(pair.leftY) || !Number.isFinite(pair.rightY)) {
      continue;
    }
    const leftY = Math.min(leftMaxScroll, Math.max(0, pair.leftY));
    const rightY = Math.min(rightMaxScroll, Math.max(0, pair.rightY));
    const prev = anchors[anchors.length - 1];
    if (
      leftY > prev.leftY + 0.5 &&
      rightY > prev.rightY + 0.5 &&
      leftY < leftMaxScroll - 0.5 &&
      rightY < rightMaxScroll - 0.5
    ) {
      anchors.push({ leftY, rightY });
    }
  }

  anchors.push({ leftY: leftMaxScroll, rightY: rightMaxScroll });
  return anchors;
}

/**
 * 単調増加アンカー列を使って `scrollTop` を対応ペインのスクロール位置へ区間線形補間する。
 */
export function interpolateScrollPosition(
  scrollTop: number,
  anchors: ReadonlyArray<ScrollAnchor>,
  direction: 'leftToRight' | 'rightToLeft'
): number {
  if (anchors.length <= 1) {
    return 0;
  }

  const srcKey = direction === 'leftToRight' ? 'leftY' : 'rightY';
  const dstKey = direction === 'leftToRight' ? 'rightY' : 'leftY';

  const firstSrc = anchors[0][srcKey];
  const lastIndex = anchors.length - 1;
  const lastSrc = anchors[lastIndex][srcKey];

  if (scrollTop <= firstSrc) {
    return anchors[0][dstKey];
  }
  if (scrollTop >= lastSrc) {
    return anchors[lastIndex][dstKey];
  }

  let lo = 0;
  let hi = lastIndex;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid][srcKey] <= scrollTop) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = anchors[lo];
  const b = anchors[hi];
  const span = b[srcKey] - a[srcKey];
  if (span <= 0) {
    return a[dstKey];
  }
  const ratio = (scrollTop - a[srcKey]) / span;
  return a[dstKey] + ratio * (b[dstKey] - a[dstKey]);
}

function parseCssPx(raw: string | undefined, fallback: number): number {
  if (!raw) {
    return fallback;
  }
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * 左テキストエリアと右プレビューDOMから `[data-source-line]` 要素を走査し、
 * スクロール同期に用いるアンカーペア配列を生成する。
 */
export function collectPreviewSourceAnchors(
  textarea: HTMLTextAreaElement,
  previewScrollEl: HTMLElement,
  markdown: string,
  tabSize: number
): ScrollAnchor[] {
  const leftMaxScroll = Math.max(0, textarea.scrollHeight - textarea.clientHeight);
  const rightMaxScroll = Math.max(0, previewScrollEl.scrollHeight - previewScrollEl.clientHeight);
  if (leftMaxScroll <= 0 || rightMaxScroll <= 0) {
    return [{ leftY: 0, rightY: 0 }];
  }

  const taStyle =
    typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(textarea)
      : null;
  const previewStyle =
    typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(previewScrollEl)
      : null;

  const taPadTop = parseCssPx(taStyle?.paddingTop, 16);
  const taPadBottom = parseCssPx(taStyle?.paddingBottom, 16);
  const taPadLeft = parseCssPx(taStyle?.paddingLeft, 16);
  const taPadRight = parseCssPx(taStyle?.paddingRight, 16);
  const fontSize = parseCssPx(taStyle?.fontSize, 14);
  const previewPadTop = parseCssPx(previewStyle?.paddingTop, 18);

  const contentWidth = Math.max(0, textarea.clientWidth - taPadLeft - taPadRight);
  const actualContentHeight = Math.max(0, textarea.scrollHeight - taPadTop - taPadBottom);
  const lineTops = computeLineVisualTops(
    markdown,
    contentWidth,
    fontSize,
    actualContentHeight,
    tabSize
  );

  const previewRect = previewScrollEl.getBoundingClientRect();
  const sourceElements = previewScrollEl.querySelectorAll<HTMLElement>('[data-source-line]');
  const rawPairs: ScrollAnchor[] = [];

  for (const el of Array.from(sourceElements)) {
    if (el.closest('.footnotes, [data-footnotes]')) {
      continue;
    }
    const line = Number.parseInt(el.dataset.sourceLine ?? '', 10);
    if (!Number.isFinite(line) || line < 1 || line > lineTops.length) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      continue;
    }
    const rightY = Math.max(
      0,
      rect.top - previewRect.top + previewScrollEl.scrollTop - previewPadTop
    );
    const leftY = lineTops[line - 1];
    rawPairs.push({ leftY, rightY });
  }

  return buildScrollAnchors(rawPairs, leftMaxScroll, rightMaxScroll);
}
