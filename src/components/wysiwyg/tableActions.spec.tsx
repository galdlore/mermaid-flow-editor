import { createRef } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  remarkStringifyOptionsCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm, tableCellSchema, tableHeaderSchema } from '@milkdown/kit/preset/gfm';
import { history } from '@milkdown/kit/plugin/history';
import { listener } from '@milkdown/kit/plugin/listener';
import { TextSelection } from '@milkdown/kit/prose/state';
import { CellSelection } from '@milkdown/kit/prose/tables';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $remark } from '@milkdown/kit/utils';
import { I18nProvider } from '../../i18n';
import { jaCatalog } from '../../locales/ja';
import {
  remarkTableCellBr,
  tableCellBreakRemarkHandler,
} from '../../utils/remarkTableCellBr';
import WysiwygEditor, { type WysiwygEditorHandle } from '../WysiwygEditor';
import {
  TABLE_OVERLAY_HOVER_MARGIN,
  isPointInsideTableOverlayZone,
} from './WysiwygTableControls';
import { createTableInteractionPlugin } from './plugins';
import {
  deleteTableAt,
  deleteTableColumnAt,
  deleteTableRowAt,
  duplicateTableRowAt,
  insertCellHardBreak,
  insertParagraphAfterTableAt,
  insertTableColumnAt,
  insertTableRowAt,
  resolveTableContextAtSelection,
  serializeTableCellContentPreservingBreaks,
  setTableColumnAlignmentAt,
} from './tableActions';

if (typeof Range !== 'undefined') {
  if (typeof Range.prototype.getBoundingClientRect !== 'function') {
    Range.prototype.getBoundingClientRect = () =>
      ({
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }
  if (typeof Range.prototype.getClientRects !== 'function') {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as unknown as DOMRectList;
  }
}

vi.mock('../../utils/mermaidRender', () => ({
  renderMermaidSvg: vi.fn().mockResolvedValue({ svg: '<svg></svg>', error: null }),
}));

const activeEditors: Editor[] = [];

async function createTableTestEditor(markdown: string): Promise<Editor> {
  const mountEl = document.createElement('div');
  document.body.appendChild(mountEl);

  const tablePlugin = createTableInteractionPlugin({
    isSlashMenuOpen: () => false,
    onAfterTableMutated: () => {},
  });

  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, mountEl);
      ctx.set(defaultValueCtx, markdown);
      ctx.update(tableCellSchema.key, (prev) => (innerCtx) => {
        const base = prev(innerCtx);
        return {
          ...base,
          toMarkdown: {
            match: (node) => node.type.name === 'table_cell',
            runner: (state, node) => {
              serializeTableCellContentPreservingBreaks(state, node);
            },
          },
        };
      });
      ctx.update(tableHeaderSchema.key, (prev) => (innerCtx) => {
        const base = prev(innerCtx);
        return {
          ...base,
          toMarkdown: {
            match: (node) => node.type.name === 'table_header',
            runner: (state, node) => {
              serializeTableCellContentPreservingBreaks(state, node);
            },
          },
        };
      });
      ctx.update(remarkStringifyOptionsCtx, (prev) => ({
        ...prev,
        handlers: {
          ...(prev?.handlers ?? {}),
          break: tableCellBreakRemarkHandler,
        },
      }));
    })
    .use(commonmark)
    .use(gfm)
    .use($remark('tableCellBr', () => remarkTableCellBr))
    .use(history)
    .use(listener)
    .use(tablePlugin)
    .create();

  activeEditors.push(editor);
  return editor;
}

function setCursorAtText(view: EditorView, text: string, edge: 'start' | 'end' = 'end'): void {
  let found: { from: number; to: number } | null = null;
  view.state.doc.descendants((node, pos) => {
    if (found) return false;
    if (node.isText && node.text === text) {
      found = { from: pos, to: pos + node.text.length };
      return false;
    }
    return true;
  });
  if (!found) {
    throw new Error(`Text "${text}" not found`);
  }
  const range: { from: number; to: number } = found;
  const pos = edge === 'start' ? range.from : range.to;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
}

function dispatchKey(
  view: EditorView,
  key: string,
  init: Partial<KeyboardEventInit> = {}
): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  return Boolean(view.someProp('handleKeyDown', (handler) => handler(view, event)));
}

afterEach(async () => {
  while (activeEditors.length > 0) {
    const ed = activeEditors.pop();
    if (ed) {
      await ed.destroy();
    }
  }
  document.body.innerHTML = '';
});

describe('tableActions Excel-style keyboard navigation and line breaks', () => {
  it('navigates horizontally with Tab / Shift+Tab and adds a new row from the bottom-right cell', async () => {
    const editor = await createTableTestEditor('| H1 | H2 |\n| - | - |\n| A1 | A2 |');

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'H1');
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 0,
        colIndex: 0,
      });

      // Top-left Shift+Tab stays inside table without escaping
      expect(dispatchKey(view, 'Tab', { shiftKey: true })).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 0,
        colIndex: 0,
      });

      // Tab: (0,0) -> (0,1) -> (1,0) -> (1,1) -> new row (2,0)
      expect(dispatchKey(view, 'Tab')).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 0,
        colIndex: 1,
      });

      expect(dispatchKey(view, 'Tab')).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 1,
        colIndex: 0,
      });

      expect(dispatchKey(view, 'Tab')).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 1,
        colIndex: 1,
      });

      expect(dispatchKey(view, 'Tab')).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 2,
        colIndex: 0,
        rowCount: 3,
      });

      // Shift+Tab: (2,0) -> (1,1)
      expect(dispatchKey(view, 'Tab', { shiftKey: true })).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 1,
        colIndex: 1,
      });
    });
  });

  it('moves to first column of next row on Enter and adds a new row at column 0 from the bottom row', async () => {
    const editor = await createTableTestEditor('| H1 | H2 | H3 |\n| - | - | - |\n| A1 | A2 | A3 |');

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'H2');

      // Enter from (0,1) -> next row, first column (1,0)
      expect(dispatchKey(view, 'Enter')).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 1,
        colIndex: 0,
      });

      // Move to (1,1) and press Enter on the bottom row -> new row, first column (2,0)
      setCursorAtText(view, 'A2');
      expect(dispatchKey(view, 'Enter')).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 2,
        colIndex: 0,
        rowCount: 3,
      });
    });
  });

  it('inserts cell line breaks on Shift+Enter, Ctrl+Enter, and Alt+Enter, preserves trailing <br>, and supports CellSelection', async () => {
    const editor = await createTableTestEditor('| H1 | H2 |\n| - | - |\n| line1 | R1C2 |');
    let savedMarkdown = '';

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      // Header row trailing Shift+Enter
      setCursorAtText(view, 'H1', 'end');
      expect(dispatchKey(view, 'Enter', { shiftKey: true })).toBe(true);

      setCursorAtText(view, 'line1', 'end');
      expect(dispatchKey(view, 'Enter', { ctrlKey: true })).toBe(true);
      view.dispatch(view.state.tr.insertText('line2'));

      // Shift+Enter inserts <br> instead of navigating away
      expect(dispatchKey(view, 'Enter', { shiftKey: true })).toBe(true);
      view.dispatch(view.state.tr.insertText('line3'));

      // Consecutive Alt+Enter at cell end must remain in Markdown after serialization
      expect(dispatchKey(view, 'Enter', { altKey: true })).toBe(true);
      expect(dispatchKey(view, 'Enter', { altKey: true })).toBe(true);

      savedMarkdown = ctx.get(serializerCtx)(view.state.doc);
    });

    expect(savedMarkdown).toContain('H1<br>');
    expect(savedMarkdown).toContain('line1<br>line2<br>line3<br><br>');

    const reloaded = await createTableTestEditor(savedMarkdown);
    reloaded.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      expect(view.state.doc.toString()).toContain('hardbreak');
      const roundTripped = ctx.get(serializerCtx)(view.state.doc);
      expect(roundTripped).toContain('H1<br>');
      expect(roundTripped).toContain('line1<br>line2<br>line3<br><br>');

      // CellSelection should still allow insertCellHardBreak
      setCursorAtText(view, 'R1C2', 'end');
      const selCtx = resolveTableContextAtSelection(view.state)!;
      const cellRelPos = selCtx.map.positionAt(selCtx.rowIndex, selCtx.colIndex, selCtx.tableNode);
      const cellPos = selCtx.tableStart + cellRelPos;
      view.dispatch(
        view.state.tr.setSelection(CellSelection.create(view.state.doc, cellPos))
      );
      expect(view.state.selection instanceof CellSelection).toBe(true);
      expect(insertCellHardBreak(ctx, view)).toBe(true);
      expect(ctx.get(serializerCtx)(view.state.doc)).toContain('R1C2<br>');
    });
  });

  it('exits table on Ctrl+Shift+Enter and ignores IME composing Enter and Tab', async () => {
    const editor = await createTableTestEditor('| H1 | H2 |\n| - | - |\n| A1 | A2 |');

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'A1');

      const imeEvent = new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
        cancelable: true,
      });
      const handledIme = Boolean(
        view.someProp('handleKeyDown', (handler) => handler(view, imeEvent))
      );
      expect(handledIme).toBe(true);
      expect(imeEvent.defaultPrevented).toBe(false);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 1,
        colIndex: 0,
      });

      const imeTabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        isComposing: true,
        bubbles: true,
        cancelable: true,
      });
      const handledImeTab = Boolean(
        view.someProp('handleKeyDown', (handler) => handler(view, imeTabEvent))
      );
      expect(handledImeTab).toBe(true);
      expect(imeTabEvent.defaultPrevented).toBe(false);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 1,
        colIndex: 0,
      });

      expect(dispatchKey(view, 'Enter', { ctrlKey: true, shiftKey: true })).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toBeNull();
      expect(view.state.selection.$from.parent.type.name).toBe('paragraph');
      expect(view.state.doc.childCount).toBe(2);
    });
  });

  it('supports row/column insert, duplicate, delete, alignment, paragraph exit, and table deletion safely', async () => {
    const editor = await createTableTestEditor('| H1 | H2 |\n| - | - |\n| A1 | A2 |');
    let markdown = '';

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'A1');
      const sel = resolveTableContextAtSelection(view.state)!;

      // Header guardrails
      expect(insertTableRowAt(ctx, view, sel.tablePos, 0, 'before', 0)).toBe(false);
      expect(deleteTableRowAt(view, sel.tablePos, 0)).toBe(false);
      expect(deleteTableRowAt(view, sel.tablePos, 1)).toBe(false);
      expect(duplicateTableRowAt(view, sel.tablePos, 0)).toBe(false);

      // Insert row before row 1 and duplicate
      expect(insertTableRowAt(ctx, view, sel.tablePos, 1, 'before', 0)).toBe(true);
      view.dispatch(view.state.tr.insertText('NewRow'));
      expect(duplicateTableRowAt(view, sel.tablePos, 1)).toBe(true);
      expect(resolveTableContextAtSelection(view.state)?.rowCount).toBe(4);

      // Delete duplicated row
      expect(deleteTableRowAt(view, sel.tablePos, 2)).toBe(true);
      expect(resolveTableContextAtSelection(view.state)?.rowCount).toBe(3);

      // Column alignment and column insert/delete
      expect(setTableColumnAlignmentAt(view, sel.tablePos, 1, 'center')).toBe(true);
      expect(insertTableColumnAt(view, sel.tablePos, 0, 'before', 1)).toBe(true);
      expect(resolveTableContextAtSelection(view.state)?.colCount).toBe(3);
      expect(deleteTableColumnAt(view, sel.tablePos, 0, 1)).toBe(true);
      expect(resolveTableContextAtSelection(view.state)?.colCount).toBe(2);

      markdown = ctx.get(serializerCtx)(view.state.doc);
      expect(insertParagraphAfterTableAt(ctx, view, sel.tablePos)).toBe(true);
      expect(view.state.doc.childCount).toBe(2);

      expect(deleteTableAt(ctx, view, sel.tablePos)).toBe(true);
      expect(view.state.doc.childCount).toBe(1);
      expect(view.state.doc.child(0).type.name).toBe('paragraph');
    });

    expect(markdown).toMatch(/\| :?-+:? \| :?-+: \|/);
    expect(markdown).toContain('NewRow');
  });
});

describe('WysiwygEditor Notion-style table controls UI', () => {
  it('shows row/col handles and quick-add bars for tables and mutates markdown via controls and menus', async () => {
    const onChange = vi.fn();
    const editorRef = createRef<WysiwygEditorHandle>();
    const initial = '| H1 | H2 |\n| - | - |\n| A1 | A2 |';

    const { container } = render(
      <I18nProvider initialLang="ja" initialCatalog={jaCatalog}>
        <WysiwygEditor
          ref={editorRef}
          value={initial}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('table')).not.toBeNull();
    });

    const firstBodyCell = container.querySelector('tbody td, tr:nth-child(2) td') as HTMLElement;
    expect(firstBodyCell).not.toBeNull();
    fireEvent.mouseMove(firstBodyCell);

    await waitFor(() => {
      expect(screen.getByTestId('wysiwyg-table-row-handle')).toBeInTheDocument();
      expect(screen.getByTestId('wysiwyg-table-col-handle')).toBeInTheDocument();
      expect(screen.getByTestId('wysiwyg-table-quick-add-row')).toBeInTheDocument();
      expect(screen.getByTestId('wysiwyg-table-quick-add-col')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('wysiwyg-table-quick-add-row'));
    await waitFor(() => {
      expect(container.querySelectorAll('tr').length).toBe(3);
    });

    fireEvent.click(screen.getByTestId('wysiwyg-table-quick-add-col'));
    await waitFor(() => {
      expect(container.querySelector('tr')?.children.length).toBe(3);
    });

    fireEvent.click(screen.getByTestId('wysiwyg-table-row-handle'));
    const duplicateRowItem = await screen.findByRole('menuitem', {
      name: jaCatalog.editor.tableActionDuplicateRow,
    });
    fireEvent.click(duplicateRowItem);

    await waitFor(() => {
      expect(container.querySelectorAll('tr').length).toBe(4);
    });

    fireEvent.click(screen.getByTestId('wysiwyg-table-col-handle'));
    const alignCenterItem = await screen.findByRole('menuitem', {
      name: jaCatalog.editor.tableActionAlignCenter,
    });
    fireEvent.click(alignCenterItem);

    await waitFor(() => {
      const lastCall = onChange.mock.calls.at(-1)?.[0] as string | undefined;
      expect(lastCall).toBeDefined();
      expect(lastCall).toMatch(/\| :?-+: \|/);
    });
  });

  it('detects pointer inside and outside the table overlay hover safe-zone', () => {
    const overlay = {
      tablePos: 10,
      rowIndex: 1,
      colIndex: 0,
      rowCount: 2,
      colCount: 2,
      alignment: 'left' as const,
      tableTop: 80,
      tableLeft: 52,
      tableWidth: 400,
      tableHeight: 90,
      rowTop: 120,
      rowHeight: 50,
      colLeft: 52,
      colWidth: 200,
    };

    // Inside table
    expect(isPointInsideTableOverlayZone(200, 120, overlay)).toBe(true);
    // In gaps & handle zones on all four sides
    expect(isPointInsideTableOverlayZone(150, 78, overlay)).toBe(true); // top gap toward col ::
    expect(isPointInsideTableOverlayZone(150, 62, overlay)).toBe(true); // on col :: button
    expect(isPointInsideTableOverlayZone(40, 140, overlay)).toBe(true); // on row :: button
    expect(isPointInsideTableOverlayZone(150, 173, overlay)).toBe(true); // bottom gap toward +
    expect(isPointInsideTableOverlayZone(150, 185, overlay)).toBe(true); // on bottom + button
    expect(isPointInsideTableOverlayZone(454, 130, overlay)).toBe(true); // right gap toward +
    expect(isPointInsideTableOverlayZone(466, 130, overlay)).toBe(true); // on right + button
    // Exact boundary
    expect(
      isPointInsideTableOverlayZone(
        overlay.tableLeft - TABLE_OVERLAY_HOVER_MARGIN,
        overlay.tableTop - TABLE_OVERLAY_HOVER_MARGIN,
        overlay
      )
    ).toBe(true);
    // Clearly outside (>28px away on any side)
    expect(isPointInsideTableOverlayZone(150, 80 - TABLE_OVERLAY_HOVER_MARGIN - 1, overlay)).toBe(false);
    expect(isPointInsideTableOverlayZone(52 - TABLE_OVERLAY_HOVER_MARGIN - 1, 120, overlay)).toBe(false);
    expect(isPointInsideTableOverlayZone(150, 170 + TABLE_OVERLAY_HOVER_MARGIN + 1, overlay)).toBe(false);
    expect(isPointInsideTableOverlayZone(452 + TABLE_OVERLAY_HOVER_MARGIN + 1, 120, overlay)).toBe(false);
  });

  it('keeps table controls mounted across margins around the table even when caret is outside', async () => {
    const onChange = vi.fn();
    const editorRef = createRef<WysiwygEditorHandle>();
    const initial = 'Intro paragraph\n\n| H1 | H2 |\n| - | - |\n| A1 | A2 |';

    const { container } = render(
      <I18nProvider initialLang="ja" initialCatalog={jaCatalog}>
        <WysiwygEditor
          ref={editorRef}
          value={initial}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('table')).not.toBeNull();
    });

    const stageEl = container.querySelector('.wysiwyg-prosemirror-stage') as HTMLElement;
    const proseMirrorEl = container.querySelector('.ProseMirror') as HTMLElement;
    const tableEl = container.querySelector('table') as HTMLTableElement;
    const rows = Array.from(tableEl.rows);
    const bodyRow = rows[1];
    const bodyCell = bodyRow.cells[0];

    const makeRect = (left: number, top: number, width: number, height: number): DOMRect =>
      ({
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    vi.spyOn(stageEl, 'getBoundingClientRect').mockReturnValue(makeRect(0, 0, 600, 400));
    vi.spyOn(tableEl, 'getBoundingClientRect').mockReturnValue(makeRect(52, 80, 400, 90));
    vi.spyOn(bodyRow, 'getBoundingClientRect').mockReturnValue(makeRect(52, 120, 400, 50));
    vi.spyOn(bodyCell, 'getBoundingClientRect').mockReturnValue(makeRect(52, 120, 200, 50));

    // Initial selection sits in Intro paragraph (outside table). Hover cell A1.
    fireEvent.mouseMove(bodyCell, { clientX: 100, clientY: 140 });

    await waitFor(() => {
      expect(screen.getByTestId('wysiwyg-table-row-handle')).toBeInTheDocument();
      expect(screen.getByTestId('wysiwyg-table-col-handle')).toBeInTheDocument();
      expect(screen.getByTestId('wysiwyg-table-quick-add-row')).toBeInTheDocument();
      expect(screen.getByTestId('wysiwyg-table-quick-add-col')).toBeInTheDocument();
    });

    // Move across the dead gaps on .ProseMirror (caret is still outside table)
    fireEvent.mouseMove(proseMirrorEl, { clientX: 150, clientY: 78 }); // top gap (col ::)
    fireEvent.mouseMove(proseMirrorEl, { clientX: 150, clientY: 172 }); // bottom gap (+)
    fireEvent.mouseMove(proseMirrorEl, { clientX: 454, clientY: 130 }); // right gap (+)
    fireEvent.mouseMove(proseMirrorEl, { clientX: 50, clientY: 140 }); // left gap (row ::)

    expect(screen.getByTestId('wysiwyg-table-row-handle')).toBeInTheDocument();
    expect(screen.getByTestId('wysiwyg-table-col-handle')).toBeInTheDocument();
    expect(screen.getByTestId('wysiwyg-table-quick-add-row')).toBeInTheDocument();
    expect(screen.getByTestId('wysiwyg-table-quick-add-col')).toBeInTheDocument();

    // Moving far away while caret is outside the table hides the controls cleanly
    fireEvent.mouseMove(proseMirrorEl, { clientX: 100, clientY: 10 });
    await waitFor(() => {
      expect(screen.queryByTestId('wysiwyg-table-col-handle')).toBeNull();
    });

    // Hover cell again, cross top gap to col :: handle and bottom gap to quick-add +, then click
    fireEvent.mouseMove(bodyCell, { clientX: 100, clientY: 140 });
    await waitFor(() => {
      expect(screen.getByTestId('wysiwyg-table-quick-add-row')).toBeInTheDocument();
    });

    fireEvent.mouseMove(proseMirrorEl, { clientX: 150, clientY: 172 });
    expect(screen.getByTestId('wysiwyg-table-quick-add-row')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wysiwyg-table-quick-add-row'));

    await waitFor(() => {
      expect(container.querySelectorAll('tr').length).toBe(3);
    });

    fireEvent.mouseMove(proseMirrorEl, { clientX: 150, clientY: 78 });
    const colHandle = screen.getByTestId('wysiwyg-table-col-handle');
    expect(colHandle).toBeInTheDocument();
    fireEvent.click(colHandle);

    await screen.findByRole('menuitem', {
      name: jaCatalog.editor.tableActionAlignCenter,
    });
  });

  it('emits trailing <br> immediately when insertLineBreak is called inside a table cell', async () => {
    const onChange = vi.fn();
    const editorRef = createRef<WysiwygEditorHandle>();

    const { container } = render(
      <I18nProvider initialLang="ja" initialCatalog={jaCatalog}>
        <WysiwygEditor
          ref={editorRef}
          value={'| H1 | H2 |\n| --- | --- |\n| A | B |'}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror th')).not.toBeNull();
    });

    editorRef.current?.insertLineBreak();
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror th br')).not.toBeNull();
      const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
      expect(lastMd).toContain('<br>');
    });
  });

  it('appends a paragraph when clicking below a trailing table, using header button, or inserting a new table', async () => {
    const onChange = vi.fn();
    const editorRef = createRef<WysiwygEditorHandle>();

    const { container, unmount } = render(
      <I18nProvider initialLang="ja" initialCatalog={jaCatalog}>
        <WysiwygEditor
          ref={editorRef}
          value={'| H1 | H2 |\n| --- | --- |\n| A1 | A2 |'}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror table')).not.toBeNull();
    });

    const scrollEl = container.querySelector('.wysiwyg-editor-scroll') as HTMLElement;
    const tableEl = container.querySelector('.ProseMirror table') as HTMLTableElement;
    const proseMirrorEl = container.querySelector('.ProseMirror') as HTMLElement;
    const makeRect = (top: number, height: number): DOMRect =>
      ({
        left: 0,
        top,
        width: 500,
        height,
        right: 500,
        bottom: top + height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    vi.spyOn(tableEl, 'getBoundingClientRect').mockReturnValue(makeRect(20, 100));

    // Clicking blank area below the trailing table appends one paragraph
    fireEvent.click(scrollEl, { button: 0, clientX: 120, clientY: 200 });
    await waitFor(() => {
      expect(proseMirrorEl.lastElementChild?.tagName).toBe('P');
      expect(proseMirrorEl.querySelectorAll(':scope > p').length).toBe(1);
    });

    // Clicking below again when the trailing block is already a paragraph does not duplicate it
    const appendedP = proseMirrorEl.lastElementChild as HTMLElement;
    vi.spyOn(appendedP, 'getBoundingClientRect').mockReturnValue(makeRect(130, 24));
    fireEvent.click(scrollEl, { button: 0, clientX: 120, clientY: 220 });
    expect(proseMirrorEl.querySelectorAll(':scope > p').length).toBe(1);
    unmount();

    // Header "下に段落" button exits the table
    const headerRef = createRef<WysiwygEditorHandle>();
    const headerRender = render(
      <I18nProvider initialLang="ja" initialCatalog={jaCatalog}>
        <WysiwygEditor
          ref={headerRef}
          value={'| H1 | H2 |\n| --- | --- |\n| A1 | A2 |'}
          onChange={vi.fn()}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    const exitBtn = await waitFor(() =>
      screen.getByRole('button', { name: jaCatalog.editor.tableInsertParagraphAfterBtn })
    );
    fireEvent.click(exitBtn);
    await waitFor(() => {
      const pm = headerRender.container.querySelector('.ProseMirror');
      expect(pm?.lastElementChild?.tagName).toBe('P');
    });
    headerRender.unmount();

    // Inserting a table into an empty document keeps a trailing paragraph after it
    const insertRef = createRef<WysiwygEditorHandle>();
    const insertRender = render(
      <I18nProvider initialLang="ja" initialCatalog={jaCatalog}>
        <WysiwygEditor
          ref={insertRef}
          value=""
          onChange={vi.fn()}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(insertRender.container.querySelector('.ProseMirror')).not.toBeNull();
    });
    insertRef.current?.insertTable(2, 2);
    await waitFor(() => {
      const pm = insertRender.container.querySelector('.ProseMirror');
      expect(pm?.querySelector('table')).not.toBeNull();
      expect(pm?.lastElementChild?.tagName).toBe('P');
    });
    insertRender.unmount();
  });
});
