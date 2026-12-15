import { render } from '@testing-library/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { describe, expect, it } from 'vitest';
import { extractMarkdownHeadings } from './markdownOutline';
import {
  remarkExtendedInline,
  remarkGithubAlerts,
  remarkSafeDetails,
  remarkTocAndHeadingIds,
} from './remarkExtendedMarkdown';
import { remarkTableCellBr } from './remarkTableCellBr';

describe('markdownOutline & remarkExtendedMarkdown', () => {
  it('extracts headings outside fenced code blocks and generates unique slugs', () => {
    const md = [
      '# 概要',
      '```md',
      '# コード内の見出しは無視',
      '```',
      '## 設計',
      '## 設計',
      '### API `fetch` [ガイド](https://example.com)',
    ].join('\n');

    const headings = extractMarkdownHeadings(md);
    expect(headings).toHaveLength(4);
    expect(headings.map((h) => [h.level, h.text, h.id])).toEqual([
      [1, '概要', '概要'],
      [2, '設計', '設計'],
      [2, '設計', '設計-1'],
      [3, 'API fetch ガイド', 'api-fetch-ガイド'],
    ]);
  });

  it('transforms all 5 GitHub alert types into div.markdown-alert', () => {
    const md = [
      '> [!NOTE]\n> 補足',
      '',
      '> [!TIP]\n> ヒント',
      '',
      '> [!IMPORTANT]\n> 重要',
      '',
      '> [!WARNING]\n> 警告',
      '',
      '> [!CAUTION]\n> 注意',
    ].join('\n');

    const { container } = render(
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkGithubAlerts]}>{md}</ReactMarkdown>
    );

    expect(container.querySelector('.markdown-alert-note .markdown-alert-title')?.textContent).toBe(
      'Note'
    );
    expect(container.querySelector('.markdown-alert-tip .markdown-alert-title')?.textContent).toBe(
      'Tip'
    );
    expect(
      container.querySelector('.markdown-alert-important .markdown-alert-title')?.textContent
    ).toBe('Important');
    expect(
      container.querySelector('.markdown-alert-warning .markdown-alert-title')?.textContent
    ).toBe('Warning');
    expect(
      container.querySelector('.markdown-alert-caution .markdown-alert-title')?.textContent
    ).toBe('Caution');
  });

  it('supports safe <details><summary> blocks (multiline & open) while keeping <script> escaped', () => {
    const md = [
      '<details open>',
      '<summary>詳細セクション</summary>',
      '',
      '**太字本文** と `code`',
      '',
      '</details>',
      '',
      '<details><summary>単一ブロック</summary>本文のみ <script>alert(1)</script></details>',
      '',
      '<script>alert("xss")</script>',
    ].join('\n');

    const { container } = render(
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkSafeDetails]}>{md}</ReactMarkdown>
    );

    const detailsEls = container.querySelectorAll('details.markdown-details');
    expect(detailsEls).toHaveLength(2);
    expect(detailsEls[0]).toHaveAttribute('open');
    expect(detailsEls[0].querySelector('summary')?.textContent).toBe('詳細セクション');
    expect(detailsEls[0].querySelector('strong')?.textContent).toBe('太字本文');

    expect(detailsEls[1]).not.toHaveAttribute('open');
    expect(detailsEls[1].querySelector('summary')?.textContent).toBe('単一ブロック');
    expect(detailsEls[1].textContent).toContain('<script>alert(1)</script>');
    expect(container.querySelector('script')).toBeNull();
  });

  it('parses ==highlight==, ^sup^, ~sub~ without breaking GFM strikethrough, footnotes, or inline code', () => {
    const md = [
      '==強調ハイライト== と ~~取り消し線~~ と `==code内は無視==`',
      '',
      'H~2~O と x^2^ と 脚注[^1]',
      '',
      '[^1]: 補足テキスト',
    ].join('\n');

    const { container } = render(
      <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkExtendedInline]}>
        {md}
      </ReactMarkdown>
    );

    expect(container.querySelector('mark.markdown-highlight')?.textContent).toBe('強調ハイライト');
    expect(container.querySelector('del')?.textContent).toBe('取り消し線');
    expect(container.querySelector('code')?.textContent).toBe('==code内は無視==');
    expect(container.querySelector('sub')?.textContent).toBe('2');

    const sups = Array.from(container.querySelectorAll('sup'));
    expect(sups.some((el) => el.textContent === '2')).toBe(true);
    expect(container.querySelector('section.footnotes')).not.toBeNull();
  });

  it('assigns heading ids, builds [TOC], renders KaTeX, and skips highlight.js on mermaid', () => {
    const md = [
      '[TOC]',
      '',
      '# 最初の章',
      '',
      '## 次の節',
      '',
      '$E = mc^2$',
      '',
      '```ts',
      'const value = 42;',
      '```',
      '',
      '```mermaid',
      'flowchart TD',
      '  A-->B',
      '```',
    ].join('\n');

    const { container } = render(
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, remarkTocAndHeadingIds]}
        rehypePlugins={[
          [rehypeKatex, { strict: 'ignore', throwOnError: false }],
          [rehypeHighlight, { plainText: ['mermaid'], detect: false }],
        ]}
      >
        {md}
      </ReactMarkdown>
    );

    const h1 = container.querySelector('h1');
    const h2 = container.querySelector('h2');
    expect(h1?.id).toBe('最初の章');
    expect(h2?.id).toBe('次の節');

    const tocLinks = Array.from(container.querySelectorAll('nav.markdown-toc a'));
    expect(tocLinks.map((a) => a.getAttribute('href'))).toEqual([
      `#${encodeURIComponent('最初の章')}`,
      `#${encodeURIComponent('次の節')}`,
    ]);
    expect(container.querySelector('.katex')).not.toBeNull();
    expect(container.querySelector('code.language-ts .hljs-keyword')?.textContent).toBe('const');
    expect(container.querySelector('code.language-mermaid .hljs-keyword')).toBeNull();
    expect(container.querySelector('code.language-mermaid')?.textContent).toContain('flowchart TD');
  });

  it('keeps charOffset accurate across mixed CRLF/LF newlines and blocks unsafe details attributes', () => {
    const mixedMd = '# First\r\n\n## Second\n### H~2~O and $x$';
    const headings = extractMarkdownHeadings(mixedMd);
    expect(headings).toHaveLength(3);
    expect(mixedMd.slice(headings[1].charOffset, headings[1].charOffset + 9)).toBe('## Second');
    expect(headings[2].text).toBe('H2O and x');

    const unsafeHtml = [
      '<details open onclick="alert(1)">',
      '<summary>危険な属性</summary>',
      '',
      '本文',
      '',
      '</details>',
      '',
      '<details>',
      '<summary>外側</summary>',
      '',
      '<details>',
      '<summary>内側</summary>',
      '',
      '入れ子本文',
      '',
      '</details>',
      '',
      '</details>',
    ].join('\n');

    const { container } = render(
      <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkSafeDetails]}>
        {unsafeHtml}
      </ReactMarkdown>
    );

    const detailsEls = container.querySelectorAll('details.markdown-details');
    // 外側と内側のネストした2つだけが安全な details になり、onclick 属性付きは変換されない
    expect(detailsEls).toHaveLength(2);
    expect(detailsEls[0].querySelector('summary')?.textContent).toBe('外側');
    expect(detailsEls[1].querySelector('summary')?.textContent).toBe('内側');
    expect(container.querySelector('[onclick]')).toBeNull();
  });

  it('renders <br> in paragraphs and standalone lines safely without rendering raw HTML', () => {
    const md = [
      '1行目<br>',
      '2行目',
      '',
      '<br>',
      '',
      '末尾<br/>付き',
      '',
      '<script>alert(1)</script>',
      '',
      '| 見出し |',
      '| --- |',
      '| セル1<br>セル2 |',
    ].join('\n');

    const { container } = render(
      <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkTableCellBr]}>
        {md}
      </ReactMarkdown>
    );

    expect(container.querySelectorAll('br').length).toBeGreaterThanOrEqual(4);
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).not.toContain('\\');
    expect(container.querySelector('td')?.querySelectorAll('br')).toHaveLength(1);
  });
});
