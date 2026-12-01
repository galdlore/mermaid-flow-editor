import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  getGuidePageContent,
  getGuidePageFileName,
  INITIAL_MARKDOWN_EN,
  INITIAL_MARKDOWN_JA,
  resolveBuiltInGuidePageFromHref,
  type GuidePageId,
} from './templates';

describe('Help guide version injection and multi-page navigation', () => {
  it('embeds package.json version into Japanese and English guide headings', () => {
    const pkg = JSON.parse(
      readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8')
    ) as { version: string };

    expect(APP_VERSION).toBe(pkg.version);
    expect(INITIAL_MARKDOWN_JA).toContain(`# Mermaid Flow Editor 使い方ガイド (v${pkg.version})`);
    expect(INITIAL_MARKDOWN_EN).toContain(`# Mermaid Flow Editor Usage Guide (v${pkg.version})`);
  });

  it('resolves all built-in guide links and returns clean multi-page guide contents', () => {
    expect(resolveBuiltInGuidePageFromHref('./guide.md')).toBe('index');
    expect(resolveBuiltInGuidePageFromHref('./markdown-showcase.md#sec')).toBe('markdown-showcase');
    expect(resolveBuiltInGuidePageFromHref('/regex-guide.md?foo=1')).toBe('regex-guide');
    expect(resolveBuiltInGuidePageFromHref('mermaid-and-workflow.md')).toBe('mermaid-and-workflow');
    expect(resolveBuiltInGuidePageFromHref('./other-doc.md')).toBeNull();

    const pageIds: GuidePageId[] = [
      'index',
      'markdown-showcase',
      'regex-guide',
      'mermaid-and-workflow',
    ];
    for (const id of pageIds) {
      const ja = getGuidePageContent(id, 'ja');
      const en = getGuidePageContent(id, 'en');
      expect(ja).toContain('[TOC]');
      expect(en).toContain('[TOC]');
      expect(getGuidePageFileName(id, 'ja')).toMatch(/\.md$/);
      expect(getGuidePageFileName(id, 'en')).toMatch(/\.md$/);
      expect(/\p{Extended_Pictographic}/u.test(ja)).toBe(false);
      expect(ja.includes('\u2014')).toBe(false);
    }

    expect(INITIAL_MARKDOWN_JA).toContain('./markdown-showcase.md');
    expect(INITIAL_MARKDOWN_JA).toContain('./regex-guide.md');
    expect(INITIAL_MARKDOWN_JA).toContain('./mermaid-and-workflow.md');
  });
});
