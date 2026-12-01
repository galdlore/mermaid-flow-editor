import type { BlockKind, BuilderBlock, QuantifierKind, RegexLanguage } from './types';

const META_CHARS = /[.*+?^${}()|[\]\\]/g;
const GROUP_NAME_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export const BLOCK_LABELS: Record<BlockKind, string> = {
  anchor_start: '行頭 / 先頭 (^)',
  anchor_end: '行末 / 末尾 ($)',
  word_boundary: '単語境界 (\\b)',
  non_word_boundary: '非単語境界 (\\B)',
  literal: '固定文字列',
  alnum: '半角英数字 [A-Za-z0-9]',
  alnum_hyphen: '半角英数字とハイフン [A-Za-z0-9-]',
  alpha: '半角英字 [A-Za-z]',
  digit: '半角数字 \\d',
  whitespace: '空白文字 \\s',
  any: '任意の1文字 .',
  hiragana: 'ひらがな [ぁ-ん]',
  katakana: 'カタカナ [ァ-ヶー]',
  custom_class: 'カスタム文字クラス',
  or_choices: '選択肢 (a|b)',
  capture_group: 'キャプチャグループ',
  lookahead_pos: '肯定先読み (?=...)',
  lookahead_neg: '否定先読み (?!...)',
  lookbehind_pos: '肯定後読み (?<=...)',
  lookbehind_neg: '否定後読み (?<!...)',
  raw: '自由入力',
};

export const BLOCK_LABELS_EN: Record<BlockKind, string> = {
  anchor_start: 'Line / String Start (^)',
  anchor_end: 'Line / String End ($)',
  word_boundary: 'Word Boundary (\\b)',
  non_word_boundary: 'Non-word Boundary (\\B)',
  literal: 'Literal Text',
  alnum: 'Alphanumeric [A-Za-z0-9]',
  alnum_hyphen: 'Alphanumeric + Hyphen [A-Za-z0-9-]',
  alpha: 'Letters [A-Za-z]',
  digit: 'Digit \\d',
  whitespace: 'Whitespace \\s',
  any: 'Any Character .',
  hiragana: 'Hiragana [ぁ-ん]',
  katakana: 'Katakana [ァ-ヶー]',
  custom_class: 'Custom Character Class',
  or_choices: 'Choices (a|b)',
  capture_group: 'Capture Group',
  lookahead_pos: 'Positive Lookahead (?=...)',
  lookahead_neg: 'Negative Lookahead (?!...)',
  lookbehind_pos: 'Positive Lookbehind (?<=...)',
  lookbehind_neg: 'Negative Lookbehind (?<!...)',
  raw: 'Raw Expression',
};

export function getBlockLabels(lang: RegexLanguage): Record<BlockKind, string> {
  return lang === 'en' ? BLOCK_LABELS_EN : BLOCK_LABELS;
}

export const BLOCK_VALUE_PLACEHOLDERS: Partial<Record<BlockKind, string>> = {
  literal: '例: ERROR:',
  custom_class: '例: A-Z0-9_-',
  or_choices: 'カンマまたは改行区切り 例: jpg, png, webp',
  capture_group: String.raw`例: \d{4}-\d{2}-\d{2}`,
  lookahead_pos: '直後に続く正規表現 例: px',
  lookahead_neg: '直後に続かない正規表現 例: _test',
  lookbehind_pos: String.raw`直前にある正規表現 例: ERROR:\s`,
  lookbehind_neg: String.raw`直前にない正規表現 例: WARN:\s`,
  raw: String.raw`例: [a-f0-9]{8}`,
};

export const BLOCK_VALUE_PLACEHOLDERS_EN: Partial<Record<BlockKind, string>> = {
  literal: 'e.g. ERROR:',
  custom_class: 'e.g. A-Z0-9_-',
  or_choices: 'Comma or newline separated, e.g. jpg, png, webp',
  capture_group: String.raw`e.g. \d{4}-\d{2}-\d{2}`,
  lookahead_pos: 'Must be followed by, e.g. px',
  lookahead_neg: 'Must NOT be followed by, e.g. _test',
  lookbehind_pos: String.raw`Must be preceded by, e.g. ERROR:\s`,
  lookbehind_neg: String.raw`Must NOT be preceded by, e.g. WARN:\s`,
  raw: String.raw`e.g. [a-f0-9]{8}`,
};

export function getBlockValuePlaceholders(
  lang: RegexLanguage
): Partial<Record<BlockKind, string>> {
  return lang === 'en' ? BLOCK_VALUE_PLACEHOLDERS_EN : BLOCK_VALUE_PLACEHOLDERS;
}

export function needValueInput(kind: BlockKind): boolean {
  return (
    kind === 'literal' ||
    kind === 'custom_class' ||
    kind === 'or_choices' ||
    kind === 'capture_group' ||
    kind === 'lookahead_pos' ||
    kind === 'lookahead_neg' ||
    kind === 'lookbehind_pos' ||
    kind === 'lookbehind_neg' ||
    kind === 'raw'
  );
}

export function escapeRegexLiteral(text: string): string {
  return text.replace(META_CHARS, '\\$&');
}

export function formatQuantifier(
  kind: QuantifierKind,
  min?: number,
  max?: number,
  lazy?: boolean
): string {
  let suffix = '';
  switch (kind) {
    case '1':
      return '';
    case '0+':
      suffix = '*';
      break;
    case '1+':
      suffix = '+';
      break;
    case '0-1':
      suffix = '?';
      break;
    case 'exact': {
      const n = Math.max(0, Math.floor(min ?? 1));
      suffix = `{${n}}`;
      break;
    }
    case 'range': {
      const lo = Math.max(0, Math.floor(min ?? 0));
      if (max === undefined || Number.isNaN(max)) {
        suffix = `{${lo},}`;
      } else {
        const hi = Math.max(lo, Math.floor(max));
        suffix = `{${lo},${hi}}`;
      }
      break;
    }
  }
  if (lazy && suffix !== '') {
    suffix += '?';
  }
  return suffix;
}

export function isAnchorBlock(kind: BuilderBlock['kind']): boolean {
  return (
    kind === 'anchor_start' ||
    kind === 'anchor_end' ||
    kind === 'word_boundary' ||
    kind === 'non_word_boundary' ||
    kind === 'lookahead_pos' ||
    kind === 'lookahead_neg' ||
    kind === 'lookbehind_pos' ||
    kind === 'lookbehind_neg'
  );
}

/**
 * 式のトップレベル（括弧や文字クラスの外）に `|` があるか判定する。
 */
export function hasTopLevelAlternation(expr: string): boolean {
  let escaped = false;
  let inCharClass = false;
  let parenDepth = 0;

  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (inCharClass) {
      if (ch === ']') {
        inCharClass = false;
      }
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      continue;
    }
    if (ch === ')') {
      if (parenDepth > 0) {
        parenDepth -= 1;
      }
      continue;
    }
    if (ch === '|' && parenDepth === 0) {
      return true;
    }
  }
  return false;
}

function compileAtom(block: BuilderBlock): { atom: string; singleUnit: boolean } {
  switch (block.kind) {
    case 'anchor_start':
      return { atom: '^', singleUnit: true };
    case 'anchor_end':
      return { atom: '$', singleUnit: true };
    case 'word_boundary':
      return { atom: '\\b', singleUnit: true };
    case 'non_word_boundary':
      return { atom: '\\B', singleUnit: true };
    case 'literal': {
      const raw = block.value ?? '';
      if (raw === '') return { atom: '', singleUnit: true };
      const escaped = escapeRegexLiteral(raw);
      return { atom: escaped, singleUnit: raw.length === 1 };
    }
    case 'alnum':
      return { atom: '[A-Za-z0-9]', singleUnit: true };
    case 'alnum_hyphen':
      return { atom: '[A-Za-z0-9-]', singleUnit: true };
    case 'alpha':
      return { atom: '[A-Za-z]', singleUnit: true };
    case 'digit':
      return { atom: '\\d', singleUnit: true };
    case 'whitespace':
      return { atom: '\\s', singleUnit: true };
    case 'any':
      return { atom: '.', singleUnit: true };
    case 'hiragana':
      return { atom: '[ぁ-ん]', singleUnit: true };
    case 'katakana':
      return { atom: '[ァ-ヶー]', singleUnit: true };
    case 'custom_class': {
      const body = block.value ?? '';
      if (body === '') return { atom: '', singleUnit: true };
      const prefix = block.negate ? '[^' : '[';
      return { atom: `${prefix}${body}]`, singleUnit: true };
    }
    case 'or_choices': {
      const parts = block.value
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .map((s) => escapeRegexLiteral(s));
      if (parts.length === 0) return { atom: '', singleUnit: true };
      return { atom: `(?:${parts.join('|')})`, singleUnit: true };
    }
    case 'capture_group': {
      const inner = block.value;
      if (!inner) return { atom: '()', singleUnit: true };
      const name = block.groupName?.trim();
      if (name && GROUP_NAME_RE.test(name)) {
        return { atom: `(?<${name}>${inner})`, singleUnit: true };
      }
      return { atom: `(${inner})`, singleUnit: true };
    }
    case 'lookahead_pos':
      return { atom: `(?=${block.value})`, singleUnit: true };
    case 'lookahead_neg':
      return { atom: `(?!${block.value})`, singleUnit: true };
    case 'lookbehind_pos':
      return { atom: `(?<=${block.value})`, singleUnit: true };
    case 'lookbehind_neg':
      return { atom: `(?<!${block.value})`, singleUnit: true };
    case 'raw': {
      const raw = block.value ?? '';
      if (raw === '') return { atom: '', singleUnit: true };
      if (hasTopLevelAlternation(raw)) {
        return { atom: `(?:${raw})`, singleUnit: true };
      }
      return { atom: raw, singleUnit: false };
    }
  }
}

export function compileBlock(block: BuilderBlock): string {
  const { atom, singleUnit } = compileAtom(block);
  if (!atom) return '';
  if (isAnchorBlock(block.kind) || block.quantifier === '1') {
    return atom;
  }
  const q = formatQuantifier(block.quantifier, block.min, block.max, block.lazy);
  if (!q) return atom;
  if (!singleUnit) {
    return `(?:${atom})${q}`;
  }
  return `${atom}${q}`;
}

export function compileBlocks(blocks: BuilderBlock[]): string {
  return blocks.map(compileBlock).join('');
}
