export interface RectCell {
  line: number;
  col: number;
}

export interface RectangularSelection {
  anchor: RectCell;
  focus: RectCell;
}

export interface NormalizedRect {
  startLine: number;
  endLine: number;
  startCol: number;
  endCol: number;
}

export interface LineCharSpan {
  startChar: number;
  endChar: number;
  text: string;
}

export interface RectangularEditResult {
  nextValue: string;
  nextSelection: RectangularSelection;
}

function splitLinesPreservingCr(value: string): {
  lines: string[];
  crs: string[];
  defaultCr: string;
} {
  const rawParts = value.split('\n');
  const crs = rawParts.map((part) => (part.endsWith('\r') ? '\r' : ''));
  const lines = rawParts.map((part, idx) =>
    crs[idx] ? part.slice(0, -1) : part
  );
  const defaultCr = crs.some((cr) => cr === '\r') ? '\r' : '';
  return { lines, crs, defaultCr };
}

function joinLinesPreservingCr(
  lines: readonly string[],
  crs: readonly string[],
  defaultCr: string
): string {
  return lines.map((line, idx) => line + (crs[idx] ?? defaultCr)).join('\n');
}

/**
 * 1文字（コードポイント）の等幅表示桁数を返す。
 * タブは tabSize ごとのタブストップ幅、全角・絵文字は 2、その他は 1 とする。
 */
export function getCharDisplayWidth(
  codePoint: number,
  currentCol: number,
  tabSize: number
): number {
  const safeTab = Math.max(1, Math.floor(tabSize));
  if (codePoint === 9) {
    return safeTab - (currentCol % safeTab);
  }
  if (codePoint > 0x2e7f) {
    return 2;
  }
  return 1;
}

/**
 * 矩形選択範囲の開始・終了行および開始・終了列を昇順に正規化する。
 */
export function normalizeRectSelection(
  selection: RectangularSelection
): NormalizedRect {
  const anchorLine = Math.max(0, Math.floor(selection.anchor.line));
  const focusLine = Math.max(0, Math.floor(selection.focus.line));
  const anchorCol = Math.max(0, Math.floor(selection.anchor.col));
  const focusCol = Math.max(0, Math.floor(selection.focus.col));

  return {
    startLine: Math.min(anchorLine, focusLine),
    endLine: Math.max(anchorLine, focusLine),
    startCol: Math.min(anchorCol, focusCol),
    endCol: Math.max(anchorCol, focusCol),
  };
}

/**
 * 1行文字列内の指定UTF-16文字位置までの表示桁数を算出する。
 */
export function getLineVisualColumn(
  line: string,
  charIndex: number,
  tabSize: number
): number {
  const clampedChar = Math.max(0, Math.min(charIndex, line.length));
  let col = 0;
  let i = 0;
  while (i < clampedChar) {
    const cp = line.codePointAt(i);
    if (cp === undefined) {
      break;
    }
    const step = cp > 0xffff ? 2 : 1;
    col += getCharDisplayWidth(cp, col, tabSize);
    i += step;
  }
  return col;
}

/**
 * 1行文字列に対して表示桁範囲 `[startCol, endCol)` に対応する UTF-16 文字範囲と文字列を返す。
 */
export function resolveLineCharSpan(
  line: string,
  startCol: number,
  endCol: number,
  tabSize: number
): LineCharSpan {
  const targetStart = Math.max(0, startCol);
  const targetEnd = Math.max(targetStart, endCol);

  if (targetStart === targetEnd) {
    let col = 0;
    let i = 0;
    let caretChar = line.length;
    while (i < line.length) {
      const cp = line.codePointAt(i);
      if (cp === undefined) {
        break;
      }
      const step = cp > 0xffff ? 2 : 1;
      const w = getCharDisplayWidth(cp, col, tabSize);
      if (targetStart <= col + w / 2) {
        caretChar = i;
        break;
      }
      col += w;
      i += step;
    }
    return { startChar: caretChar, endChar: caretChar, text: '' };
  }

  let startChar = line.length;
  let endChar = line.length;
  let foundStart = false;
  let col = 0;
  let i = 0;

  while (i < line.length) {
    const cp = line.codePointAt(i);
    if (cp === undefined) {
      break;
    }
    const step = cp > 0xffff ? 2 : 1;
    const w = getCharDisplayWidth(cp, col, tabSize);
    const midCol = col + w / 2;

    if (!foundStart && midCol >= targetStart) {
      startChar = i;
      endChar = i;
      foundStart = true;
    }
    if (foundStart) {
      if (midCol <= targetEnd) {
        endChar = i + step;
      } else {
        break;
      }
    }

    col += w;
    i += step;
  }

  if (!foundStart) {
    return { startChar: line.length, endChar: line.length, text: '' };
  }

  return {
    startChar,
    endChar,
    text: line.slice(startChar, endChar),
  };
}

/**
 * テキスト全体の文字オフセットから行番号と表示桁番号を算出する。
 */
export function offsetToRectCell(
  value: string,
  offset: number,
  tabSize: number
): RectCell {
  const clamped = Math.max(0, Math.min(offset, value.length));
  const before = value.slice(0, clamped);
  const lastNewline = before.lastIndexOf('\n');
  if (lastNewline === -1) {
    const lineText = before.endsWith('\r') ? before.slice(0, -1) : before;
    return {
      line: 0,
      col: getLineVisualColumn(lineText, lineText.length, tabSize),
    };
  }

  let line = 0;
  for (let i = 0; i <= lastNewline; i += 1) {
    if (before.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  const rawLineSlice = before.slice(lastNewline + 1);
  const lineText = rawLineSlice.endsWith('\r')
    ? rawLineSlice.slice(0, -1)
    : rawLineSlice;
  return {
    line,
    col: getLineVisualColumn(lineText, lineText.length, tabSize),
  };
}

/**
 * 矩形選択範囲のテキストを改行区切りで抽出する（クリップボードコピー用）。
 */
export function extractRectangularText(
  value: string,
  selection: RectangularSelection,
  tabSize: number
): string {
  const { lines } = splitLinesPreservingCr(value);
  const norm = normalizeRectSelection(selection);
  const maxLine = Math.max(0, lines.length - 1);
  const fromLine = Math.min(norm.startLine, maxLine);
  const toLine = Math.min(norm.endLine, maxLine);

  const extracted: string[] = [];
  for (let lineIdx = fromLine; lineIdx <= toLine; lineIdx += 1) {
    const span = resolveLineCharSpan(
      lines[lineIdx] ?? '',
      norm.startCol,
      norm.endCol,
      tabSize
    );
    extracted.push(span.text);
  }
  return extracted.join('\n');
}

/**
 * 矩形選択範囲を削除する。幅0の縦カーソル状態では mode に応じて前後1列を削除する。
 */
export function deleteRectangularSelection(
  value: string,
  selection: RectangularSelection,
  tabSize: number,
  mode: 'selection' | 'backward' | 'forward' = 'selection'
): RectangularEditResult {
  const { lines, crs, defaultCr } = splitLinesPreservingCr(value);
  const norm = normalizeRectSelection(selection);
  const maxLine = Math.max(0, lines.length - 1);
  const fromLine = Math.min(norm.startLine, maxLine);
  const toLine = Math.min(norm.endLine, maxLine);

  let delStartCol = norm.startCol;
  let delEndCol = norm.endCol;
  if (delStartCol === delEndCol) {
    if (mode === 'backward') {
      if (delStartCol > 0) {
        delStartCol -= 1;
      }
    } else if (mode === 'forward') {
      delEndCol += 1;
    }
  }

  for (let lineIdx = fromLine; lineIdx <= toLine; lineIdx += 1) {
    const line = lines[lineIdx] ?? '';
    const span = resolveLineCharSpan(line, delStartCol, delEndCol, tabSize);
    if (span.endChar > span.startChar) {
      lines[lineIdx] = line.slice(0, span.startChar) + line.slice(span.endChar);
    }
  }

  return {
    nextValue: joinLinesPreservingCr(lines, crs, defaultCr),
    nextSelection: {
      anchor: { line: fromLine, col: delStartCol },
      focus: { line: toLine, col: delStartCol },
    },
  };
}

function replaceLineSpanWithPadding(
  line: string,
  startCol: number,
  endCol: number,
  insertText: string,
  tabSize: number
): string {
  const span = resolveLineCharSpan(line, startCol, endCol, tabSize);
  const lineWidth = getLineVisualColumn(line, line.length, tabSize);
  if (insertText.length > 0 && lineWidth < startCol) {
    const pad = ' '.repeat(startCol - lineWidth);
    return line + pad + insertText;
  }
  return line.slice(0, span.startChar) + insertText + line.slice(span.endChar);
}

/**
 * 矩形選択範囲へ単一行または複数行テキストを挿入・置換する。
 */
export function replaceRectangularSelection(
  value: string,
  selection: RectangularSelection,
  insertedText: string,
  tabSize: number
): RectangularEditResult {
  const { lines, crs, defaultCr } = splitLinesPreservingCr(value);
  const norm = normalizeRectSelection(selection);
  const maxLine = Math.max(0, lines.length - 1);
  const fromLine = Math.min(norm.startLine, maxLine);
  const toLine = Math.min(norm.endLine, maxLine);

  const insertedLines = insertedText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  if (insertedLines.length === 1) {
    const fragment = insertedLines[0];
    for (let lineIdx = fromLine; lineIdx <= toLine; lineIdx += 1) {
      lines[lineIdx] = replaceLineSpanWithPadding(
        lines[lineIdx] ?? '',
        norm.startCol,
        norm.endCol,
        fragment,
        tabSize
      );
    }
    const nextCol =
      norm.startCol + getLineVisualColumn(fragment, fragment.length, tabSize);
    return {
      nextValue: joinLinesPreservingCr(lines, crs, defaultCr),
      nextSelection: {
        anchor: { line: fromLine, col: nextCol },
        focus: { line: toLine, col: nextCol },
      },
    };
  }

  for (let i = 0; i < insertedLines.length; i += 1) {
    const lineIdx = fromLine + i;
    while (lineIdx >= lines.length) {
      lines.push('');
      crs.push(defaultCr);
    }
    lines[lineIdx] = replaceLineSpanWithPadding(
      lines[lineIdx],
      norm.startCol,
      norm.endCol,
      insertedLines[i],
      tabSize
    );
  }

  const endCoveredLine = fromLine + insertedLines.length - 1;
  for (let lineIdx = endCoveredLine + 1; lineIdx <= toLine; lineIdx += 1) {
    const line = lines[lineIdx] ?? '';
    const span = resolveLineCharSpan(line, norm.startCol, norm.endCol, tabSize);
    if (span.endChar > span.startChar) {
      lines[lineIdx] = line.slice(0, span.startChar) + line.slice(span.endChar);
    }
  }

  const lastFragment = insertedLines[insertedLines.length - 1];
  const lastCol =
    norm.startCol + getLineVisualColumn(lastFragment, lastFragment.length, tabSize);

  return {
    nextValue: joinLinesPreservingCr(lines, crs, defaultCr),
    nextSelection: {
      anchor: { line: fromLine, col: lastCol },
      focus: { line: endCoveredLine, col: lastCol },
    },
  };
}

/**
 * 矩形選択範囲の行数・列数および有効な選択範囲があるかを返す。
 */
export function getRectangularSelectionMetrics(
  selection: RectangularSelection | null
): { rows: number; cols: number; hasArea: boolean } {
  if (!selection) {
    return { rows: 0, cols: 0, hasArea: false };
  }
  const norm = normalizeRectSelection(selection);
  const rows = norm.endLine - norm.startLine + 1;
  const cols = norm.endCol - norm.startCol;
  return {
    rows,
    cols,
    hasArea: cols > 0 || rows > 1,
  };
}
