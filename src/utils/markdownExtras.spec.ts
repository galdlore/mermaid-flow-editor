import { describe, expect, it } from 'vitest';
import { normalizeCodeLanguage } from './codeLanguages';
import {
  buildMarkdownImage,
  getNextFootnoteLabel,
  insertFootnoteInMarkdown,
  validateImageSrc,
} from './markdownFootnotes';

describe('codeLanguages & markdownFootnotes helpers', () => {
  it('normalizes code block language identifiers safely', () => {
    expect(normalizeCodeLanguage('  typescript \n')).toBe('typescript');
    expect(normalizeCodeLanguage('c++')).toBe('c++');
    expect(normalizeCodeLanguage('`python`')).toBe('python');
    expect(normalizeCodeLanguage('rust lang')).toBe('rustlang');
  });

  it('validates image sources and blocks unsafe URL schemes', () => {
    expect(validateImageSrc('  https://example.com/a.png  ')).toEqual({
      ok: true,
      src: 'https://example.com/a.png',
    });
    expect(validateImageSrc('./assets/pic.webp')).toEqual({
      ok: true,
      src: './assets/pic.webp',
    });
    expect(validateImageSrc('data:image/png;base64,iVBORw0KGgo=')).toEqual({
      ok: true,
      src: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(validateImageSrc('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(validateImageSrc('javascript:alert(1)')).toEqual({ ok: false, reason: 'unsafe' });
    expect(validateImageSrc('data:image/svg+xml;base64,PHN2Zz4=')).toEqual({
      ok: false,
      reason: 'unsafe',
    });
    expect(validateImageSrc('//evil.example/img.png')).toEqual({
      ok: false,
      reason: 'unsafe',
    });

    expect(buildMarkdownImage('./pic 1.png', '図[1]')).toBe('![図\\[1\\]](./pic%201.png)');
  });

  it('auto-numbers and inserts footnotes cleanly without duplicating existing definitions', () => {
    const initial = '本文[^1]と補足[^2]。\n\n[^1]: 最初\n[^2]: 二番目\n';
    expect(getNextFootnoteLabel(initial)).toBe('3');

    const inserted = insertFootnoteInMarkdown(initial, 2, 2, '', '三番目の注釈');
    expect(inserted.label).toBe('3');
    expect(inserted.nextValue).toContain('本文[^3][^1]');
    expect(inserted.nextValue).toContain('[^3]: 三番目の注釈\n');

    const reused = insertFootnoteInMarkdown(initial, 2, 2, '1', '重複しない');
    expect(reused.nextValue.match(/\[\^1\]:/g)?.length).toBe(1);
  });
});
