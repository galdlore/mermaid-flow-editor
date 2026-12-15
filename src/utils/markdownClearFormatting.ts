export interface TextEditResult {
  nextValue: string;
  nextStart: number;
  nextEnd: number;
}

const QUOTE_PREFIX_RE = /^\s*(?:>\s?)+/;
const HEADING_PREFIX_RE = /^\s*#{1,6}\s+/;
const TASK_LIST_PREFIX_RE = /^\s*[-*+]\s+\[[ xX]\]\s+/;
const BULLET_LIST_PREFIX_RE = /^\s*[-*+]\s+/;
const ORDERED_LIST_PREFIX_RE = /^\s*\d+\.\s+/;

const BLOCK_PREFIX_CAPTURE_RE =
  /^(\s*)(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/;

/**
 * 行頭のブロック記法（引用・見出し・タスクリスト・箇条書き・番号付きリスト）をすべて取り除く。
 */
export function stripBlockPrefixesFromLine(line: string): string {
  let current = line;
  while (true) {
    let next = current;
    next = next.replace(QUOTE_PREFIX_RE, '');
    next = next.replace(HEADING_PREFIX_RE, '');
    next = next.replace(TASK_LIST_PREFIX_RE, '');
    next = next.replace(BULLET_LIST_PREFIX_RE, '');
    next = next.replace(ORDERED_LIST_PREFIX_RE, '');
    if (next === current) {
      return next;
    }
    current = next;
  }
}

/**
 * テキスト内のインライン Markdown 装飾を解除する。
 */
export function stripInlineMarkdownFormatting(text: string): string {
  let current = text;
  for (let i = 0; i < 5; i += 1) {
    const next = current
      .replace(/\[([^\]]+)\]\([^)\n]+\)/g, '$1')
      .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
      .replace(/___([^_]+)___/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/\*([^*\n]+)\*/g, '$1')
      .replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/==([^=]+)==/g, '$1')
      .replace(/`([^`\n]+)`/g, '$1');
    if (next === current) {
      break;
    }
    current = next;
  }
  return current;
}

/**
 * 2ペイン編集モードで選択範囲または現在行の書式をクリアする編集結果を計算する。
 */
export function computeClearFormattingEdit(
  value: string,
  selectionStart: number,
  selectionEnd: number
): TextEditResult {
  const start = Math.max(0, Math.min(selectionStart, selectionEnd));
  const end = Math.min(value.length, Math.max(selectionStart, selectionEnd));

  if (start === end) {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const rawLineEnd = value.indexOf('\n', start);
    const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;
    const target = value.slice(lineStart, lineEnd);
    const cleaned = stripInlineMarkdownFormatting(
      stripBlockPrefixesFromLine(target)
    );
    const delta = target.length - cleaned.length;
    const nextCursor = Math.max(
      lineStart,
      Math.min(lineStart + cleaned.length, start - delta)
    );
    return {
      nextValue: value.slice(0, lineStart) + cleaned + value.slice(lineEnd),
      nextStart: nextCursor,
      nextEnd: nextCursor,
    };
  }

  const target = value.slice(start, end);
  const startsAtLineStart = start === 0 || value[start - 1] === '\n';
  const hasNewline = target.includes('\n');

  let cleaned: string;
  if (startsAtLineStart || hasNewline) {
    const lines = target.split('\n');
    const strippedLines = lines.map((line, index) => {
      const blockCleared =
        index === 0 && !startsAtLineStart ? line : stripBlockPrefixesFromLine(line);
      return stripInlineMarkdownFormatting(blockCleared);
    });
    cleaned = strippedLines.join('\n');
  } else {
    cleaned = stripInlineMarkdownFormatting(target);
  }

  return {
    nextValue: value.slice(0, start) + cleaned + value.slice(end),
    nextStart: start,
    nextEnd: start + cleaned.length,
  };
}

function isSameBlockPrefixKind(existing: string, targetPrefix: string): boolean {
  if (/^#{1,6}\s+$/.test(targetPrefix)) {
    return (
      /^#{1,6}\s+$/.test(existing) &&
      existing.trim() === targetPrefix.trim()
    );
  }
  if (/^[-*+]\s+\[[ xX]\]\s+$/.test(targetPrefix)) {
    return /^[-*+]\s+\[[ xX]\]\s+$/.test(existing);
  }
  if (/^[-*+]\s+$/.test(targetPrefix)) {
    return (
      /^[-*+]\s+$/.test(existing) &&
      !/^[-*+]\s+\[[ xX]\]\s+$/.test(existing)
    );
  }
  if (/^\d+\.\s+$/.test(targetPrefix)) {
    return /^\d+\.\s+$/.test(existing);
  }
  return existing === targetPrefix;
}

/**
 * 2ペイン編集モードで見出し・リスト接頭辞を切り替え、重複させずに置換またはトグル解除する。
 */
export function computeBlockPrefixToggleEdit(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  prefix: string
): TextEditResult {
  const start = Math.max(0, Math.min(selectionStart, selectionEnd));
  const end = Math.min(value.length, Math.max(selectionStart, selectionEnd));

  if (start === end) {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const rawLineEnd = value.indexOf('\n', start);
    const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;
    const line = value.slice(lineStart, lineEnd);
    const match = BLOCK_PREFIX_CAPTURE_RE.exec(line);

    if (!match) {
      const nextValue =
        value.slice(0, lineStart) + prefix + value.slice(lineStart);
      const nextCursor = start + prefix.length;
      return {
        nextValue,
        nextStart: nextCursor,
        nextEnd: nextCursor,
      };
    }

    const indent = match[1];
    const existing = match[2];
    const rest = line.slice(match[0].length);
    const sameKind = isSameBlockPrefixKind(existing, prefix);
    const newLine = sameKind ? indent + rest : indent + prefix + rest;
    const delta = newLine.length - line.length;
    const minCursor = sameKind
      ? lineStart + indent.length
      : lineStart + indent.length + prefix.length;
    const nextCursor = Math.max(
      minCursor,
      Math.min(lineStart + newLine.length, start + delta)
    );

    return {
      nextValue: value.slice(0, lineStart) + newLine + value.slice(lineEnd),
      nextStart: nextCursor,
      nextEnd: nextCursor,
    };
  }

  const blockStart = value.lastIndexOf('\n', start - 1) + 1;
  const effectiveEnd =
    end > start && value[end - 1] === '\n' ? end - 1 : end;
  const rawBlockEnd = value.indexOf('\n', effectiveEnd);
  const blockEnd = rawBlockEnd === -1 ? value.length : rawBlockEnd;
  const lines = value.slice(blockStart, blockEnd).split('\n');

  const allSameKind = lines.every((line) => {
    const m = BLOCK_PREFIX_CAPTURE_RE.exec(line);
    return Boolean(m && isSameBlockPrefixKind(m[2], prefix));
  });

  const nextLines = lines.map((line) => {
    const match = BLOCK_PREFIX_CAPTURE_RE.exec(line);
    if (!match) {
      return prefix + line;
    }
    const indent = match[1];
    const existing = match[2];
    const rest = line.slice(match[0].length);
    if (allSameKind) {
      return indent + rest;
    }
    return indent + prefix + rest;
  });

  const joined = nextLines.join('\n');
  return {
    nextValue: value.slice(0, blockStart) + joined + value.slice(blockEnd),
    nextStart: blockStart,
    nextEnd: blockStart + joined.length,
  };
}
