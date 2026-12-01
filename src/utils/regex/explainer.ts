import { AST, RegExpParser } from '@eslint-community/regexpp';
import { ECMA_VERSION } from './constants';
import type { ExplainResult, ExplainedNode, Pitfall, RegexLanguage } from './types';

const ASCII_PRINTABLE_MIN = 0x20;
const ASCII_DEL = 0x7f;
const ASCII_DIGIT_0 = 0x30;
const ASCII_DIGIT_9 = 0x39;
const ASCII_UPPER_A = 0x41;
const ASCII_UPPER_Z = 0x5a;
const ASCII_LOWER_A = 0x61;
const ASCII_LOWER_Z = 0x7a;

function formatCodePoint(cp: number, raw: string, lang: RegexLanguage): string {
  const isEn = lang === 'en';
  switch (cp) {
    case 0x0a:
      return isEn ? '\\n (line feed)' : '\\n (改行)';
    case 0x0d:
      return isEn ? '\\r (carriage return)' : '\\r (復帰)';
    case 0x09:
      return isEn ? '\\t (tab)' : '\\t (タブ)';
    case 0x20:
      return isEn ? 'Space' : '半角スペース';
    case 0x3000:
      return isEn ? 'Full-width space' : '全角スペース';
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

function formatQuantifier(q: AST.Quantifier, lang: RegexLanguage): string {
  if (lang === 'en') {
    const mode = q.greedy ? 'greedy' : 'lazy';
    if (q.min === 0 && q.max === Infinity) {
      return `0 or more times (${mode})`;
    }
    if (q.min === 1 && q.max === Infinity) {
      return `1 or more times (${mode})`;
    }
    if (q.min === 0 && q.max === 1) {
      return `Optional (0 or 1 time, ${mode})`;
    }
    if (q.min === q.max) {
      return `Exactly ${q.min} ${q.min === 1 ? 'time' : 'times'}`;
    }
    if (q.max === Infinity) {
      return `${q.min} or more times (${mode})`;
    }
    return `${q.min} to ${q.max} times (${mode})`;
  }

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

function describeEscapeSet(node: AST.EscapeCharacterSet, lang: RegexLanguage): string {
  if (lang === 'en') {
    switch (node.kind) {
      case 'digit':
        return node.negate ? 'Any non-digit character' : 'Any ASCII digit (0-9)';
      case 'space':
        return node.negate
          ? 'Any non-whitespace character'
          : 'Any whitespace character (space, tab, newline, etc.)';
      case 'word':
        return node.negate
          ? 'Any non-word character'
          : 'Any ASCII word character (letters, digits, _)';
    }
  }

  switch (node.kind) {
    case 'digit':
      return node.negate ? '半角数字以外の1文字' : '半角数字 0〜9 の1文字';
    case 'space':
      return node.negate ? '空白文字以外の1文字' : '空白文字（スペース・タブ・改行など）の1文字';
    case 'word':
      return node.negate ? '半角英数字とアンダースコア以外の1文字' : '半角英数字と _ の1文字';
  }
}

function describeCharacterClass(cc: AST.CharacterClass, lang: RegexLanguage): string {
  const parts: string[] = [];
  const rangeSep = lang === 'en' ? '-' : '〜';
  for (const el of cc.elements) {
    if (el.type === 'CharacterClassRange') {
      const minCh = String.fromCodePoint(el.min.value);
      const maxCh = String.fromCodePoint(el.max.value);
      parts.push(`${minCh}${rangeSep}${maxCh}`);
    } else if (el.type === 'Character') {
      parts.push(formatCodePoint(el.value, el.raw, lang));
    } else if (el.type === 'CharacterSet') {
      if (el.kind === 'property') {
        parts.push(el.raw);
      } else {
        parts.push(describeEscapeSet(el, lang));
      }
    } else {
      parts.push(el.raw);
    }
  }
  const joined = parts.join(' / ');
  if (lang === 'en') {
    return cc.negate ? `Any single character NOT in: ${joined}` : `Any single character in: ${joined}`;
  }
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

function walkPattern(
  ast: AST.Pattern,
  lang: RegexLanguage
): { nodes: ExplainedNode[]; stats: WalkStats } {
  const nodes: ExplainedNode[] = [];
  const isEn = lang === 'en';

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
          raw: isEn
            ? idx === 0
              ? 'Option 1'
              : `| (Option ${idx + 1})`
            : idx === 0
              ? '選択肢1'
              : `| (選択肢${idx + 1})`,
          label: isEn
            ? idx === 0
              ? `Branch option ${idx + 1}`
              : `Or (option ${idx + 1})`
            : idx === 0
              ? `分岐 選択肢 ${idx + 1}`
              : `または（選択肢 ${idx + 1}）`,
          detail: isEn
            ? 'Matches if this alternative branch succeeds'
            : 'いずれかの分岐に一致すればマッチします',
        });
      }
      visitAlternative(alt, alts.length > 1 ? depth + 1 : depth, inUnboundedQuantifier);
    });
  }

  function visitElement(el: AST.Element, depth: number, inUnboundedQuantifier: boolean): void {
    switch (el.type) {
      case 'Assertion': {
        if (el.kind === 'start') {
          nodes.push({
            depth,
            raw: el.raw,
            label: isEn ? 'Start anchor' : '行頭・先頭アンカー',
            detail: isEn
              ? 'Matches the start of the string (or line with the m flag)'
              : '文字列（または m フラグ時は行）の先頭に一致',
          });
        } else if (el.kind === 'end') {
          nodes.push({
            depth,
            raw: el.raw,
            label: isEn ? 'End anchor' : '行末・末尾アンカー',
            detail: isEn
              ? 'Matches the end of the string (or line with the m flag)'
              : '文字列（または m フラグ時は行）の末尾に一致',
          });
        } else if (el.kind === 'word') {
          nodes.push({
            depth,
            raw: el.raw,
            label: isEn
              ? el.negate
                ? 'Non-word boundary'
                : 'Word boundary'
              : el.negate
                ? '非単語境界'
                : '単語境界',
            detail: isEn
              ? el.negate
                ? 'Matches a position inside a word (not at a boundary)'
                : 'Matches a boundary between word characters and non-word characters'
              : el.negate
                ? '単語の途中（境界ではない位置）に一致'
                : '単語（英数字・_）とそれ以外の境目に一致',
          });
        } else if (el.kind === 'lookahead') {
          stats.hasLookaround = true;
          nodes.push({
            depth,
            raw: el.raw,
            label: isEn
              ? el.negate
                ? 'Negative lookahead'
                : 'Positive lookahead'
              : el.negate
                ? '否定先読み'
                : '肯定先読み',
            detail: isEn
              ? el.negate
                ? 'Matches only when not followed by this pattern (consumes no characters)'
                : 'Matches only when followed by this pattern (consumes no characters)'
              : el.negate
                ? '直後に次の条件が続かない場合のみ一致（文字は消費しない）'
                : '直後に次の条件が続く場合のみ一致（文字は消費しない）',
          });
          visitAlternatives(el.alternatives, depth + 1, inUnboundedQuantifier);
        } else if (el.kind === 'lookbehind') {
          stats.hasLookaround = true;
          nodes.push({
            depth,
            raw: el.raw,
            label: isEn
              ? el.negate
                ? 'Negative lookbehind'
                : 'Positive lookbehind'
              : el.negate
                ? '否定後読み'
                : '肯定後読み',
            detail: isEn
              ? el.negate
                ? 'Matches only when not preceded by this pattern (consumes no characters)'
                : 'Matches only when preceded by this pattern (consumes no characters)'
              : el.negate
                ? '直前に次の条件がない場合のみ一致（文字は消費しない）'
                : '直前に次の条件がある場合のみ一致（文字は消費しない）',
          });
          visitAlternatives(el.alternatives, depth + 1, inUnboundedQuantifier);
        }
        break;
      }
      case 'CapturingGroup': {
        stats.groupCount += 1;
        const num = stats.groupCount;
        const namePart = el.name
          ? isEn
            ? ` (name: ${el.name})`
            : `（名前: ${el.name}）`
          : '';
        nodes.push({
          depth,
          raw: el.raw,
          label: isEn ? `Capture group #${num}${namePart}` : `キャプチャグループ #${num}${namePart}`,
          detail: isEn
            ? `Captures the matched substring as $${num}`
            : `一致した部分を $${num} として取り出します`,
        });
        visitAlternatives(el.alternatives, depth + 1, inUnboundedQuantifier);
        break;
      }
      case 'Group': {
        nodes.push({
          depth,
          raw: el.raw,
          label: isEn ? 'Non-capturing group' : '非キャプチャグループ',
          detail: isEn
            ? 'Groups sub-expressions without assigning a capture number'
            : 'グループ化のみ行い、参照番号は割り当てません',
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
        const qDesc = formatQuantifier(el, lang);
        nodes.push({
          depth,
          raw: el.raw,
          label: isEn ? `Quantifier: ${qDesc}` : `くり返し: ${qDesc}`,
          detail: isEn
            ? `Repeats "${el.element.raw}" ${qDesc}`
            : `対象「${el.element.raw}」を ${qDesc}`,
        });
        visitElement(el.element, depth + 1, inUnboundedQuantifier || isUnbounded);
        break;
      }
      case 'CharacterClass': {
        nodes.push({
          depth,
          raw: el.raw,
          label: isEn
            ? el.negate
              ? 'Negated character class'
              : 'Character class'
            : el.negate
              ? '否定文字クラス'
              : '文字クラス',
          detail: describeCharacterClass(el, lang),
        });
        break;
      }
      case 'ExpressionCharacterClass': {
        nodes.push({
          depth,
          raw: el.raw,
          label: isEn ? 'Extended character class (v flag)' : '拡張文字クラス（vフラグ）',
          detail: isEn
            ? el.negate
              ? 'Single character outside the set operation'
              : 'Single character matching the set operation'
            : el.negate
              ? '集合演算に当てはまらない1文字'
              : '集合演算に当てはまる1文字',
        });
        break;
      }
      case 'CharacterSet': {
        if (el.kind === 'any') {
          stats.hasDot = true;
          nodes.push({
            depth,
            raw: el.raw,
            label: isEn ? 'Any single character (dot)' : '任意の1文字（ドット）',
            detail: isEn
              ? 'Matches any character except newlines (includes newlines with the s flag)'
              : '改行以外の任意の1文字（sフラグ時は改行も対象）',
          });
        } else if (el.kind === 'property') {
          const prop = el.value ? `${el.key}=${el.value}` : el.key;
          nodes.push({
            depth,
            raw: el.raw,
            label: isEn
              ? el.negate
                ? 'Negated Unicode property'
                : 'Unicode property'
              : el.negate
                ? '否定Unicodeプロパティ'
                : 'Unicodeプロパティ',
            detail: isEn
              ? `Characters ${el.negate ? 'not matching' : 'matching'} Unicode property ${prop}`
              : `Unicode特性 ${prop} に${el.negate ? '当てはまらない' : '当てはまる'}文字`,
          });
        } else {
          if (el.kind === 'digit' || el.kind === 'word') {
            stats.hasDigitOrWordShortcut = true;
          }
          nodes.push({
            depth,
            raw: el.raw,
            label: isEn ? `Character class shortcut (${el.raw})` : `文字種ショートカット (${el.raw})`,
            detail: describeEscapeSet(el, lang),
          });
        }
        break;
      }
      case 'Backreference': {
        stats.hasBackreference = true;
        const refText =
          typeof el.ref === 'number'
            ? `#${el.ref}`
            : isEn
              ? `name "${el.ref}"`
              : `名前 "${el.ref}"`;
        nodes.push({
          depth,
          raw: el.raw,
          label: isEn ? `Backreference (${refText})` : `後方参照 (${refText})`,
          detail: isEn
            ? `Matches the exact same text captured by group ${refText}`
            : `グループ ${refText} で既に一致した文字列と同じ内容に一致`,
        });
        break;
      }
      case 'Character': {
        nodes.push({
          depth,
          raw: el.raw,
          label: isEn ? 'Single literal character' : '1文字リテラル',
          detail: isEn
            ? `Matches literal character "${formatCodePoint(el.value, el.raw, lang)}"`
            : `文字「${formatCodePoint(el.value, el.raw, lang)}」にそのまま一致`,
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
            label: isEn ? 'Literal string' : '文字列リテラル',
            detail: isEn
              ? `Matches exact text "${text}"`
              : `文字列「${text}」にそのまま一致`,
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

function buildSummary(
  pattern: string,
  flags: string,
  stats: WalkStats,
  nodes: ExplainedNode[],
  lang: RegexLanguage
): string {
  if (lang === 'en') {
    if (pattern === '') {
      return 'No regular expression pattern entered yet.';
    }
    const parts: string[] = [];
    if (stats.allHaveStartAnchor && stats.allHaveEndAnchor) {
      parts.push('Checks whether an entire string or line matches the condition from start to end.');
    } else if (stats.allHaveStartAnchor) {
      parts.push('Matches strings starting at the beginning anchor.');
    } else if (stats.allHaveEndAnchor) {
      parts.push('Matches strings ending at the trailing anchor.');
    } else if (stats.hasPartialBranchAnchor) {
      parts.push('Contains start or end anchors on only some alternation branches.');
    } else {
      parts.push('Searches for partial matches anywhere within the target text.');
    }

    if (stats.groupCount > 0) {
      parts.push(
        ` Includes ${stats.groupCount} capture ${stats.groupCount === 1 ? 'group' : 'groups'} that can be referenced in replacements.`
      );
    }
    if (stats.hasLookaround) {
      parts.push(' Uses lookaround assertions to constrain surrounding context.');
    }

    const flagNotes: string[] = [];
    if (flags.includes('g')) flagNotes.push('g (global)');
    if (flags.includes('i')) flagNotes.push('i (case-insensitive)');
    if (flags.includes('m')) flagNotes.push('m (multiline ^/$)');
    if (flags.includes('s')) flagNotes.push('s (dotAll)');
    if (flags.includes('u')) flagNotes.push('u (Unicode)');
    if (flagNotes.length > 0) {
      parts.push(` Active flags: ${flagNotes.join(', ')}.`);
    } else if (nodes.length > 0) {
      parts.push(' No flags enabled (matches first occurrence, case-sensitive).');
    }

    return parts.join('');
  }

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

function buildPitfalls(
  pattern: string,
  flags: string,
  stats: WalkStats,
  lang: RegexLanguage
): { pitfalls: Pitfall[]; flavorNotes: string[] } {
  const pitfalls: Pitfall[] = [];
  const isEn = lang === 'en';
  const flavorNotes: string[] = [
    isEn
      ? 'Find & Replace runs with standard JavaScript RegExp (ECMAScript regular expressions).'
      : 'このエディタの検索・置換はJavaScriptのRegExp（ECMAScript正規表現）で動作します。',
  ];

  if (stats.hasPartialBranchAnchor) {
    pitfalls.push({
      severity: 'warn',
      title: isEn
        ? 'Anchor only covers part of alternation (|)'
        : '分岐（|）の一部にしかアンカーが付いていません',
      message: isEn
        ? 'Writing "^a|b$" parses as "(^a)|(b$)". Wrap the alternation like "^(?:a|b)$" to apply anchors to every branch.'
        : '「^a|b$」のように書くと「^a」または「b$」として解釈されます。全体にアンカーを効かせたい場合は「^(?:a|b)$」のようにグループ化してください。',
    });
  }

  if (stats.hasGreedyDotStarOrPlus) {
    pitfalls.push({
      severity: 'warn',
      title: isEn
        ? 'Greedy dot-star/plus (.* / .+) may over-match'
        : '貪欲マッチ（.* / .+）による巻き込み',
      message: isEn
        ? '".*" and ".+" stretch as far as possible on a line. Consider lazy ".*?" or a negated class like "[^"]+" to stop at delimiters.'
        : '「.*」や「.+」は同じ行の中で一番後ろまで大きく一致します。区切り文字で止めたい場合は「.*?」の最短一致や、否定文字クラス「[^"]+」への置き換えを検討してください。',
    });
  }

  if (stats.hasNestedUnboundedQuantifier) {
    pitfalls.push({
      severity: 'warn',
      title: isEn
        ? 'Nested unbounded quantifiers carry ReDoS risk'
        : 'ネストした量指定子による処理遅延リスク（ReDoS）',
      message: isEn
        ? 'A repetition inside another repetition can trigger exponential backtracking on non-matching input.'
        : 'くり返しの中にくり返しが含まれています。一致しない長い文字列に対してバックトラックが急増し、処理が重くなることがあります。',
    });
  }

  if (pattern !== '' && !stats.someHaveStartAnchor && !stats.someHaveEndAnchor) {
    pitfalls.push({
      severity: 'info',
      title: isEn ? 'No start or end anchors' : '行頭・行末アンカーがありません',
      message: isEn
        ? 'Matches any substring anywhere in the text. Add "^" and "$" if you intend to match the full line or string.'
        : '文字列の一部だけでも条件に合えばヒットします。文字列全体や行全体を対象にしたい場合は先頭に「^」、末尾に「$」を付けてください。',
    });
  }

  if (stats.hasSuspiciousUnescapedDot) {
    pitfalls.push({
      severity: 'warn',
      title: isEn
        ? 'Possible unescaped literal dot (.)'
        : 'エスケープされていないドット（.）の可能性があります',
      message: isEn
        ? 'An unescaped "." between letters or digits matches any character. Use "\\." to match a literal period.'
        : '拡張子やドメイン中の「.」をそのまま書くと「任意の1文字」として扱われます。文字としてのドットに限定したい場合は「\\.」と書いてください。',
    });
  }

  if (stats.hasDigitOrWordShortcut) {
    pitfalls.push({
      severity: 'info',
      title: isEn
        ? '\\d and \\w match ASCII characters only'
        : '\\d と \\w は半角英数字のみ対象です',
      message: isEn
        ? '"\\d" and "\\w" do not match non-ASCII letters or full-width digits. Use explicit ranges or Unicode property escapes when needed.'
        : '「\\d」や「\\w」は全角数字や日本語にはマッチしません。全角も含めたい場合は範囲指定やUnicode文字クラスを指定してください。',
    });
  }

  if (stats.hasDot && !flags.includes('s')) {
    pitfalls.push({
      severity: 'info',
      title: isEn
        ? 'Dot (.) does not match newlines'
        : 'ドット（.）は改行にマッチしません',
      message: isEn
        ? 'Without the s (dotAll) flag, "." stops at newline characters.'
        : 'sフラグが付いていないため、「.」は改行文字をまたいで一致しません。',
    });
  }

  if (stats.hasLookaround || stats.hasBackreference) {
    flavorNotes.push(
      isEn
        ? 'This pattern uses lookaround assertions or backreferences. Visual Mode evaluates matches per paragraph/block.'
        : 'このパターンには先読み・後読みまたは後方参照が含まれます。見た目編集モードでは1段落・1ブロック内のテキスト単位で一致判定を行います。'
    );
  }
  if (!flags.includes('m') && (stats.someHaveStartAnchor || stats.someHaveEndAnchor)) {
    flavorNotes.push(
      isEn
        ? 'Enable the m (multiline) flag if you want ^ and $ to match individual Markdown lines.'
        : '複数行のMarkdown文書で行ごとに ^ と $ を効かせる場合は、mフラグを有効にしてください。'
    );
  }

  return { pitfalls, flavorNotes };
}

export function explainRegex(
  pattern: string,
  flags = '',
  lang: RegexLanguage = 'ja'
): ExplainResult {
  if (pattern === '') {
    return {
      valid: true,
      summary:
        lang === 'en'
          ? 'Enter a regular expression pattern to see a token-by-token breakdown and pitfall checks.'
          : '正規表現を入力すると、構造の分解と注意点を日本語で表示します。',
      nodes: [],
      pitfalls: [],
      flavorNotes: [
        lang === 'en'
          ? 'Find & Replace runs with standard JavaScript RegExp (ECMAScript regular expressions).'
          : 'このエディタの検索・置換はJavaScriptのRegExp（ECMAScript正規表現）で動作します。',
      ],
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
      summary:
        lang === 'en'
          ? 'There is a syntax error in the regular expression.'
          : '正規表現の構文にエラーがあります。',
      nodes: [],
      pitfalls: [],
      flavorNotes: [],
    };
  }

  const { nodes, stats } = walkPattern(ast, lang);
  const summary = buildSummary(pattern, flags, stats, nodes, lang);
  const { pitfalls, flavorNotes } = buildPitfalls(pattern, flags, stats, lang);

  return {
    valid: true,
    summary,
    nodes,
    pitfalls,
    flavorNotes,
  };
}
