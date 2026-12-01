import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEARCH_OPTIONS,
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
});
