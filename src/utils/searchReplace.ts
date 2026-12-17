import { escapeRegexLiteral } from './regex/builder';

export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  useRegex: boolean;
  useEscape?: boolean;
  multiline: boolean;
  dotAll: boolean;
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  caseSensitive: false,
  wholeWord: false,
  useRegex: false,
  useEscape: false,
  multiline: true,
  dotAll: false,
};

export interface TextMatch {
  start: number;
  end: number;
  text: string;
  groups: string[];
  namedGroups: Record<string, string>;
}

export interface SearchResult {
  valid: boolean;
  error?: string;
  matches: TextMatch[];
  truncated: boolean;
  flags: string;
}

export function buildSearchFlags(options: SearchOptions, includeGlobal = false): string {
  let flags = includeGlobal ? 'g' : '';
  if (!options.caseSensitive) {
    flags += 'i';
  }
  if (options.useRegex && options.multiline) {
    flags += 'm';
  }
  if (options.useRegex && options.dotAll) {
    flags += 's';
  }
  return flags;
}

/**
 * エスケープ表記 (`\n`, `\t`, `\r`, `\\`) を実際の改行・タブ・バックスラッシュ文字へ展開する。
 */
export function expandEscapeSequences(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') {
        out += '\n';
        i += 1;
        continue;
      }
      if (next === 't') {
        out += '\t';
        i += 1;
        continue;
      }
      if (next === 'r') {
        out += '\r';
        i += 1;
        continue;
      }
      if (next === '\\') {
        out += '\\';
        i += 1;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

export function compileSearchRegExp(
  query: string,
  options: SearchOptions
): { regex: RegExp | null; error?: string; flags: string } {
  const flags = buildSearchFlags(options, true);
  if (!query) {
    return { regex: null, flags };
  }

  let source: string;
  if (options.useRegex) {
    source = query;
  } else if (options.useEscape) {
    const expanded = expandEscapeSequences(query);
    if (!expanded) {
      return { regex: null, flags };
    }
    source = escapeRegexLiteral(expanded);
  } else {
    source = escapeRegexLiteral(query);
  }
  if (options.wholeWord) {
    source = `\\b(?:${source})\\b`;
  }

  try {
    return { regex: new RegExp(source, flags), flags };
  } catch (err) {
    return {
      regex: null,
      error: err instanceof Error ? err.message : String(err),
      flags,
    };
  }
}

export function findTextMatches(
  text: string,
  query: string,
  options: SearchOptions,
  maxMatches = 2000
): SearchResult {
  const compiled = compileSearchRegExp(query, options);
  if (compiled.error) {
    return {
      valid: false,
      error: compiled.error,
      matches: [],
      truncated: false,
      flags: compiled.flags,
    };
  }
  if (!compiled.regex) {
    return {
      valid: true,
      matches: [],
      truncated: false,
      flags: compiled.flags,
    };
  }

  const regex = compiled.regex;
  const matches: TextMatch[] = [];
  let truncated = false;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(text)) !== null) {
    matches.push({
      start: m.index,
      end: m.index + m[0].length,
      text: m[0],
      groups: m.slice(1).map((g) => g ?? ''),
      namedGroups: m.groups ? { ...m.groups } : {},
    });

    if (matches.length >= maxMatches) {
      truncated = true;
      break;
    }

    if (m[0].length === 0) {
      if (regex.unicode || regex.flags.includes('v')) {
        const cp = text.codePointAt(regex.lastIndex);
        regex.lastIndex += cp !== undefined && cp > 0xffff ? 2 : 1;
      } else {
        regex.lastIndex += 1;
      }
      if (regex.lastIndex > text.length) {
        break;
      }
    }
  }

  return {
    valid: true,
    matches,
    truncated,
    flags: compiled.flags,
  };
}

/**
 * 正規表現置換文字列中の `$1`, `$<name>`, `$&`, `$$`, `$` `, `$'`, `\n`, `\t`, `\r`, `\\` を展開する。
 */
export function expandRegexReplacement(
  replacement: string,
  match: TextMatch,
  fullText: string
): string {
  let out = '';
  for (let i = 0; i < replacement.length; i += 1) {
    const ch = replacement[i];

    if (ch === '\\' && i + 1 < replacement.length) {
      const next = replacement[i + 1];
      if (next === 'n') {
        out += '\n';
        i += 1;
        continue;
      }
      if (next === 't') {
        out += '\t';
        i += 1;
        continue;
      }
      if (next === 'r') {
        out += '\r';
        i += 1;
        continue;
      }
      if (next === '\\') {
        out += '\\';
        i += 1;
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === '$' && i + 1 < replacement.length) {
      const next = replacement[i + 1];
      if (next === '$') {
        out += '$';
        i += 1;
        continue;
      }
      if (next === '&') {
        out += match.text;
        i += 1;
        continue;
      }
      if (next === '`') {
        out += fullText.slice(0, match.start);
        i += 1;
        continue;
      }
      if (next === "'") {
        out += fullText.slice(match.end);
        i += 1;
        continue;
      }
      if (next === '<') {
        const closeIdx = replacement.indexOf('>', i + 2);
        if (closeIdx > i + 2) {
          const groupName = replacement.slice(i + 2, closeIdx);
          out += match.namedGroups[groupName] ?? '';
          i = closeIdx;
          continue;
        }
      }
      if (next >= '0' && next <= '9') {
        const twoDigits =
          i + 2 < replacement.length && replacement[i + 2] >= '0' && replacement[i + 2] <= '9'
            ? Number(replacement.slice(i + 1, i + 3))
            : NaN;
        if (Number.isInteger(twoDigits) && twoDigits >= 1 && twoDigits <= match.groups.length) {
          out += match.groups[twoDigits - 1] ?? '';
          i += 2;
          continue;
        }
        const oneDigit = Number(next);
        if (oneDigit >= 1 && oneDigit <= match.groups.length) {
          out += match.groups[oneDigit - 1] ?? '';
          i += 1;
          continue;
        }
        if (oneDigit === 0) {
          out += match.text;
          i += 1;
          continue;
        }
        // 未定義番号の $N は空文字に展開する（JS String.prototype.replace準拠に近づける）
        if (oneDigit >= 1) {
          i += 1;
          continue;
        }
      }
    }

    out += ch;
  }
  return out;
}

export function computeReplacementText(
  replacement: string,
  match: TextMatch,
  fullText: string,
  useRegexOrOptions: boolean | Pick<SearchOptions, 'useRegex' | 'useEscape'>
): string {
  const useRegex =
    typeof useRegexOrOptions === 'boolean'
      ? useRegexOrOptions
      : useRegexOrOptions.useRegex;
  const useEscape =
    typeof useRegexOrOptions === 'boolean'
      ? false
      : Boolean(useRegexOrOptions.useEscape);

  if (useRegex) {
    return expandRegexReplacement(replacement, match, fullText);
  }
  if (useEscape) {
    return expandEscapeSequences(replacement);
  }
  return replacement;
}

export function replaceSingleMatch(
  text: string,
  match: TextMatch,
  replacement: string,
  useRegex: boolean,
  useEscape = false
): { nextText: string; insertedStart: number; insertedEnd: number } {
  const inserted = computeReplacementText(replacement, match, text, {
    useRegex,
    useEscape,
  });
  const nextText = text.slice(0, match.start) + inserted + text.slice(match.end);
  return {
    nextText,
    insertedStart: match.start,
    insertedEnd: match.start + inserted.length,
  };
}

export function replaceAllMatches(
  text: string,
  query: string,
  replacement: string,
  options: SearchOptions
): { nextText: string; count: number; error?: string } {
  const result = findTextMatches(text, query, options, 20000);
  if (!result.valid) {
    return { nextText: text, count: 0, error: result.error };
  }
  if (result.matches.length === 0) {
    return { nextText: text, count: 0 };
  }

  let out = '';
  let cursor = 0;
  for (const match of result.matches) {
    out += text.slice(cursor, match.start);
    out += computeReplacementText(replacement, match, text, options);
    cursor = match.end;
  }
  out += text.slice(cursor);

  return {
    nextText: out,
    count: result.matches.length,
  };
}
