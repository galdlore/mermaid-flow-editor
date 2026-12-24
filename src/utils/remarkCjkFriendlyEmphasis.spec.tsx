import { render } from '@testing-library/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { remarkCjkFriendlyEmphasis } from './remarkCjkFriendlyEmphasis';
import { remarkExtendedInline } from './remarkExtendedMarkdown';

function renderMarkdown(markdown: string) {
  return render(
    <ReactMarkdown
      remarkPlugins={[
        [remarkGfm, { singleTilde: false }],
        remarkCjkFriendlyEmphasis,
        remarkExtendedInline,
      ]}
    >
      {markdown}
    </ReactMarkdown>
  );
}

describe('remarkCjkFriendlyEmphasis', () => {
  it('parses bold text wrapped in Japanese brackets without shifting ranges', () => {
    const single = renderMarkdown('前文**「太字」**後文');
    expect(
      Array.from(single.container.querySelectorAll('strong')).map((el) => el.textContent)
    ).toEqual(['「太字」']);
    expect(single.container.textContent).toBe('前文「太字」後文');
    single.unmount();

    const pair = renderMarkdown('前文**「太字」**後文**別の太字**末尾');
    expect(
      Array.from(pair.container.querySelectorAll('strong')).map((el) => el.textContent)
    ).toEqual(['「太字」', '別の太字']);
    expect(pair.container.textContent).toBe('前文「太字」後文別の太字末尾');
    pair.unmount();

    const longSpan = renderMarkdown('**「太字」**長い文章がずっと続いて**最後**');
    expect(
      Array.from(longSpan.container.querySelectorAll('strong')).map((el) => el.textContent)
    ).toEqual(['「太字」', '最後']);
    longSpan.unmount();
  });

  it('supports Japanese periods and fullwidth/halfwidth parentheses inside bold', () => {
    const period = renderMarkdown('前文**太字。**後文');
    expect(
      Array.from(period.container.querySelectorAll('strong')).map((el) => el.textContent)
    ).toEqual(['太字。']);
    period.unmount();

    const fullParen = renderMarkdown('前文**（注）**後文');
    expect(
      Array.from(fullParen.container.querySelectorAll('strong')).map((el) => el.textContent)
    ).toEqual(['（注）']);
    fullParen.unmount();

    const halfParen = renderMarkdown('前文**(注)**後文');
    expect(
      Array.from(halfParen.container.querySelectorAll('strong')).map((el) => el.textContent)
    ).toEqual(['(注)']);
    halfParen.unmount();
  });

  it('supports CJK-adjacent italic, nested strong+emphasis, and double-tilde strikethrough while preserving single-tilde subscript', () => {
    const italic = renderMarkdown('前文*「斜体」*後文');
    expect(
      Array.from(italic.container.querySelectorAll('em')).map((el) => el.textContent)
    ).toEqual(['「斜体」']);
    italic.unmount();

    const nested = renderMarkdown('***「太字斜体」***後文');
    expect(nested.container.querySelector('em strong')?.textContent).toBe('「太字斜体」');
    nested.unmount();

    const strike = renderMarkdown('前文~~「打消し」~~後文');
    expect(
      Array.from(strike.container.querySelectorAll('del')).map((el) => el.textContent)
    ).toEqual(['「打消し」']);
    strike.unmount();

    const mixed = renderMarkdown('H~2~O と ~~「打消し」~~後文');
    expect(mixed.container.querySelector('sub')?.textContent).toBe('2');
    expect(mixed.container.querySelector('del')?.textContent).toBe('「打消し」');
    mixed.unmount();
  });

  it('keeps pure ASCII CommonMark rules unchanged', () => {
    const asciiPunct = renderMarkdown('foo**(bar)**baz');
    expect(asciiPunct.container.querySelector('strong')).toBeNull();
    expect(asciiPunct.container.textContent).toBe('foo**(bar)**baz');
    asciiPunct.unmount();

    const asciiMixed = renderMarkdown('a_b_c **bold** _italic_');
    expect(asciiMixed.container.querySelector('strong')?.textContent).toBe('bold');
    expect(asciiMixed.container.querySelector('em')?.textContent).toBe('italic');
    expect(asciiMixed.container.textContent).toContain('a_b_c');
    asciiMixed.unmount();
  });
});
