import { AST, RegExpParser } from '@eslint-community/regexpp';
import { ECMA_VERSION } from './constants';
import type { ExplainResult, ExplainedNode, Pitfall } from './types';

const ASCII_PRINTABLE_MIN = 0x20;
const ASCII_DEL = 0x7f;
const ASCII_DIGIT_0 = 0x30;
const ASCII_DIGIT_9 = 0x39;
const ASCII_UPPER_A = 0x41;
const ASCII_UPPER_Z = 0x5a;
const ASCII_LOWER_A = 0x61;
const ASCII_LOWER_Z = 0x7a;

function formatCodePoint(cp: number, raw: string): string {
  switch (cp) {
    case 0x0a:
      return '\\n (改行)';
    case 0x0d:
      return '\\r (復帰)';
    case 0x09:
      return '\\t (タブ)';
    case 0x20:
      return '半角スペース';
    case 0x3000:
      return '全角スペース';
    default: {
      const ch = String.fromCodePoint(cp);
      if (raw.startsWith('\\') && raw.length > 1) {
        return `${ch} (${raw})`;
      }
      return ch;
    }
  }
}

function isPlainPrintableChar(node: AST.Element): node is AST.Character {
  if (node.type !== 'Character') return false;
  return node.value >= ASCII_PRINTABLE_MIN && node.value !== ASCII_DEL;
}

function isAsciiWordChar(node: AST.Element | undefined): boolean {
  if (node?.type !== 'Character') return false;
  const v = node.value;
  return (
    (v >= ASCII_DIGIT_0 && v <= ASCII_DIGIT_9) ||
    (v >= ASCII_UPPER_A && v <= ASCII_UPPER_Z) ||
    (v >= ASCII_LOWER_A && v <= ASCII_LOWER_Z)
  );
}

function formatQuantifierJa(q: AST.Quantifier): string {
  const mode = q.greedy ? '貪欲' : '最短一致';
  if (q.min === 0 && q.max === Infinity) {
    return `0回以上のくり返し（${mode}）`;
  }
  if (q.min === 1 && q.max === Infinity) {
    return `1回以上のくり返し（${mode}）`;
  }
  if (q.min === 0 && q.max === 1) {
    return `省略可能（0回または1回・${mode}）`;
  }
  if (q.min === q.max) {
    return `ちょうど ${q.min} 回`;
  }
  if (q.max === Infinity) {
    return `${q.min} 回以上のくり返し（${mode}）`;
  }
  return `${q.min} 〜 ${q.max} 回のくり返し（${mode}）`;
}

function describeEscapeSet(node: AST.EscapeCharacterSet): string {
  switch (node.kind) {
    case 'digit':
      return node.negate ? '半角数字以外の1文字' : '半角数字 0〜9 の1文字';
    case 'space':
      return node.negate ? '空白文字以外の1文字' : '空白文字（スペース・タブ・改行など）の1文字';
    case 'word':
      return node.negate ? '半角英数字とアンダースコア以外の1文字' : '半角英数字と _ の1文字';
  }
}

function describeCharacterClass(cc: AST.CharacterClass): string {
  const parts: string[] = [];
  for (const el of cc.elements) {
    if (el.type === 'CharacterClassRange') {
      const minCh = String.fromCodePoint(el.min.value);
      const maxCh = String.fromCodePoint(el.max.value);
      parts.push(`${minCh}〜${maxCh}`);
    } else if (el.type === 'Character') {
      parts.push(formatCodePoint(el.value, el.raw));
    } else if (el.type === 'CharacterSet') {
      if (el.kind === 'property') {
        parts.push(el.raw);
      } else {
        parts.push(describeEscapeSet(el));
      }
    } else {
      parts.push(el.raw);
    }
  }
  const joined = parts.join(' / ');
  if (cc.negate) {
    return `次の文字「以外」の1文字: ${joined}`;
  }
  return `次のいずれか1文字: ${joined}`;
}

interface WalkStats {
  groupCount: number;
  allHaveStartAnchor: boolean;
  allHaveEndAnchor: boolean;
  someHaveStartAnchor: boolean;
  someHaveEndAnchor: boolean;
  hasPartialBranchAnchor: boolean;
  hasGreedyDotStarOrPlus: boolean;
  hasNestedUnboundedQuantifier: boolean;
  hasSuspiciousUnescapedDot: boolean;
  hasDigitOrWordShortcut: boolean;
  hasDot: boolean;
  hasLookaround: boolean;
  hasBackreference: boolean;
}

function walkPattern(ast: AST.Pattern): { nodes: ExplainedNode[]; stats: WalkStats } {
  const nodes: ExplainedNode[] = [];

  const startStates = ast.alternatives.map((alt) => {
    const first = alt.elements[0];
    return first?.type === 'Assertion' && first.kind === 'start';
  });
  const endStates = ast.alternatives.map((alt) => {
    const last = alt.elements[alt.elements.length - 1];
    return last?.type === 'Assertion' && last.kind === 'end';
  });
  const allHaveStartAnchor = startStates.length > 0 && startStates.every(Boolean);
  const allHaveEndAnchor = endStates.length > 0 && endStates.every(Boolean);
  const someHaveStartAnchor = startStates.some(Boolean);
  const someHaveEndAnchor = endStates.some(Boolean);
  const hasPartialBranchAnchor =
    ast.alternatives.length > 1 &&
    ((someHaveStartAnchor && !allHaveStartAnchor) || (someHaveEndAnchor && !allHaveEndAnchor));

  const stats: WalkStats = {
    groupCount: 0,
    allHaveStartAnchor,
    allHaveEndAnchor,
    someHaveStartAnchor,
    someHaveEndAnchor,
    hasPartialBranchAnchor,
    hasGreedyDotStarOrPlus: false,
    hasNestedUnboundedQuantifier: false,
    hasSuspiciousUnescapedDot: false,
    hasDigitOrWordShortcut: false,
    hasDot: false,
    hasLookaround: false,
    hasBackreference: false,
  };

  function visitAlternatives(alts: AST.Alternative[], depth: number, inUnboundedQuantifier: boolean): void {
    alts.forEach((alt, idx) => {
      if (alts.length > 1) {
        nodes.push({
          depth,
          raw: idx === 0 ? '選択肢1' : `| (選択肢${idx + 1})`,
          label: idx === 0 ? `分岐 選択肢 ${idx + 1}` : `または（選択肢 ${idx + 1}）`,
          detail: 'いずれかの分岐に一致すればマッチします',
        });
      }
      visitAlternative(alt, alts.length > 1 ? depth + 1 : depth, inUnboundedQuantifier);
    });
  }

  function visitElement(el: AST.Element, depth: number, inUnboundedQuantifier: boolean): void {
    switch (el.type) {
      case 'Assertion': {
        if (el.kind === 'start') {
          nodes.push({ depth, raw: el.raw, label: '行頭・先頭アンカー', detail: '文字列（または m フラグ時は行）の先頭に一致' });
        } else if (el.kind === 'end') {
          nodes.push({ depth, raw: el.raw, label: '行末・末尾アンカー', detail: '文字列（または m フラグ時は行）の末尾に一致' });
        } else if (el.kind === 'word') {
          nodes.push({
            depth,
            raw: el.raw,
            label: el.negate ? '非単語境界' : '単語境界',
            detail: el.negate ? '単語の途中（境界ではない位置）に一致' : '単語（英数字・_）とそれ以外の境目に一致',
          });
        } else if (el.kind === 'lookahead') {
          stats.hasLookaround = true;
          nodes.push({
            depth,
            raw: el.raw,
            label: el.negate ? '否定先読み' : '肯定先読み',
            detail: el.negate ? '直後に次の条件が続かない場合のみ一致（文字は消費しない）' : '直後に次の条件が続く場合のみ一致（文字は消費しない）',
          });
          visitAlternatives(el.alternatives, depth + 1, inUnboundedQuantifier);
        } else if (el.kind === 'lookbehind') {
          stats.hasLookaround = true;
          nodes.push({
            depth,
            raw: el.raw,
            label: el.negate ? '否定後読み' : '肯定後読み',
            detail: el.negate ? '直前に次の条件がない場合のみ一致（文字は消費しない）' : '直前に次の条件がある場合のみ一致（文字は消費しない）',
          });
          visitAlternatives(el.alternatives, depth + 1, inUnboundedQuantifier);
        }
        break;
      }
      case 'CapturingGroup': {
        stats.groupCount += 1;
        const num = stats.groupCount;
        const namePart = el.name ? `（名前: ${el.name}）` : '';
        nodes.push({
          depth,
          raw: el.raw,
          label: `キャプチャグループ #${num}${namePart}`,
          detail: `一致した部分を $${num} として取り出します`,
        });
        visitAlternatives(el.alternatives, depth + 1, inUnboundedQuantifier);
        break;
      }
      case 'Group': {
        nodes.push({
          depth,
          raw: el.raw,
          label: '非キャプチャグループ',
          detail: 'グループ化のみ行い、参照番号は割り当てません',
        });
        visitAlternatives(el.alternatives, depth + 1, inUnboundedQuantifier);
        break;
      }
      case 'Quantifier': {
        const isUnbounded = el.max === Infinity;
        if (inUnboundedQuantifier && (isUnbounded || el.max > 1)) {
          stats.hasNestedUnboundedQuantifier = true;
        }
        if (
          el.greedy &&
          el.element.type === 'CharacterSet' &&
          el.element.kind === 'any' &&
          el.max === Infinity
        ) {
          stats.hasGreedyDotStarOrPlus = true;
        }
        const qDesc = formatQuantifierJa(el);
        nodes.push({
          depth,
          raw: el.raw,
          label: `くり返し: ${qDesc}`,
          detail: `対象「${el.element.raw}」を ${qDesc}`,
        });
        visitElement(el.element, depth + 1, inUnboundedQuantifier || isUnbounded);
        break;
      }
      case 'CharacterClass': {
        nodes.push({
          depth,
          raw: el.raw,
          label: el.negate ? '否定文字クラス' : '文字クラス',
          detail: describeCharacterClass(el),
        });
        break;
      }
      case 'ExpressionCharacterClass': {
        nodes.push({
          depth,
          raw: el.raw,
          label: '拡張文字クラス（vフラグ）',
          detail: el.negate ? '集合演算に当てはまらない1文字' : '集合演算に当てはまる1文字',
        });
        break;
      }
      case 'CharacterSet': {
        if (el.kind === 'any') {
          stats.hasDot = true;
          nodes.push({
            depth,
            raw: el.raw,
            label: '任意の1文字（ドット）',
            detail: '改行以外の任意の1文字（sフラグ時は改行も対象）',
          });
        } else if (el.kind === 'property') {
          const prop = el.value ? `${el.key}=${el.value}` : el.key;
          nodes.push({
            depth,
            raw: el.raw,
            label: el.negate ? '否定Unicodeプロパティ' : 'Unicodeプロパティ',
            detail: `Unicode特性 ${prop} に${el.negate ? '当てはまらない' : '当てはまる'}文字`,
          });
        } else {
          if (el.kind === 'digit' || el.kind === 'word') {
            stats.hasDigitOrWordShortcut = true;
          }
          nodes.push({
            depth,
            raw: el.raw,
            label: `文字種ショートカット (${el.raw})`,
            detail: describeEscapeSet(el),
          });
        }
        break;
      }
      case 'Backreference': {
        stats.hasBackreference = true;
        const refText = typeof el.ref === 'number' ? `#${el.ref}` : `名前 "${el.ref}"`;
        nodes.push({
          depth,
          raw: el.raw,
          label: `後方参照 (${refText})`,
          detail: `グループ ${refText} で既に一致した文字列と同じ内容に一致`,
        });
        break;
      }
      case 'Character': {
        nodes.push({
          depth,
          raw: el.raw,
          label: '1文字リテラル',
          detail: `文字「${formatCodePoint(el.value, el.raw)}」にそのまま一致`,
        });
        break;
      }
    }
  }

  function visitAlternative(alt: AST.Alternative, depth: number, inUnboundedQuantifier: boolean): void {
    const elements = alt.elements;
    for (let i = 0; i < elements.length; i += 1) {
      const cur = elements[i];
      if (!cur) continue;

      if (cur.type === 'CharacterSet' && cur.kind === 'any') {
        if (isAsciiWordChar(elements[i - 1]) && isAsciiWordChar(elements[i + 1])) {
          stats.hasSuspiciousUnescapedDot = true;
        }
      }

      if (isPlainPrintableChar(cur)) {
        let j = i;
        let text = '';
        let raw = '';
        while (j < elements.length) {
          const item = elements[j];
          if (!item || !isPlainPrintableChar(item)) break;
          text += String.fromCodePoint(item.value);
          raw += item.raw;
          j += 1;
        }
        if (j - i >= 2) {
          nodes.push({
            depth,
            raw,
            label: '文字列リテラル',
            detail: `文字列「${text}」にそのまま一致`,
          });
          i = j - 1;
          continue;
        }
      }

      visitElement(cur, depth, inUnboundedQuantifier);
    }
  }

  visitAlternatives(ast.alternatives, 0, false);
  return { nodes, stats };
}

function buildSummary(pattern: string, flags: string, stats: WalkStats, nodes: ExplainedNode[]): string {
  if (pattern === '') {
    return '正規表現がまだ入力されていません。';
  }
  const parts: string[] = [];
  if (stats.allHaveStartAnchor && stats.allHaveEndAnchor) {
    parts.push('先頭から末尾まで全体が条件に一致するか調べるパターンです。');
  } else if (stats.allHaveStartAnchor) {
    parts.push('先頭位置から始まる文字列に一致するパターンです。');
  } else if (stats.allHaveEndAnchor) {
    parts.push('末尾位置で終わる文字列に一致するパターンです。');
  } else if (stats.hasPartialBranchAnchor) {
    parts.push('分岐の一部にだけ先頭または末尾アンカーが付いているパターンです。');
  } else {
    parts.push('文字列の途中にある部分一致を探すパターンです。');
  }

  if (stats.groupCount > 0) {
    parts.push(`${stats.groupCount}個のキャプチャグループを含み、一致した部分を後から参照できます。`);
  }
  if (stats.hasLookaround) {
    parts.push('先読みまたは後読みを使って前後の文脈を条件に含めています。');
  }

  const flagNotes: string[] = [];
  if (flags.includes('g')) flagNotes.push('g（全件検索）');
  if (flags.includes('i')) flagNotes.push('i（大文字小文字を区別しない）');
  if (flags.includes('m')) flagNotes.push('m（^と$が各行に一致）');
  if (flags.includes('s')) flagNotes.push('s（.が改行にも一致）');
  if (flags.includes('u')) flagNotes.push('u（Unicode厳密モード）');
  if (flagNotes.length > 0) {
    parts.push(`有効なフラグは ${flagNotes.join('・')} です。`);
  } else if (nodes.length > 0) {
    parts.push('フラグは設定されていません（1回だけ大文字小文字を区別して一致します）。');
  }

  return parts.join('');
}

function buildPitfalls(pattern: string, flags: string, stats: WalkStats): { pitfalls: Pitfall[]; flavorNotes: string[] } {
  const pitfalls: Pitfall[] = [];
  const flavorNotes: string[] = [
    'このエディタの検索・置換はJavaScriptのRegExp（ECMAScript正規表現）で動作します。',
  ];

  if (stats.hasPartialBranchAnchor) {
    pitfalls.push({
      severity: 'warn',
      title: '分岐（|）の一部にしかアンカーが付いていません',
      message:
        '「^a|b$」のように書くと「^a」または「b$」として解釈されます。全体にアンカーを効かせたい場合は「^(?:a|b)$」のようにグループ化してください。',
    });
  }

  if (stats.hasGreedyDotStarOrPlus) {
    pitfalls.push({
      severity: 'warn',
      title: '貪欲マッチ（.* / .+）による巻き込み',
      message:
        '「.*」や「.+」は同じ行の中で一番後ろまで大きく一致します。区切り文字で止めたい場合は「.*?」の最短一致や、否定文字クラス「[^"]+」への置き換えを検討してください。',
    });
  }

  if (stats.hasNestedUnboundedQuantifier) {
    pitfalls.push({
      severity: 'warn',
      title: 'ネストした量指定子による処理遅延リスク（ReDoS）',
      message:
        'くり返しの中にくり返しが含まれています。一致しない長い文字列に対してバックトラックが急増し、処理が重くなることがあります。',
    });
  }

  if (pattern !== '' && !stats.someHaveStartAnchor && !stats.someHaveEndAnchor) {
    pitfalls.push({
      severity: 'info',
      title: '行頭・行末アンカーがありません',
      message:
        '文字列の一部だけでも条件に合えばヒットします。文字列全体や行全体を対象にしたい場合は先頭に「^」、末尾に「$」を付けてください。',
    });
  }

  if (stats.hasSuspiciousUnescapedDot) {
    pitfalls.push({
      severity: 'warn',
      title: 'エスケープされていないドット（.）の可能性があります',
      message:
        '拡張子やドメイン中の「.」をそのまま書くと「任意の1文字」として扱われます。文字としてのドットに限定したい場合は「\\.」と書いてください。',
    });
  }

  if (stats.hasDigitOrWordShortcut) {
    pitfalls.push({
      severity: 'info',
      title: '\\d と \\w は半角英数字のみ対象です',
      message:
        '「\\d」や「\\w」は全角数字や日本語にはマッチしません。全角も含めたい場合は範囲指定やUnicode文字クラスを指定してください。',
    });
  }

  if (stats.hasDot && !flags.includes('s')) {
    pitfalls.push({
      severity: 'info',
      title: 'ドット（.）は改行にマッチしません',
      message: 'sフラグが付いていないため、「.」は改行文字をまたいで一致しません。',
    });
  }

  if (stats.hasLookaround || stats.hasBackreference) {
    flavorNotes.push(
      'このパターンには先読み・後読みまたは後方参照が含まれます。見た目編集モードでは1段落・1ブロック内のテキスト単位で一致判定を行います。'
    );
  }
  if (!flags.includes('m') && (stats.someHaveStartAnchor || stats.someHaveEndAnchor)) {
    flavorNotes.push(
      '複数行のMarkdown文書で行ごとに ^ と $ を効かせる場合は、mフラグを有効にしてください。'
    );
  }

  return { pitfalls, flavorNotes };
}

export function explainRegex(pattern: string, flags = ''): ExplainResult {
  if (pattern === '') {
    return {
      valid: true,
      summary: '正規表現を入力すると、構造の分解と注意点を日本語で表示します。',
      nodes: [],
      pitfalls: [],
      flavorNotes: ['このエディタの検索・置換はJavaScriptのRegExp（ECMAScript正規表現）で動作します。'],
    };
  }

  const parser = new RegExpParser({ ecmaVersion: ECMA_VERSION });
  let ast: AST.Pattern;
  try {
    ast = parser.parsePattern(pattern, 0, pattern.length, {
      unicode: flags.includes('u'),
      unicodeSets: flags.includes('v'),
    });
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
      summary: '正規表現の構文にエラーがあります。',
      nodes: [],
      pitfalls: [],
      flavorNotes: [],
    };
  }

  const { nodes, stats } = walkPattern(ast);
  const summary = buildSummary(pattern, flags, stats, nodes);
  const { pitfalls, flavorNotes } = buildPitfalls(pattern, flags, stats);

  return {
    valid: true,
    summary,
    nodes,
    pitfalls,
    flavorNotes,
  };
}
