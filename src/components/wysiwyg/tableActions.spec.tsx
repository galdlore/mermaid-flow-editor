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
import { gfm } from '@milkdown/kit/preset/gfm';
import { history } from '@milkdown/kit/plugin/history';
import { listener } from '@milkdown/kit/plugin/listener';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $remark } from '@milkdown/kit/utils';
import { I18nProvider } from '../../i18n';
import { jaCatalog } from '../../locales/ja';
import {
  remarkTableCellBr,
  tableCellBreakRemarkHandler,
} from '../../utils/remarkTableCellBr';
import WysiwygEditor, { type WysiwygEditorHandle } from '../WysiwygEditor';
import { createTableInteractionPlugin } from './plugins';
import {
  deleteTableAt,
  deleteTableColumnAt,
  deleteTableRowAt,
  duplicateTableRowAt,
  insertParagraphAfterTableAt,
  insertTableColumnAt,
  insertTableRowAt,
  resolveTableContextAtSelection,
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

  it('navigates vertically with Enter / Shift+Enter and adds a new row in the same column at the bottom row', async () => {
    const editor = await createTableTestEditor('| H1 | H2 |\n| - | - |\n| A1 | A2 |');

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'H2');

      // Top row Shift+Enter stays in (0,1) and does not insert hardbreak
      expect(dispatchKey(view, 'Enter', { shiftKey: true })).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 0,
        colIndex: 1,
      });
      expect(view.state.doc.toString()).not.toContain('hardbreak');

      // Enter: (0,1) -> (1,1) -> new row (2,1)
      expect(dispatchKey(view, 'Enter')).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 1,
        colIndex: 1,
      });

      expect(dispatchKey(view, 'Enter')).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 2,
        colIndex: 1,
        rowCount: 3,
      });

      // Shift+Enter: (2,1) -> (1,1)
      expect(dispatchKey(view, 'Enter', { shiftKey: true })).toBe(true);
      expect(resolveTableContextAtSelection(view.state)).toMatchObject({
        rowIndex: 1,
        colIndex: 1,
      });
    });
  });

  it('inserts cell line breaks on Ctrl+Enter and Alt+Enter, serializes as <br>, and round-trips cleanly', async () => {
    const editor = await createTableTestEditor('| H1 | H2 |\n| - | - |\n| line1 | R1C2 |');
    let savedMarkdown = '';

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'line1', 'end');

      expect(dispatchKey(view, 'Enter', { ctrlKey: true })).toBe(true);
      view.dispatch(view.state.tr.insertText('line2'));

      // Consecutive Alt+Enter must not split paragraph or break schema
      expect(dispatchKey(view, 'Enter', { altKey: true })).toBe(true);
      expect(dispatchKey(view, 'Enter', { altKey: true })).toBe(true);
      view.dispatch(view.state.tr.insertText('line3'));

      savedMarkdown = ctx.get(serializerCtx)(view.state.doc);
    });

    expect(savedMarkdown).toContain('line1<br>line2<br><br>line3');

    const reloaded = await createTableTestEditor(savedMarkdown);
    reloaded.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      expect(view.state.doc.toString()).toContain('hardbreak');
      const roundTripped = ctx.get(serializerCtx)(view.state.doc);
      expect(roundTripped).toContain('line1<br>line2<br><br>line3');
    });
  });

  it('exits table on Ctrl+Shift+Enter and ignores IME composing Enter', async () => {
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
});
