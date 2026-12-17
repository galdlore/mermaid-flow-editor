import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEARCH_OPTIONS,
  expandEscapeSequences,
  expandRegexReplacement,
  findTextMatches,
  replaceAllMatches,
  replaceSingleMatch,
} from './searchReplace';

describe('searchReplace', () => {
  it('performs plain-text search with case-insensitive, case-sensitive, and whole-word options', () => {
    const text = 'Apple apple pineapple APPLE';

    const ci = findTextMatches(text, 'apple', DEFAULT_SEARCH_OPTIONS);
    expect(ci.valid).toBe(true);
    expect(ci.matches.map((m) => m.text)).toEqual(['Apple', 'apple', 'apple', 'APPLE']);

    const cs = findTextMatches(text, 'apple', {
      ...DEFAULT_SEARCH_OPTIONS,
      caseSensitive: true,
    });
    expect(cs.matches.map((m) => m.start)).toEqual([6, 16]);

    const ww = findTextMatches(text, 'apple', {
      ...DEFAULT_SEARCH_OPTIONS,
      wholeWord: true,
    });
    expect(ww.matches.map((m) => m.start)).toEqual([0, 6, 22]);
  });

  it('supports regex multiline, dotAll, zero-length match safety, and reports invalid patterns', () => {
    const md = '# Title\nBody\n## Sub';

    const ml = findTextMatches(md, '^#{1,6}\\s+(.+)$', {
      ...DEFAULT_SEARCH_OPTIONS,
      useRegex: true,
      multiline: true,
    });
    expect(ml.valid).toBe(true);
    expect(ml.matches.map((m) => m.groups[0])).toEqual(['Title', 'Sub']);

    const dotAll = findTextMatches('a\nb', 'a.b', {
      ...DEFAULT_SEARCH_OPTIONS,
      useRegex: true,
      dotAll: true,
    });
    expect(dotAll.matches.length).toBe(1);

    const zeroLen = findTextMatches('ab', '^', {
      ...DEFAULT_SEARCH_OPTIONS,
      useRegex: true,
      multiline: false,
    });
    expect(zeroLen.matches.length).toBe(1);

    const invalid = findTextMatches('abc', '[unclosed', {
      ...DEFAULT_SEARCH_OPTIONS,
      useRegex: true,
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.error).toBeTruthy();
  });

  it('expands capture groups, named groups, $&, $$, and escape sequences in regex mode only', () => {
    const text = '[Docs](./docs.md) and [API](./api.md)';
    const res = findTextMatches(text, '\\[(?<label>[^\\]]+)\\]\\(([^)]+)\\)', {
      ...DEFAULT_SEARCH_OPTIONS,
      useRegex: true,
    });
    expect(res.matches.length).toBe(2);

    const expanded = expandRegexReplacement('$<label> -> $2 ($&) $$1\\n', res.matches[0], text);
    expect(expanded).toBe('Docs -> ./docs.md ([Docs](./docs.md)) $1\n');

    const singlePlain = replaceSingleMatch('hello $1', {
      start: 0,
      end: 5,
      text: 'hello',
      groups: ['x'],
      namedGroups: {},
    }, '$1', false);
    expect(singlePlain.nextText).toBe('$1 $1');

    const replacedAll = replaceAllMatches(
      text,
      '\\[([^\\]]+)\\]\\(([^)]+)\\)',
      '$1 ($2)',
      { ...DEFAULT_SEARCH_OPTIONS, useRegex: true }
    );
    expect(replacedAll.count).toBe(2);
    expect(replacedAll.nextText).toBe('Docs (./docs.md) and API (./api.md)');
  });

  it('searches and replaces tabs (\\t) and newlines (\\n) in escape mode while keeping regex metacharacters literal', () => {
    expect(expandEscapeSequences('a\\tb\\nc\\\\d\\x')).toBe('a\tb\nc\\d\\x');

    const tsv = 'col1\tcol2\nrow1\trow2';
    const foundTab = findTextMatches(tsv, '\\t', {
      ...DEFAULT_SEARCH_OPTIONS,
      useEscape: true,
    });
    expect(foundTab.valid).toBe(true);
    expect(foundTab.matches.map((m) => m.start)).toEqual([4, 14]);

    const replacedTabToNewline = replaceAllMatches(tsv, '\\t', '\\n', {
      ...DEFAULT_SEARCH_OPTIONS,
      useEscape: true,
    });
    expect(replacedTabToNewline.count).toBe(2);
    expect(replacedTabToNewline.nextText).toBe('col1\ncol2\nrow1\nrow2');

    // エスケープモードでは . や $1 は正規表現として解釈されず文字通り扱われる
    const literalDot = replaceAllMatches('a.b\tc.d', '.b\\t', '$1\\n', {
      ...DEFAULT_SEARCH_OPTIONS,
      useEscape: true,
    });
    expect(literalDot.count).toBe(1);
    expect(literalDot.nextText).toBe('a$1\nc.d');

    const singleWithEscape = replaceSingleMatch(
      'foo\tbar',
      { start: 3, end: 4, text: '\t', groups: [], namedGroups: {} },
      '\\n',
      false,
      true
    );
    expect(singleWithEscape.nextText).toBe('foo\nbar');
  });
});
