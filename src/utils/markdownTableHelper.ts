export type MarkdownTableAlignment = 'left' | 'center' | 'right' | null;

export interface MarkdownTableContext {
  blockStart: number;
  blockEnd: number;
  rowIndex: number;
  colIndex: number;
  colCount: number;
  rows: string[][];
  alignments: MarkdownTableAlignment[];
}

export interface MarkdownTableEditResult {
  nextValue: string;
  nextStart: number;
  nextEnd: number;
}

const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE_RE = /^\s{0,3}(`{3,}|~{3,})\s*$/;
const DELIM_CELL_RE = /^:?-+:?$/;

function splitPipeCellsWithBounds(line: string): Array<{
  raw: string;
  content: string;
  startInLine: number;
  endInLine: number;
}> {
  const cells: Array<{
    raw: string;
    content: string;
    startInLine: number;
    endInLine: number;
  }> = [];

  const pipePositions: number[] = [];
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '\\') {
      i += 1;
      continue;
    }
    if (line[i] === '|') {
      pipePositions.push(i);
    }
  }

  if (pipePositions.length === 0) {
    return cells;
  }

  const trimmed = line.trim();
  const hasLeadingPipe = trimmed.startsWith('|');
  const hasTrailingPipe = trimmed.endsWith('|') && !trimmed.endsWith('\\|');

  const boundaries: Array<[number, number]> = [];
  if (hasLeadingPipe) {
    for (let i = 0; i < pipePositions.length - 1; i += 1) {
      boundaries.push([pipePositions[i] + 1, pipePositions[i + 1]]);
    }
    if (!hasTrailingPipe && pipePositions.length >= 1) {
      boundaries.push([pipePositions[pipePositions.length - 1] + 1, line.length]);
    }
  } else {
    boundaries.push([0, pipePositions[0]]);
    for (let i = 0; i < pipePositions.length - 1; i += 1) {
      boundaries.push([pipePositions[i] + 1, pipePositions[i + 1]]);
    }
    if (!hasTrailingPipe) {
      boundaries.push([pipePositions[pipePositions.length - 1] + 1, line.length]);
    }
  }

  for (const [startInLine, endInLine] of boundaries) {
    const raw = line.slice(startInLine, endInLine);
    cells.push({
      raw,
      content: raw.trim(),
      startInLine,
      endInLine,
    });
  }

  return cells;
}

function parseDelimiterAlignment(cell: string): MarkdownTableAlignment | 'invalid' {
  const trimmed = cell.trim();
  if (!DELIM_CELL_RE.test(trimmed)) {
    return 'invalid';
  }
  const left = trimmed.startsWith(':');
  const right = trimmed.endsWith(':');
  if (left && right) return 'center';
  if (left) return 'left';
  if (right) return 'right';
  return null;
}

function isInsideFenceAtLine(lines: readonly string[], targetLine: number): boolean {
  let activeChar: '`' | '~' | null = null;
  let activeLen = 0;
  for (let i = 0; i <= targetLine && i < lines.length; i += 1) {
    const line = lines[i];
    if (activeChar === null) {
      const m = FENCE_OPEN_RE.exec(line);
      if (m) {
        const ch = m[1][0] as '`' | '~';
        const rest = m[2] ?? '';
        if (!(ch === '`' && rest.includes('`'))) {
          activeChar = ch;
          activeLen = m[1].length;
        }
      }
    } else {
      const m = FENCE_CLOSE_RE.exec(line);
      if (m && m[1][0] === activeChar && m[1].length >= activeLen) {
        activeChar = null;
        activeLen = 0;
      }
    }
  }
  return activeChar !== null;
}

function isTableRowCandidate(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes('|')) {
    return false;
  }
  return splitPipeCellsWithBounds(line).length >= 2 || trimmed.startsWith('|');
}

export function detectMarkdownTableAtCursor(
  text: string,
  cursorPos: number
): MarkdownTableContext | null {
  const rawLines = text.split('\n');
  const lineRanges: Array<{ start: number; end: number; text: string }> = [];
  let offset = 0;
  for (let i = 0; i < rawLines.length; i += 1) {
    const lineText = rawLines[i];
    const start = offset;
    const end = start + lineText.length;
    lineRanges.push({ start, end, text: lineText });
    offset = end + 1;
  }

  let currentLine = lineRanges.length - 1;
  for (let i = 0; i < lineRanges.length; i += 1) {
    if (cursorPos <= lineRanges[i].end) {
      currentLine = i;
      break;
    }
  }

  if (isInsideFenceAtLine(rawLines, currentLine)) {
    return null;
  }
  if (!isTableRowCandidate(rawLines[currentLine])) {
    return null;
  }

  let startLine = currentLine;
  while (
    startLine > 0 &&
    !isInsideFenceAtLine(rawLines, startLine - 1) &&
    isTableRowCandidate(rawLines[startLine - 1])
  ) {
    startLine -= 1;
  }

  let endLine = currentLine;
  while (
    endLine + 1 < rawLines.length &&
    !isInsideFenceAtLine(rawLines, endLine + 1) &&
    isTableRowCandidate(rawLines[endLine + 1])
  ) {
    endLine += 1;
  }

  if (endLine - startLine + 1 < 2) {
    return null;
  }

  const parsedLines = rawLines
    .slice(startLine, endLine + 1)
    .map((line) => splitPipeCellsWithBounds(line));
  const delimCells = parsedLines[1];
  if (!delimCells || delimCells.length === 0) {
    return null;
  }

  const alignments: MarkdownTableAlignment[] = [];
  for (const cell of delimCells) {
    const aligned = parseDelimiterAlignment(cell.content);
    if (aligned === 'invalid') {
      return null;
    }
    alignments.push(aligned);
  }

  const colCount = Math.max(
    alignments.length,
    ...parsedLines.map((cells) => cells.length)
  );
  while (alignments.length < colCount) {
    alignments.push(null);
  }

  const rows: string[][] = parsedLines.map((cells) => {
    const row = cells.map((c) => c.content);
    while (row.length < colCount) {
      row.push('');
    }
    return row;
  });

  const rowIndex = currentLine - startLine;
  const cursorInLine = Math.max(0, cursorPos - lineRanges[currentLine].start);
  const currentCells = parsedLines[rowIndex] ?? [];
  let colIndex = 0;
  for (let i = 0; i < currentCells.length; i += 1) {
    if (cursorInLine <= currentCells[i].endInLine) {
      colIndex = i;
      break;
    }
    colIndex = i;
  }
  colIndex = Math.max(0, Math.min(colCount - 1, colIndex));

  return {
    blockStart: lineRanges[startLine].start,
    blockEnd: lineRanges[endLine].end,
    rowIndex,
    colIndex,
    colCount,
    rows,
    alignments,
  };
}

function getDisplayWidth(str: string): number {
  let w = 0;
  for (const ch of str) {
    const cp = ch.codePointAt(0) ?? 0;
    w += cp > 0xff ? 2 : 1;
  }
  return w;
}

function padDisplayEnd(str: string, targetWidth: number): string {
  const diff = Math.max(0, targetWidth - getDisplayWidth(str));
  return str + ' '.repeat(diff);
}

function buildDelimiterToken(
  alignment: MarkdownTableAlignment,
  width = 3,
  formatted = false
): string {
  if (!formatted) {
    if (alignment === 'center') return ':---:';
    if (alignment === 'left') return ':---';
    if (alignment === 'right') return '---:';
    return '---';
  }
  const safeWidth = Math.max(3, width);
  if (alignment === 'center') {
    return `:${'-'.repeat(Math.max(1, safeWidth - 2))}:`;
  }
  if (alignment === 'left') {
    return `:${'-'.repeat(Math.max(2, safeWidth - 1))}`;
  }
  if (alignment === 'right') {
    return `${'-'.repeat(Math.max(2, safeWidth - 1))}:`;
  }
  return '-'.repeat(safeWidth);
}

function renderMarkdownTable(
  rows: string[][],
  alignments: MarkdownTableAlignment[],
  formatted = false
): {
  markdown: string;
  cellRanges: Array<Array<{ start: number; end: number }>>;
} {
  const colCount = alignments.length;
  const colWidths = Array.from({ length: colCount }, () => 3);
  if (formatted) {
    rows.forEach((row, rIdx) => {
      if (rIdx === 1) return;
      for (let c = 0; c < colCount; c += 1) {
        colWidths[c] = Math.max(colWidths[c], getDisplayWidth(row[c] ?? ''));
      }
    });
  }

  const lines: string[] = [];
  const cellRanges: Array<Array<{ start: number; end: number }>> = [];
  let lineOffset = 0;

  rows.forEach((row, rIdx) => {
    const rowRanges: Array<{ start: number; end: number }> = [];
    let line = '|';
    for (let c = 0; c < colCount; c += 1) {
      const rawCell =
        rIdx === 1
          ? buildDelimiterToken(alignments[c] ?? null, formatted ? colWidths[c] : 3, formatted)
          : formatted
            ? padDisplayEnd(row[c] ?? '', colWidths[c])
            : (row[c] ?? '');
      const trimmedLen = (rIdx === 1 ? rawCell : (row[c] ?? '')).length;
      const cellContentStart = lineOffset + line.length + 1;
      rowRanges.push({
        start: cellContentStart,
        end: cellContentStart + trimmedLen,
      });
      line += ` ${rawCell} |`;
    }
    cellRanges.push(rowRanges);
    lines.push(line);
    lineOffset += line.length + 1;
  });

  return {
    markdown: lines.join('\n'),
    cellRanges,
  };
}

function applyTableEdit(
  text: string,
  ctx: MarkdownTableContext,
  nextRows: string[][],
  nextAlignments: MarkdownTableAlignment[],
  targetRow: number,
  targetCol: number,
  formatted: boolean,
  selectCellContent = false
): MarkdownTableEditResult {
  const { markdown, cellRanges } = renderMarkdownTable(
    nextRows,
    nextAlignments,
    formatted
  );
  const nextValue = text.slice(0, ctx.blockStart) + markdown + text.slice(ctx.blockEnd);
  const safeRow = Math.max(0, Math.min(cellRanges.length - 1, targetRow));
  const safeCol = Math.max(0, Math.min(nextAlignments.length - 1, targetCol));
  const targetRange = cellRanges[safeRow]?.[safeCol];
  const nextStart = targetRange ? ctx.blockStart + targetRange.start : ctx.blockStart;
  const nextEnd =
    selectCellContent && targetRange
      ? ctx.blockStart + targetRange.end
      : nextStart;
  return { nextValue, nextStart, nextEnd };
}

export function setMarkdownTableColumnAlignment(
  text: string,
  ctx: MarkdownTableContext,
  alignment: Exclude<MarkdownTableAlignment, null>
): MarkdownTableEditResult {
  const nextAlignments = ctx.alignments.map((a, idx) =>
    idx === ctx.colIndex ? alignment : a
  );
  return applyTableEdit(text, ctx, ctx.rows, nextAlignments, ctx.rowIndex, ctx.colIndex, false);
}

export function insertMarkdownTableRowAfter(
  text: string,
  ctx: MarkdownTableContext
): MarkdownTableEditResult {
  const insertIdx = ctx.rowIndex === 0 ? 2 : ctx.rowIndex + 1;
  const emptyRow = Array.from({ length: ctx.colCount }, () => '');
  const nextRows = [
    ...ctx.rows.slice(0, insertIdx),
    emptyRow,
    ...ctx.rows.slice(insertIdx),
  ];
  return applyTableEdit(text, ctx, nextRows, ctx.alignments, insertIdx, 0, false);
}

export function insertMarkdownTableColAfter(
  text: string,
  ctx: MarkdownTableContext
): MarkdownTableEditResult {
  const insertCol = ctx.colIndex + 1;
  const nextAlignments: MarkdownTableAlignment[] = [
    ...ctx.alignments.slice(0, insertCol),
    null,
    ...ctx.alignments.slice(insertCol),
  ];
  const nextRows = ctx.rows.map((row, rIdx) => {
    const val = rIdx === 1 ? '---' : '';
    return [...row.slice(0, insertCol), val, ...row.slice(insertCol)];
  });
  return applyTableEdit(text, ctx, nextRows, nextAlignments, ctx.rowIndex, insertCol, false);
}

export function formatMarkdownTable(
  text: string,
  ctx: MarkdownTableContext
): MarkdownTableEditResult {
  return applyTableEdit(
    text,
    ctx,
    ctx.rows,
    ctx.alignments,
    ctx.rowIndex,
    ctx.colIndex,
    true,
    true
  );
}

export function moveMarkdownTableCell(
  text: string,
  ctx: MarkdownTableContext,
  direction: 1 | -1
): MarkdownTableEditResult | null {
  let targetRow = ctx.rowIndex;
  let targetCol = ctx.colIndex + direction;

  if (targetCol >= ctx.colCount) {
    targetCol = 0;
    targetRow += 1;
    if (targetRow === 1) {
      targetRow = 2;
    }
    if (targetRow >= ctx.rows.length) {
      const emptyRow = Array.from({ length: ctx.colCount }, () => '');
      const nextRows = [...ctx.rows, emptyRow];
      return applyTableEdit(text, ctx, nextRows, ctx.alignments, nextRows.length - 1, 0, false);
    }
  } else if (targetCol < 0) {
    targetCol = ctx.colCount - 1;
    targetRow -= 1;
    if (targetRow === 1) {
      targetRow = 0;
    }
    if (targetRow < 0) {
      return null;
    }
  }

  // 既存テキストを変更せず、セル位置だけを計算して選択する
  const rawLines = text.slice(ctx.blockStart, ctx.blockEnd).split('\n');
  let lineOffset = ctx.blockStart;
  for (let i = 0; i < targetRow; i += 1) {
    lineOffset += rawLines[i].length + 1;
  }
  const cells = splitPipeCellsWithBounds(rawLines[targetRow] ?? '');
  const targetCell = cells[targetCol];
  if (!targetCell) {
    return null;
  }
  const leadingSpaces = targetCell.raw.length - targetCell.raw.trimStart().length;
  const start = lineOffset + targetCell.startInLine + leadingSpaces;
  const end = start + targetCell.content.length;
  return {
    nextValue: text,
    nextStart: start,
    nextEnd: end,
  };
}
