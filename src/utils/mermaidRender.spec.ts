import { beforeEach, describe, expect, it, vi } from 'vitest';

const { initializeMock, renderMock } = vi.hoisted(() => ({
  initializeMock: vi.fn(),
  renderMock: vi.fn(),
}));

vi.mock('mermaid', () => ({
  default: {
    initialize: initializeMock,
    render: renderMock,
  },
}));

import {
  clearMermaidRenderCache,
  renderMermaidSvg,
  rewriteMermaidSvgRenderId,
  sanitizeRenderedSvg,
} from './mermaidRender';

describe('sanitizeRenderedSvg', () => {
  it('strips dangerous tags, event attributes, and unsafe hrefs while keeping safe SVG content', () => {
    const dirtySvg = `
      <svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)" viewBox="0 0 100 100">
        <script>alert('xss')</script>
        <iframe src="https://evil.example"></iframe>
        <g onclick="steal()">
          <a href="javascript:alert(2)"><rect width="20" height="20" /></a>
          <a href="data:text/html,xss"><text>bad</text></a>
          <a href="https://mermaid.js.org/"><text>safe external</text></a>
          <a href="#node-1"><text>safe anchor</text></a>
        </g>
      </svg>
    `;

    const cleaned = sanitizeRenderedSvg(dirtySvg);
    const parser = new DOMParser();
    const doc = parser.parseFromString(cleaned, 'image/svg+xml');
    const svg = doc.querySelector('svg');

    expect(svg).not.toBeNull();
    expect(svg?.hasAttribute('onload')).toBe(false);
    expect(doc.querySelector('script')).toBeNull();
    expect(doc.querySelector('iframe')).toBeNull();

    const g = doc.querySelector('g');
    expect(g?.hasAttribute('onclick')).toBe(false);

    const links = Array.from(doc.querySelectorAll('a'));
    expect(links).toHaveLength(4);
    expect(links[0].hasAttribute('href')).toBe(false);
    expect(links[1].hasAttribute('href')).toBe(false);
    expect(links[2].getAttribute('href')).toBe('https://mermaid.js.org/');
    expect(links[3].getAttribute('href')).toBe('#node-1');
  });

  it('returns empty string when input contains no svg element', () => {
    expect(sanitizeRenderedSvg('')).toBe('');
    expect(sanitizeRenderedSvg('<div>not an svg</div>')).toBe('');
  });
});

describe('renderMermaidSvg dynamic loading and error handling', () => {
  beforeEach(() => {
    clearMermaidRenderCache();
    renderMock.mockReset();
  });

  it('initializes mermaid once across concurrent calls, sanitizes SVG output, and caches results', async () => {
    renderMock
      .mockResolvedValueOnce({
        svg: '<svg onload="evil()"><script>bad()</script><text>first</text></svg>',
      })
      .mockResolvedValueOnce({
        svg: '<svg><text>second</text></svg>',
      });

    const [first, second] = await Promise.all([
      renderMermaidSvg('m-1', 'flowchart TD\nA-->B'),
      renderMermaidSvg('m-2', 'flowchart TD\nC-->D'),
    ]);

    expect(initializeMock).toHaveBeenCalledTimes(1);
    expect(initializeMock).toHaveBeenCalledWith({
      startOnLoad: false,
      securityLevel: 'strict',
    });
    expect(first.error).toBeNull();
    expect(first.svg).not.toContain('<script');
    expect(first.svg).not.toContain('onload');
    expect(first.svg).toContain('first');
    expect(second.error).toBeNull();
    expect(second.svg).toContain('second');

    const cached = await renderMermaidSvg('m-1-repeat', 'flowchart TD\nA-->B');
    expect(cached).toEqual(first);
    expect(renderMock).toHaveBeenCalledTimes(2);
  });

  it('returns an error message without throwing when mermaid.render rejects', async () => {
    renderMock.mockRejectedValueOnce(new Error('Syntax error in text'));

    const result = await renderMermaidSvg('m-err', 'invalid syntax');

    expect(result).toEqual({
      svg: '',
      error: 'Syntax error in text',
    });
  });

  it('rewrites cached SVG IDs, style selectors, defs, and marker/filter URLs per renderId while preserving text content', async () => {
    const v12Svg = `
      <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="m-1" viewBox="0 0 120 80" aria-labelledby="chart-title-m-1 custom-shadow">
        <title id="chart-title-m-1">Flow</title>
        <style>
          #m-1 { font-family: sans-serif; }
          #m-1 [data-look="neo"].node rect { stroke: url(#m-1-gradient); filter: url(#m-1-drop-shadow); }
          #m-1 .edge { marker-end: url(#m-1_flowchart-v2-pointEnd); }
          #custom-shadow { opacity: 1; }
          #m-10 { color: red; }
        </style>
        <defs>
          <filter id="m-1-drop-shadow"><feDropShadow dx="0" dy="4" /></filter>
          <filter id="custom-shadow"><feDropShadow dx="0" dy="2" /></filter>
          <linearGradient id="m-1-gradient"><stop offset="0%" /></linearGradient>
          <marker id="m-1_flowchart-v2-pointEnd"><path d="M0,0 L10,5 L0,10 z" /></marker>
        </defs>
        <g data-look="neo" class="node">
          <rect width="60" height="30" filter="url(#m-1-drop-shadow)" fill="url(#m-1-gradient)" />
          <path d="M0,0 L10,10" marker-end="url(#m-1_flowchart-v2-pointEnd)" filter="url(#custom-shadow)" />
          <use href="#m-1-drop-shadow" xlink:href="#custom-shadow" />
          <text>m-1 label</text>
        </g>
      </svg>
    `;
    renderMock.mockResolvedValueOnce({ svg: v12Svg });

    const first = await renderMermaidSvg('m-1', 'flowchart TD\nA-->B');
    const second = await renderMermaidSvg('m-print-2', 'flowchart TD\nA-->B');

    expect(renderMock).toHaveBeenCalledTimes(1);
    expect(first.svg).toContain('id="m-1"');

    const parser = new DOMParser();
    const doc = parser.parseFromString(second.svg, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');
    expect(svgEl?.getAttribute('id')).toBe('m-print-2');
    expect(svgEl?.getAttribute('aria-labelledby')).toBe(
      'chart-title-m-print-2 m-print-2__custom-shadow'
    );

    expect(doc.getElementById('chart-title-m-print-2')).not.toBeNull();
    expect(doc.getElementById('m-print-2-drop-shadow')).not.toBeNull();
    expect(doc.getElementById('m-print-2__custom-shadow')).not.toBeNull();
    expect(doc.getElementById('m-print-2-gradient')).not.toBeNull();
    expect(doc.getElementById('m-print-2_flowchart-v2-pointEnd')).not.toBeNull();
    expect(doc.getElementById('m-1')).toBeNull();
    expect(doc.getElementById('m-1-drop-shadow')).toBeNull();
    expect(doc.getElementById('custom-shadow')).toBeNull();

    const styleText = doc.querySelector('style')?.textContent ?? '';
    expect(styleText).toContain('#m-print-2 {');
    expect(styleText).toContain('url(#m-print-2-gradient)');
    expect(styleText).toContain('url(#m-print-2-drop-shadow)');
    expect(styleText).toContain('url(#m-print-2_flowchart-v2-pointEnd)');
    expect(styleText).toContain('#m-print-2__custom-shadow');
    expect(styleText).toContain('#m-10');
    expect(styleText).not.toContain('#m-1 ');
    expect(styleText).not.toContain('#m-1-');

    const rect = doc.querySelector('rect');
    expect(rect?.getAttribute('filter')).toBe('url(#m-print-2-drop-shadow)');
    expect(rect?.getAttribute('fill')).toBe('url(#m-print-2-gradient)');

    const path = doc.querySelector('g.node > path');
    expect(path?.getAttribute('marker-end')).toBe(
      'url(#m-print-2_flowchart-v2-pointEnd)'
    );
    expect(path?.getAttribute('filter')).toBe('url(#m-print-2__custom-shadow)');

    const useEl = doc.querySelector('use');
    expect(useEl?.getAttribute('href')).toBe('#m-print-2-drop-shadow');
    expect(
      useEl?.getAttribute('xlink:href') ??
        useEl?.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
    ).toBe('#m-print-2__custom-shadow');

    expect(doc.querySelector('text')?.textContent).toBe('m-1 label');
    expect(rewriteMermaidSvgRenderId(first.svg, 'm-1', 'm-1')).toBe(first.svg);
  });
});
