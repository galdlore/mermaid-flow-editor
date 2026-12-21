import { createRef, forwardRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import MarkdownEditor, { type MarkdownEditorHandle } from './MarkdownEditor';
import { renderMermaidSvg } from '../utils/mermaidRender';
import { DEFAULT_SEARCH_OPTIONS, type SearchOptions } from '../utils/searchReplace';

vi.mock('./WysiwygEditor', () => ({
  default: forwardRef<HTMLDivElement>((_props, ref) => (
    <div ref={ref} data-testid="wysiwyg-mock" />
  )),
}));

vi.mock('../utils/mermaidRender', () => ({
  renderMermaidSvg: vi.fn().mockResolvedValue({ svg: '<svg></svg>', error: null }),
}));

function ControlledSplitEditor({
  initialValue,
  editorRef,
  onOpenMarkdownLink,
  isDocumentLink,
  outlineOpen = false,
  onCloseOutline,
}: {
  initialValue: string;
  editorRef?: React.RefObject<MarkdownEditorHandle>;
  onOpenMarkdownLink?: (href: string) => void;
  isDocumentLink?: (href: string) => boolean;
  outlineOpen?: boolean;
  onCloseOutline?: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <I18nProvider>
      <MarkdownEditor
        ref={editorRef}
        value={value}
        onChange={setValue}
        onEditMermaid={vi.fn()}
        onOpenMarkdownLink={onOpenMarkdownLink}
        isDocumentLink={isDocumentLink}
        editorMode="split"
        onChangeEditorMode={vi.fn()}
        tabSize={2}
        outlineOpen={outlineOpen}
        onCloseOutline={onCloseOutline}
      />
    </I18nProvider>
  );
}

describe('MarkdownEditor split mode keyboard editing', () => {
  it('continues bullet and ordered lists on Enter and indents on Tab', () => {
    render(<ControlledSplitEditor initialValue={'1. first\n2. third'} />);

    expect(screen.queryByTestId('wysiwyg-mock')).toBeNull();

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;

    const endOfFirst = '1. first'.length;
    textarea.setSelectionRange(endOfFirst, endOfFirst);
    fireEvent.keyDown(textarea, { key: 'Enter' });

    expect(textarea.value).toBe('1. first\n2. \n3. third');

    const lineStart = '1. first\n'.length;
    textarea.setSelectionRange(lineStart, lineStart);
    fireEvent.keyDown(textarea, { key: 'Tab' });

    expect(textarea.value).toBe('1. first\n  2. \n3. third');
  });

  it('intercepts in-app markdown document links in preview and marks external links safely', async () => {
    const onOpenMarkdownLink = vi.fn();
    render(
      <ControlledSplitEditor
        initialValue={'[仕様書](./spec.md) と [外部](https://example.com)'}
        onOpenMarkdownLink={onOpenMarkdownLink}
        isDocumentLink={(href) => href.endsWith('.md')}
      />
    );

    const specLink = await screen.findByRole('link', { name: '仕様書' }, { timeout: 4000 });
    expect(specLink).toHaveClass('markdown-doc-link');
    expect(specLink).not.toHaveAttribute('target', '_blank');

    const clickResult = fireEvent.click(specLink);
    expect(clickResult).toBe(false);
    expect(onOpenMarkdownLink).toHaveBeenCalledWith('./spec.md');

    const externalLink = screen.getByRole('link', { name: '外部' });
    expect(externalLink).toHaveAttribute('target', '_blank');
    expect(externalLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('unmounts split preview pane in wysiwyg mode and renders clean HTML on demand for export', async () => {
    vi.mocked(renderMermaidSvg).mockClear();
    const editorRef = createRef<MarkdownEditorHandle>();
    const md = '# タイトル\n\n```mermaid\nflowchart TD\n  A-->B\n```';

    render(
      <I18nProvider>
        <MarkdownEditor
          ref={editorRef}
          value={md}
          onChange={vi.fn()}
          onEditMermaid={vi.fn()}
          editorMode="wysiwyg"
          onChangeEditorMode={vi.fn()}
          tabSize={2}
        />
      </I18nProvider>
    );

    expect(document.querySelector('.editor-pane-left')).toBeNull();
    expect(document.querySelector('.editor-pane-right')).toBeNull();

    const exportedHtml =
      (await editorRef.current?.getExportablePreviewHtmlAsync()) ?? '';

    expect(exportedHtml).toContain('<h1 id="タイトル">タイトル</h1>');
    expect(exportedHtml).toContain('<svg></svg>');
    expect(exportedHtml).not.toContain('mermaid-edit-float-btn');
    expect(document.querySelector('.editor-pane-right')).toBeNull();
  });

  it('does not re-render unchanged Mermaid blocks when editing surrounding text in split mode', async () => {
    vi.mocked(renderMermaidSvg).mockClear();
    const initial = '```mermaid\nflowchart TD\n  A-->B\n```\n\nメモ1';
    render(<ControlledSplitEditor initialValue={initial} />);

    await waitFor(() => {
      expect(vi.mocked(renderMermaidSvg)).toHaveBeenCalledTimes(1);
    });

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;

    fireEvent.change(textarea, {
      target: { value: '```mermaid\nflowchart TD\n  A-->B\n```\n\nメモ2' },
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
    });

    expect(vi.mocked(renderMermaidSvg)).toHaveBeenCalledTimes(1);
  });

  it('renders <br> inside table cells safely as line breaks in split preview without executing raw HTML', () => {
    render(
      <ControlledSplitEditor
        initialValue={'| H1 | H2 |\n| - | - |\n| line1<br>line2 | <script>alert(1)</script> |'}
      />
    );

    const previewBody = document.querySelector('.markdown-preview-body') as HTMLElement;
    expect(previewBody).not.toBeNull();
    const cells = previewBody.querySelectorAll('td');
    expect(cells.length).toBe(2);
    expect(cells[0].querySelectorAll('br').length).toBe(1);
    expect(cells[0].textContent).toBe('line1\nline2');
    expect(previewBody.querySelector('script')).toBeNull();
    expect(cells[1].textContent).toContain('<script>alert(1)</script>');
  });

  it('inserts horizontal rule with blank line separation in split mode to avoid Setext headings', async () => {
    const editorRef = createRef<MarkdownEditorHandle>();
    render(<ControlledSplitEditor initialValue="段落テキスト" editorRef={editorRef} />);

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;

    const endPos = '段落テキスト'.length;
    textarea.setSelectionRange(endPos, endPos);
    act(() => {
      editorRef.current?.insertHorizontalRule();
    });

    expect(textarea.value).toBe('段落テキスト\n\n---\n\n');

    await waitFor(() => {
      const previewBody = document.querySelector('.markdown-preview-body') as HTMLElement;
      expect(previewBody.querySelector('hr')).not.toBeNull();
      expect(previewBody.querySelector('h2')).toBeNull();
    });
  });

  it('finds and replaces with regex capture groups in split mode', () => {
    function SplitFindReplaceHarness() {
      const [value, setValue] = useState('[Guide](./guide.md) and [Spec](./spec.md)');
      const [query, setQuery] = useState('\\[([^\\]]+)\\]\\(([^)]+)\\)');
      const [replaceText, setReplaceText] = useState('$1 -> $2');
      const [options, setOptions] = useState<SearchOptions>({
        ...DEFAULT_SEARCH_OPTIONS,
        useRegex: true,
      });

      return (
        <I18nProvider>
          <MarkdownEditor
            value={value}
            onChange={setValue}
            onEditMermaid={vi.fn()}
            editorMode="split"
            onChangeEditorMode={vi.fn()}
            tabSize={2}
            findReplaceOpen
            replaceExpanded
            searchQuery={query}
            replaceText={replaceText}
            searchOptions={options}
            onChangeSearchQuery={setQuery}
            onChangeReplaceText={setReplaceText}
            onChangeSearchOptions={setOptions}
          />
        </I18nProvider>
      );
    }

    render(<SplitFindReplaceHarness />);

    expect(screen.getByText('1 / 2 件')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'すべて置換' }));

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;
    expect(textarea.value).toBe('Guide -> ./guide.md and Spec -> ./spec.md');
  });

  it('supports H4-H6, inline code, image, code block language badge, and footnotes in split mode', async () => {
    const editorRef = createRef<MarkdownEditorHandle>();
    render(<ControlledSplitEditor initialValue="" editorRef={editorRef} />);

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;

    act(() => {
      editorRef.current?.applyHeading(4);
    });
    act(() => {
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      editorRef.current?.insertAtCursor('見出し4\n\n');
    });
    act(() => {
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      editorRef.current?.applyInlineCode();
    });
    act(() => {
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      editorRef.current?.insertAtCursor('\n\n');
    });
    act(() => {
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      editorRef.current?.insertImage('./img.png', '図');
    });
    act(() => {
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      editorRef.current?.applyCodeBlock('typescript');
    });
    act(() => {
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      editorRef.current?.insertFootnote('1', '脚注の説明');
    });

    expect(textarea.value).toContain('#### 見出し4');
    expect(textarea.value).toContain('`code`');
    expect(textarea.value).toContain('![図](./img.png)');
    expect(textarea.value).toContain('```typescript');
    expect(textarea.value).toContain('[^1]');
    expect(textarea.value).toContain('[^1]: 脚注の説明');

    await waitFor(() => {
      const previewBody = document.querySelector('.markdown-preview-body') as HTMLElement;
      expect(previewBody.querySelector('h4')).not.toBeNull();
      expect(previewBody.querySelector('.markdown-code-lang-badge')?.textContent).toBe(
        'typescript'
      );
      expect(previewBody.querySelector('img')?.getAttribute('src')).toBe('./img.png');
      expect(previewBody.querySelector('section.footnotes')).not.toBeNull();
    });
  });

  it('supports formatting shortcuts (Ctrl+B/I/E/K/Shift+X) with toggle unwrap and table helpers in split mode', () => {
    render(<ControlledSplitEditor initialValue={'word\n\n| Col1 | Col2 |\n| --- | --- |\n| a | b |'} />);

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;

    textarea.setSelectionRange(0, 4);
    fireEvent.keyDown(textarea, { key: 'b', ctrlKey: true });
    expect(textarea.value.startsWith('**word**')).toBe(true);

    textarea.setSelectionRange(2, 6);
    fireEvent.keyDown(textarea, { key: 'b', ctrlKey: true });
    expect(textarea.value.startsWith('word')).toBe(true);

    textarea.setSelectionRange(0, 4);
    fireEvent.keyDown(textarea, { key: 'e', ctrlKey: true });
    expect(textarea.value.startsWith('`word`')).toBe(true);

    const col2Pos = textarea.value.indexOf('Col2');
    textarea.setSelectionRange(col2Pos, col2Pos);
    fireEvent.select(textarea);

    const centerBtn = screen.getByRole('button', { name: '現在の列を中央揃え' });
    fireEvent.click(centerBtn);
    expect(textarea.value).toContain('| --- | :---: |');

    const updatedCol2Pos = textarea.value.indexOf('Col2');
    textarea.setSelectionRange(updatedCol2Pos, updatedCol2Pos);
    const addRowBtn = screen.getByRole('button', { name: '+ 行' });
    fireEvent.click(addRowBtn);
    expect(textarea.value).toContain('|  |  |\n| a | b |');
  });

  it('renders extended Markdown in preview, strips copy button on export, and navigates headings via OutlinePanel', async () => {
    const editorRef = createRef<MarkdownEditorHandle>();
    const onCloseOutline = vi.fn();
    const md = [
      '[TOC]',
      '',
      '# 第1章',
      '',
      '数式 $a^2 + b^2 = c^2$ と ==ハイライト== と H~2~O',
      '',
      '> [!NOTE]',
      '> 補足メッセージ',
      '',
      '<details>',
      '<summary>詳細</summary>',
      '',
      '隠しテキスト',
      '',
      '</details>',
      '',
      '```ts',
      'const greeting = "hello";',
      '```',
      '',
      '```mermaid',
      'flowchart TD',
      '  A-->B',
      '```',
    ].join('\n');

    render(
      <ControlledSplitEditor
        initialValue={md}
        editorRef={editorRef}
        outlineOpen
        onCloseOutline={onCloseOutline}
      />
    );

    await waitFor(() => {
      const previewBody = document.querySelector('.markdown-preview-body') as HTMLElement;
      expect(previewBody.querySelector('.katex')).not.toBeNull();
      expect(previewBody.querySelector('.markdown-alert-note')).not.toBeNull();
      expect(previewBody.querySelector('details.markdown-details > summary')?.textContent).toBe(
        '詳細'
      );
      expect(previewBody.querySelector('mark.markdown-highlight')?.textContent).toBe('ハイライト');
      expect(previewBody.querySelector('sub')?.textContent).toBe('2');
      expect(
        previewBody.querySelector(`nav.markdown-toc a[href="#${encodeURIComponent('第1章')}"]`)
      ).not.toBeNull();
      expect(previewBody.querySelector('.hljs-keyword')?.textContent).toBe('const');
      expect(previewBody.querySelector('.markdown-code-copy-btn')).not.toBeNull();
      expect(previewBody.querySelector('[data-mermaid-block="true"] svg')).not.toBeNull();
    });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const copyBtn = document.querySelector('.markdown-code-copy-btn') as HTMLButtonElement;
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith('const greeting = "hello";');
    expect(copyBtn.textContent).toContain('コピー済み');

    const exported = editorRef.current?.getExportablePreviewHtml() ?? '';
    expect(exported).not.toContain('markdown-code-copy-btn');
    expect(exported).toContain('markdown-alert-note');

    const outlineBtn = screen.getByRole('button', { name: /第1章/ });
    fireEvent.click(outlineBtn);
    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe('# 第1章');

    act(() => {
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      editorRef.current?.insertExtendedSyntax('alertTip');
    });
    expect(textarea.value).toContain('> [!TIP]');
  });

  it('inserts line breaks, converts heading to ordered list, and clears formatting in split mode', () => {
    const editorRef = createRef<MarkdownEditorHandle>();
    render(
      <ControlledSplitEditor
        initialValue={'## Title\n\n| A | B |\n| --- | --- |\n| c1 | c2 |'}
        editorRef={editorRef}
      />
    );

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;

    // 見出し行で applyOrderedList を呼ぶと ## Title が 1. Title に切り替わる
    textarea.setSelectionRange(4, 4);
    act(() => {
      editorRef.current?.applyOrderedList();
    });
    expect(textarea.value.startsWith('1. Title')).toBe(true);

    // Ctrl+\ で書式クリア
    textarea.setSelectionRange(0, '1. Title'.length);
    fireEvent.keyDown(textarea, { key: '\\', ctrlKey: true });
    expect(textarea.value.startsWith('Title')).toBe(true);

    // 段落内で insertLineBreak を呼ぶと <br>\n が入る
    textarea.setSelectionRange(5, 5);
    act(() => {
      editorRef.current?.insertLineBreak();
    });
    expect(textarea.value.startsWith('Title<br>\n')).toBe(true);

    // Shift+Enter でも段落内に <br>\n が入る
    textarea.setSelectionRange('Title<br>\n'.length, 'Title<br>\n'.length);
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(textarea.value.startsWith('Title<br>\n<br>\n')).toBe(true);

    // テーブル内で insertLineBreak と Shift+Enter を呼ぶと <br> が入る
    const cellPos = textarea.value.indexOf('c1') + 2;
    textarea.setSelectionRange(cellPos, cellPos);
    act(() => {
      editorRef.current?.insertLineBreak();
    });
    expect(textarea.value).toContain('| c1<br> | c2 |');

    const cellPos2 = textarea.value.indexOf('c1<br>') + 'c1<br>'.length;
    textarea.setSelectionRange(cellPos2, cellPos2);
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(textarea.value).toContain('| c1<br><br> | c2 |');
  });
});

describe('MarkdownEditor split mode scroll synchronization', () => {
  afterEach(() => {
    localStorage.removeItem('mermaid_editor_split_scroll_sync');
  });

  it('annotates preview blocks with data-source-line and strips them on HTML export', async () => {
    const editorRef = createRef<MarkdownEditorHandle>();
    const md = [
      '# 見出し1',
      '',
      '本文パラグラフ',
      '',
      '```ts',
      'const x = 1;',
      '```',
      '',
      '```mermaid',
      'flowchart TD',
      '  A-->B',
      '```',
    ].join('\n');

    render(<ControlledSplitEditor initialValue={md} editorRef={editorRef} />);

    await waitFor(() => {
      const previewBody = document.querySelector('.markdown-preview-body') as HTMLElement;
      expect(previewBody.querySelector('h1[data-source-line="1"]')).not.toBeNull();
      expect(previewBody.querySelector('p[data-source-line="3"]')).not.toBeNull();
      expect(
        previewBody.querySelector('.markdown-code-block[data-source-line="5"]')
      ).not.toBeNull();
      expect(
        previewBody.querySelector('.mermaid-pre-container[data-source-line="9"]')
      ).not.toBeNull();
    });

    const exported = editorRef.current?.getExportablePreviewHtml() ?? '';
    expect(exported).not.toContain('data-source-line');
  });

  it('syncs scroll positions bidirectionally by source-line anchors and allows toggling sync off', async () => {
    localStorage.removeItem('mermaid_editor_split_scroll_sync');
    const md = [
      '# Top Section',
      '',
      'Line 3',
      'Line 4',
      '',
      '## Mermaid Anchor',
      '',
      '```mermaid',
      'flowchart TD',
      '  A-->B',
      '```',
      '',
      '## After Mermaid',
      '',
      'Tail text 1',
      'Tail text 2',
    ].join('\n');

    render(<ControlledSplitEditor initialValue={md} />);

    const syncToggle = screen.getByRole('button', { name: 'スクロール同期' });
    expect(syncToggle).toHaveAttribute('aria-pressed', 'true');

    await waitFor(() => {
      const previewBody = document.querySelector('.markdown-preview-body') as HTMLElement;
      expect(previewBody.querySelector('h2[data-source-line="13"]')).not.toBeNull();
    });

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;
    const previewScroll = document.querySelector('.markdown-preview-scroll') as HTMLDivElement;
    const afterMermaidHeading = document.querySelector(
      'h2[data-source-line="13"]'
    ) as HTMLElement;

    // Left pane: 16 lines -> set contentHeight=320 (20px/line), clientHeight=100, scrollHeight=352 => leftMax=252
    // Right pane: clientHeight=200, scrollHeight=1200 => rightMax=1000, paddingTop=0
    Object.defineProperty(textarea, 'clientHeight', { value: 100, configurable: true });
    Object.defineProperty(textarea, 'clientWidth', { value: 0, configurable: true });
    Object.defineProperty(textarea, 'scrollHeight', { value: 352, configurable: true });
    Object.defineProperty(previewScroll, 'clientHeight', { value: 200, configurable: true });
    Object.defineProperty(previewScroll, 'scrollHeight', { value: 1200, configurable: true });

    const makeRect = (top: number, height = 40): DOMRect =>
      ({
        top,
        left: 0,
        width: 400,
        height,
        right: 400,
        bottom: top + height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    vi.spyOn(previewScroll, 'getBoundingClientRect').mockReturnValue(makeRect(0, 200));
    vi.spyOn(afterMermaidHeading, 'getBoundingClientRect').mockImplementation(() =>
      makeRect(800 - previewScroll.scrollTop, 30)
    );
    const originalGetComputedStyle = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      if (el === previewScroll) {
        return { paddingTop: '0px' } as CSSStyleDeclaration;
      }
      if (el === textarea) {
        return {
          paddingTop: '16px',
          paddingBottom: '16px',
          paddingLeft: '16px',
          paddingRight: '16px',
          fontSize: '14px',
        } as CSSStyleDeclaration;
      }
      return originalGetComputedStyle(el);
    });

    // Line 13 leftY = 12 * 20 = 240, rightY = 800
    // Scrolling left pane to 240 should sync right pane to ~800 (not naive ratio 240/252 * 1000 = 952)
    fireEvent.wheel(textarea);
    textarea.scrollTop = 240;
    fireEvent.scroll(textarea);
    expect(Math.round(previewScroll.scrollTop)).toBe(800);

    // Hand off interaction to preview pane and scroll right back to 400 -> left maps halfway between (0,0) and (240,800) => 120
    fireEvent.wheel(previewScroll);
    previewScroll.scrollTop = 400;
    fireEvent.scroll(previewScroll);
    expect(Math.round(textarea.scrollTop)).toBe(120);

    // Disable sync via header toggle -> further scrolls do not move the other pane
    fireEvent.click(syncToggle);
    expect(syncToggle).toHaveAttribute('aria-pressed', 'false');
    expect(localStorage.getItem('mermaid_editor_split_scroll_sync')).toBe('false');

    fireEvent.wheel(textarea);
    textarea.scrollTop = 50;
    fireEvent.scroll(textarea);
    expect(Math.round(previewScroll.scrollTop)).toBe(400);

    vi.restoreAllMocks();
  });

  it('supports rectangular selection mode copy, delete, and \\t -> \\n escape replace in split mode', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    function RectAndEscapeHarness() {
      const [value, setValue] = useState('A1\tB1\nA2\tB2\nA3\tB3');
      const [query, setQuery] = useState('\\t');
      const [replaceText, setReplaceText] = useState('\\n');
      const [options, setOptions] = useState<SearchOptions>({
        ...DEFAULT_SEARCH_OPTIONS,
        useEscape: true,
      });

      return (
        <I18nProvider>
          <MarkdownEditor
            value={value}
            onChange={setValue}
            onEditMermaid={vi.fn()}
            editorMode="split"
            onChangeEditorMode={vi.fn()}
            tabSize={2}
            findReplaceOpen
            replaceExpanded
            searchQuery={query}
            replaceText={replaceText}
            searchOptions={options}
            onChangeSearchQuery={setQuery}
            onChangeReplaceText={setReplaceText}
            onChangeSearchOptions={setOptions}
          />
        </I18nProvider>
      );
    }

    render(<RectAndEscapeHarness />);

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;

    const rectBtn = screen.getByRole('button', { name: '矩形選択' });
    fireEvent.click(rectBtn);
    expect(rectBtn).toHaveAttribute('aria-pressed', 'true');

    // 先頭から Shift+ArrowDown×2, Shift+ArrowRight×2 で各行先頭2文字 ("A1", "A2", "A3") を矩形選択
    textarea.setSelectionRange(0, 0);
    fireEvent.keyDown(textarea, { key: 'ArrowDown', shiftKey: true });
    fireEvent.keyDown(textarea, { key: 'ArrowDown', shiftKey: true });
    fireEvent.keyDown(textarea, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(textarea, { key: 'ArrowRight', shiftKey: true });

    expect(screen.getByText('3行 × 2桁')).toBeInTheDocument();
    expect(document.querySelectorAll('mark.rect-line-selected').length).toBe(3);

    fireEvent.keyDown(textarea, { key: 'c', ctrlKey: true });
    expect(writeText).toHaveBeenCalledWith('A1\nA2\nA3');

    writeText.mockClear();
    fireEvent.click(
      screen.getByRole('button', {
        name: '矩形選択した範囲をクリップボードへコピー (Ctrl+C)',
      })
    );
    expect(writeText).toHaveBeenCalledWith('A1\nA2\nA3');

    // Delete キーで矩形選択範囲を削除すると各行から先頭2文字が消える
    fireEvent.keyDown(textarea, { key: 'Delete' });
    expect(textarea.value).toBe('\tB1\n\tB2\n\tB3');

    // エスケープ検索置換で \t を \n に置換
    expect(screen.getByText('1 / 3 件')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'すべて置換' }));
    expect(textarea.value).toBe('\nB1\n\nB2\n\nB3');
  });

  it('moves across consecutive cells with Tab even when cell text is selected in split mode', () => {
    const md = [
      '| H1 | H2 | H3 |',
      '| --- | --- | --- |',
      '| A1 | A2 | A3 |',
    ].join('\n');

    render(<ControlledSplitEditor initialValue={md} />);

    const textarea = screen.getByPlaceholderText(
      'ここにMarkdownを入力するか、上部のボタンから要素を挿入してください。'
    ) as HTMLTextAreaElement;

    const h1Pos = md.indexOf('H1') + 2;
    textarea.setSelectionRange(h1Pos, h1Pos);

    fireEvent.keyDown(textarea, { key: 'Tab' });
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe('H2');

    fireEvent.keyDown(textarea, { key: 'Tab' });
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe('H3');

    fireEvent.keyDown(textarea, { key: 'Tab' });
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe('A1');
    expect(textarea.value).toBe(md);
  });
});
