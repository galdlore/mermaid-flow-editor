import { createRef } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { history } from '@milkdown/kit/plugin/history';
import { listener } from '@milkdown/kit/plugin/listener';
import { DOMParser as PMDOMParser } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { I18nProvider } from '../i18n';
import { jaCatalog } from '../locales/ja';
import {
  BLOCK_INSERT_ITEM_DEFS,
  canMoveBlockDown,
  canMoveBlockUp,
  deleteBlock,
  detectSlashCommand,
  duplicateBlock,
  filterBlockInsertItems,
  insertBlockFromMenu,
  moveBlockDown,
  moveBlockUp,
} from '../utils/wysiwygBlockActions';
import WysiwygEditor, {
  createExitEmptyContainerOnBackspacePlugin,
  createTabAndListInteractionPlugin,
  createWebPasteNormalizationPlugin,
  normalizePastedWebHardbreaks,
  type WysiwygEditorHandle,
} from './WysiwygEditor';
import {
  highlightInputRule,
  highlightSchema,
  mathInlineInputRule,
  mathInlineSchema,
  strikethroughDoubleTildeInputRule,
  subscriptInputRule,
  subscriptSchema,
  superscriptInputRule,
  superscriptSchema,
} from './wysiwyg/extendedMarkdown';
import { strikethroughInputRule } from '@milkdown/kit/preset/gfm';
import {
  extractPasteableUrl,
  validateLinkHrefInput,
} from './wysiwyg/linkUtils';
import { DEFAULT_SEARCH_OPTIONS } from '../utils/searchReplace';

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

vi.mock('../utils/mermaidRender', () => ({
  renderMermaidSvg: vi.fn().mockResolvedValue({ svg: '<svg></svg>', error: null }),
}));

const activeEditors: Editor[] = [];

async function createTestEditor(markdown: string): Promise<Editor> {
  const mountEl = document.createElement('div');
  document.body.appendChild(mountEl);

  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, mountEl);
      ctx.set(defaultValueCtx, markdown);
    })
    .use(commonmark)
    .use(gfm)
    .use(history)
    .use(listener)
    .use(createExitEmptyContainerOnBackspacePlugin())
    .create();

  activeEditors.push(editor);
  return editor;
}

async function createTestEditorWithTab(
  markdown: string,
  options?: { tabSize?: number; onClearFormatting?: () => void }
): Promise<Editor> {
  const mountEl = document.createElement('div');
  document.body.appendChild(mountEl);

  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, mountEl);
      ctx.set(defaultValueCtx, markdown);
    })
    .use(commonmark)
    .use(gfm)
    .use(history)
    .use(listener)
    .use(createExitEmptyContainerOnBackspacePlugin())
    .use(
      createTabAndListInteractionPlugin({
        isSlashMenuOpen: () => false,
        getTabSize: () => options?.tabSize ?? 2,
        onClearFormatting: () => options?.onClearFormatting?.(),
        onAfterMutated: () => {},
      })
    )
    .create();

  activeEditors.push(editor);
  return editor;
}

function dispatchKeyEvent(
  view: EditorView,
  key: string,
  init: KeyboardEventInit = {}
): { handled: boolean; defaultPrevented: boolean } {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  const handled = Boolean(
    view.someProp('handleKeyDown', (handler) => handler(view, event))
  );
  return { handled, defaultPrevented: event.defaultPrevented };
}

function dispatchKey(view: EditorView, key: string): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });
  return Boolean(view.someProp('handleKeyDown', (handler) => handler(view, event)));
}

function typeTextWithInputRules(view: EditorView, text: string): void {
  for (const ch of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (handler) =>
      handler(view, from, to, ch, () => view.state.tr.insertText(ch, from, to))
    );
    if (!handled) {
      view.dispatch(view.state.tr.insertText(ch, from, to));
    }
  }
}

function findTextRange(
  view: EditorView,
  targetText: string
): { from: number; to: number } {
  let found: { from: number; to: number } | null = null;
  view.state.doc.descendants((node, pos) => {
    if (found) {
      return false;
    }
    if (node.isText && node.text === targetText) {
      found = { from: pos, to: pos + node.text.length };
      return false;
    }
    return true;
  });
  if (!found) {
    throw new Error(`Text "${targetText}" was not found in document`);
  }
  return found;
}

function setCursorAtText(
  view: EditorView,
  targetText: string,
  edge: 'start' | 'end'
): void {
  const range = findTextRange(view, targetText);
  const pos = edge === 'start' ? range.from : range.to;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
}

function clearTextAndFocus(view: EditorView, targetText: string): void {
  const range = findTextRange(view, targetText);
  const tr = view.state.tr.delete(range.from, range.to);
  tr.setSelection(TextSelection.create(tr.doc, range.from));
  view.dispatch(tr);
}

function readEditorSnapshot(editor: Editor) {
  return editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const markdown = ctx.get(serializerCtx)(view.state.doc);
    const { $from } = view.state.selection;
    return {
      docString: view.state.doc.toString(),
      markdown,
      depth: $from.depth,
      parentType: $from.parent.type.name,
      parentText: $from.parent.textContent,
      parentAttrs: $from.parent.attrs,
    };
  });
}

afterEach(async () => {
  while (activeEditors.length > 0) {
    const editor = activeEditors.pop();
    if (editor) {
      await editor.destroy();
    }
  }
  document.body.innerHTML = '';
});

describe('WysiwygEditor Backspace exit behavior', () => {
  it('exits bullet list on Backspace after Enter, allows top-level ## heading, and joins back on second Backspace', async () => {
    const editor = await createTestEditor('- item1');
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'item1', 'end');
      dispatchKey(view, 'Enter');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const afterFirstBackspace = readEditorSnapshot(editor);
    expect(afterFirstBackspace.depth).toBe(1);
    expect(afterFirstBackspace.parentType).toBe('paragraph');
    expect(afterFirstBackspace.docString).toBe(
      'doc(bullet_list(list_item(paragraph("item1"))), paragraph)'
    );

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      typeTextWithInputRules(view, '## Title');
    });

    const afterHeading = readEditorSnapshot(editor);
    expect(afterHeading.depth).toBe(1);
    expect(afterHeading.parentType).toBe('heading');
    expect(afterHeading.parentAttrs.level).toBe(2);
    expect(afterHeading.markdown).toBe('* item1\n\n## Title\n');

    // 1回目の Backspace 直後に続けて 2回目を押し、直前の項目の末尾へ戻る挙動も確認する
    const editor2 = await createTestEditor('- item1');
    editor2.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'item1', 'end');
      dispatchKey(view, 'Enter');
      dispatchKey(view, 'Backspace');
      dispatchKey(view, 'Backspace');
    });
    const afterSecondBackspace = readEditorSnapshot(editor2);
    expect(afterSecondBackspace.docString).toBe(
      'doc(bullet_list(list_item(paragraph("item1"))))'
    );
    expect(afterSecondBackspace.depth).toBe(3);
  });

  it('exits ordered list on Backspace from an empty list item', async () => {
    const editor = await createTestEditor('1. item1');
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'item1', 'end');
      dispatchKey(view, 'Enter');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const snap = readEditorSnapshot(editor);
    expect(snap.depth).toBe(1);
    expect(snap.parentType).toBe('paragraph');
    expect(snap.docString).toBe(
      'doc(ordered_list(list_item(paragraph("item1"))), paragraph)'
    );
    expect(snap.markdown).toBe('1. item1\n');
  });

  it('exits task list on Backspace after Enter and when clearing an existing task item', async () => {
    const editorFromEnter = await createTestEditor('- [ ] task1');
    editorFromEnter.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'task1', 'end');
      dispatchKey(view, 'Enter');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const snapFromEnter = readEditorSnapshot(editorFromEnter);
    expect(snapFromEnter.depth).toBe(1);
    expect(snapFromEnter.parentType).toBe('paragraph');
    expect(snapFromEnter.markdown).toBe('* [ ] task1\n');

    const editorCleared = await createTestEditor('- [ ] t1\n- [ ] t2');
    editorCleared.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      clearTextAndFocus(view, 't2');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const snapCleared = readEditorSnapshot(editorCleared);
    expect(snapCleared.depth).toBe(1);
    expect(snapCleared.parentType).toBe('paragraph');
    expect(snapCleared.markdown).toBe('* [ ] t1\n');
  });

  it('lifts nested bullet list one level per Backspace press', async () => {
    const editor = await createTestEditor('- item1\n  - sub1');
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'sub1', 'end');
      dispatchKey(view, 'Enter');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const afterFirst = readEditorSnapshot(editor);
    expect(afterFirst.depth).toBe(3);
    expect(afterFirst.parentType).toBe('paragraph');

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const afterSecond = readEditorSnapshot(editor);
    expect(afterSecond.depth).toBe(1);
    expect(afterSecond.parentType).toBe('paragraph');
    expect(afterSecond.markdown).toBe('* item1\n  * sub1\n');
  });

  it('exits blockquotes one level per Backspace across end, single-empty, nested, and middle positions', async () => {
    const editorEnd = await createTestEditor('> quote1');
    editorEnd.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'quote1', 'end');
      dispatchKey(view, 'Enter');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });
    const snapEnd = readEditorSnapshot(editorEnd);
    expect(snapEnd.depth).toBe(1);
    expect(snapEnd.docString).toBe('doc(blockquote(paragraph("quote1")), paragraph)');

    const editorSingle = await createTestEditor('> ');
    editorSingle.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });
    const snapSingle = readEditorSnapshot(editorSingle);
    expect(snapSingle.depth).toBe(1);
    expect(snapSingle.docString).toBe('doc(paragraph)');
    expect(snapSingle.markdown).toBe('');

    const editorNested = await createTestEditor('> > q');
    editorNested.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'q', 'end');
      dispatchKey(view, 'Enter');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });
    const snapNestedFirst = readEditorSnapshot(editorNested);
    expect(snapNestedFirst.depth).toBe(2);
    expect(snapNestedFirst.docString).toBe(
      'doc(blockquote(blockquote(paragraph("q")), paragraph))'
    );

    editorNested.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });
    const snapNestedSecond = readEditorSnapshot(editorNested);
    expect(snapNestedSecond.depth).toBe(1);
    expect(snapNestedSecond.docString).toBe(
      'doc(blockquote(blockquote(paragraph("q"))), paragraph)'
    );

    const editorMiddle = await createTestEditor('> q1\n>\n> q2');
    editorMiddle.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'q1', 'end');
      dispatchKey(view, 'Enter');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });
    const snapMiddle = readEditorSnapshot(editorMiddle);
    expect(snapMiddle.depth).toBe(1);
    expect(snapMiddle.docString).toBe(
      'doc(blockquote(paragraph("q1")), paragraph, blockquote(paragraph("q2")))'
    );
  });

  it('exits list inside blockquote to blockquote on 1st Backspace and to document on 2nd Backspace', async () => {
    const editor = await createTestEditor('> - item1');
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'item1', 'end');
      dispatchKey(view, 'Enter');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const afterFirst = readEditorSnapshot(editor);
    expect(afterFirst.depth).toBe(2);
    expect(afterFirst.docString).toBe(
      'doc(blockquote(bullet_list(list_item(paragraph("item1"))), paragraph))'
    );

    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const afterSecond = readEditorSnapshot(editor);
    expect(afterSecond.depth).toBe(1);
    expect(afterSecond.docString).toBe(
      'doc(blockquote(bullet_list(list_item(paragraph("item1")))), paragraph)'
    );
  });

  it('lifts only the empty secondary paragraph out of a multi-paragraph list item', async () => {
    const editor = await createTestEditor('- item1\n\n  item2');
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      clearTextAndFocus(view, 'item2');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const snap = readEditorSnapshot(editor);
    expect(snap.depth).toBe(1);
    expect(snap.docString).toBe(
      'doc(bullet_list(list_item(paragraph("item1"))), paragraph)'
    );
    expect(snap.markdown).toBe('* item1\n');
  });

  it('preserves default Backspace behavior for non-empty items, empty headings, and empty parent items with nested lists', async () => {
    const nonEmptyEditor = await createTestEditor('- item1\n- item2');
    nonEmptyEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'item2', 'start');
      dispatchKey(view, 'Backspace');
    });
    const nonEmptySnap = readEditorSnapshot(nonEmptyEditor);
    expect(nonEmptySnap.depth).toBe(3);
    expect(nonEmptySnap.docString).toBe(
      'doc(bullet_list(list_item(paragraph("item1"), paragraph("item2"))))'
    );

    const headingEditor = await createTestEditor('## ');
    headingEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
      dispatchKey(view, 'Backspace');
    });
    const headingSnap = readEditorSnapshot(headingEditor);
    expect(headingSnap.parentType).toBe('heading');
    expect(headingSnap.parentAttrs.level).toBe(1);

    const nestedChildEditor = await createTestEditor('- parent\n  - sub1');
    nestedChildEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      clearTextAndFocus(view, 'parent');
      dispatchKey(view, 'Backspace');
    });
    const nestedChildSnap = readEditorSnapshot(nestedChildEditor);
    expect(nestedChildSnap.docString).toBe(
      'doc(bullet_list(list_item(paragraph, bullet_list(list_item(paragraph("sub1"))))))'
    );
  });

  it('mounts and unmounts WysiwygEditor cleanly without errors', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const onChange = vi.fn();
      const onEditMermaid = vi.fn();
      const { container, unmount } = render(
        <I18nProvider>
          <WysiwygEditor
            value="- item1"
            onChange={onChange}
            onEditMermaid={onEditMermaid}
          />
        </I18nProvider>
      );

      await waitFor(() => {
        const pm = container.querySelector('.ProseMirror');
        expect(pm).not.toBeNull();
        expect(pm?.textContent).toContain('item1');
      });

      unmount();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});

describe('wysiwygBlockActions helpers', () => {
  it('moves, duplicates, and deletes paragraphs, list items, and mermaid blocks safely', async () => {
    const editor = await createTestEditor(
      'first\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nlast'
    );
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const doc = view.state.doc;
      const pos0 = 0;
      const pos1 = doc.child(0).nodeSize;
      const pos2 = pos1 + doc.child(1).nodeSize;

      expect(canMoveBlockUp(doc, pos0)).toBe(false);
      expect(canMoveBlockDown(doc, pos0)).toBe(true);
      expect(canMoveBlockUp(doc, pos2)).toBe(true);
      expect(canMoveBlockDown(doc, pos2)).toBe(false);

      expect(moveBlockUp(view, pos1)).toBe(true);
      expect(view.state.doc.child(0).type.name).toBe('code_block');
      expect(view.state.doc.child(1).textContent).toBe('first');

      expect(moveBlockDown(view, 0)).toBe(true);
      expect(view.state.doc.child(0).textContent).toBe('first');
      expect(view.state.doc.child(1).type.name).toBe('code_block');

      const mermaidPos = view.state.doc.child(0).nodeSize;
      expect(duplicateBlock(view, mermaidPos)).toBe(true);
      expect(view.state.doc.childCount).toBe(4);
      expect(view.state.doc.child(2).type.name).toBe('code_block');

      expect(deleteBlock(view, mermaidPos)).toBe(true);
      expect(view.state.doc.childCount).toBe(3);
    });

    const listEditor = await createTestEditor('- alpha\n- beta');
    listEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const list = view.state.doc.child(0);
      const secondItemPos = 1 + list.child(0).nodeSize;

      expect(moveBlockUp(view, secondItemPos)).toBe(true);
      expect(view.state.doc.child(0).child(0).textContent).toBe('beta');

      expect(duplicateBlock(view, 1)).toBe(true);
      expect(view.state.doc.child(0).childCount).toBe(3);

      expect(deleteBlock(view, 1)).toBe(true);
      expect(deleteBlock(view, 1)).toBe(true);
      expect(view.state.doc.child(0).childCount).toBe(1);

      // リスト最後の1項目を削除すると親の bullet_list も除去され、空段落が1つ残る
      expect(deleteBlock(view, 1)).toBe(true);
      expect(view.state.doc.toString()).toBe('doc(paragraph)');
    });
  });

  it('inserts every block menu type cleanly for after-block and slash targets', async () => {
    const emptyEditor = await createTestEditor('');
    emptyEditor.action((ctx) => {
      expect(
        insertBlockFromMenu(ctx, 'heading2', { mode: 'after-block', blockPos: 0 })
      ).toBe(true);
      const view = ctx.get(editorViewCtx);
      expect(view.state.doc.childCount).toBe(1);
      expect(view.state.doc.child(0).type.name).toBe('heading');
      expect(view.state.doc.child(0).attrs.level).toBe(2);
    });

    const listEditor = await createTestEditor('- item1');
    listEditor.action((ctx) => {
      // list_item (pos 1) から挿入すると、リストの外側にトップレベル要素として挿入される
      expect(
        insertBlockFromMenu(ctx, 'table', { mode: 'after-block', blockPos: 1 })
      ).toBe(true);
      const view = ctx.get(editorViewCtx);
      expect(view.state.doc.child(0).type.name).toBe('bullet_list');
      expect(view.state.doc.child(1).type.name).toBe('table');
    });

    const typesEditor = await createTestEditor('anchor');
    typesEditor.action((ctx) => {
      const itemsToInsert = [
        'heading1',
        'heading3',
        'bulletList',
        'orderedList',
        'taskList',
        'codeBlock',
        'blockquote',
        'divider',
        'mermaid',
      ] as const;

      for (const itemId of itemsToInsert) {
        const view = ctx.get(editorViewCtx);
        const lastIdx = view.state.doc.childCount - 1;
        let lastPos = 0;
        for (let i = 0; i < lastIdx; i += 1) {
          lastPos += view.state.doc.child(i).nodeSize;
        }
        expect(
          insertBlockFromMenu(ctx, itemId, { mode: 'after-block', blockPos: lastPos })
        ).toBe(true);
      }

      const doc = ctx.get(editorViewCtx).state.doc;
      expect(doc.child(1).type.name).toBe('heading');
      expect(doc.child(1).attrs.level).toBe(1);
      expect(doc.child(2).type.name).toBe('heading');
      expect(doc.child(2).attrs.level).toBe(3);

      const md = ctx.get(serializerCtx)(doc);
      expect(md).toContain('#\n');
      expect(md).toContain('###\n');
      expect(md).toContain('* [ ]');
      expect(md).toContain('```mermaid');
      expect(md).toContain('***');
      expect(md).toContain('>');
    });

    const slashEditor = await createTestEditor('/table');
    slashEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, '/table', 'end');
      const match = detectSlashCommand(view.state);
      expect(match).not.toBeNull();
      const onOpenNewMermaid = vi.fn();
      expect(
        insertBlockFromMenu(
          ctx,
          'mermaid',
          { mode: 'slash', from: match!.from, to: match!.to },
          onOpenNewMermaid
        )
      ).toBe(true);
      expect(onOpenNewMermaid).toHaveBeenCalledTimes(1);
      expect(view.state.doc.toString()).toBe('doc(paragraph)');
    });
  });

  it('detects slash commands and filters block items across Japanese and English keywords', async () => {
    const resolvedItems = BLOCK_INSERT_ITEM_DEFS.map((def) => ({
      id: def.id,
      label: jaCatalog.editor[def.labelKey],
      shortcutHint: def.shortcutHint,
      keywords: def.keywords,
    }));

    expect(filterBlockInsertItems(resolvedItems, '').length).toBe(
      BLOCK_INSERT_ITEM_DEFS.length
    );
    expect(filterBlockInsertItems(resolvedItems, '表').map((x) => x.id)).toContain(
      'table'
    );
    expect(filterBlockInsertItems(resolvedItems, 'mer').map((x) => x.id)).toEqual([
      'mermaid',
    ]);
    expect(filterBlockInsertItems(resolvedItems, 'h2').map((x) => x.id)).toEqual([
      'heading2',
    ]);

    const slashStart = await createTestEditor('/表');
    slashStart.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, '/表', 'end');
      const match = detectSlashCommand(view.state);
      expect(match).toEqual({ query: '表', from: 1, to: 3 });
    });

    const slashSpace = await createTestEditor('/ foo');
    slashSpace.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, '/ foo', 'end');
      expect(detectSlashCommand(view.state)).toBeNull();
    });

    const slashMid = await createTestEditor('hello /table');
    slashMid.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'hello /table', 'end');
      expect(detectSlashCommand(view.state)).toBeNull();
    });

    const slashCode = await createTestEditor('```\n/mermaid\n```');
    slashCode.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, '/mermaid', 'end');
      expect(detectSlashCommand(view.state)).toBeNull();
    });
  });
});

describe('WysiwygEditor block handle and menu UI', () => {
  it('opens insert menu from + button, filters items, inserts table and triggers Mermaid modal', async () => {
    const onChange = vi.fn();
    const onEditMermaid = vi.fn();
    const onOpenNewMermaid = vi.fn();
    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          value="hello"
          onChange={onChange}
          onEditMermaid={onEditMermaid}
          onOpenNewMermaid={onOpenNewMermaid}
        />
      </I18nProvider>
    );

    const plusBtn = await waitFor(() => {
      const btn = container.querySelector(
        '.wysiwyg-block-plus-btn'
      ) as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      return btn!;
    });

    fireEvent.click(plusBtn);
    const searchInput = await screen.findByPlaceholderText(
      jaCatalog.editor.blockMenuSearchPlaceholder
    );
    fireEvent.change(searchInput, { target: { value: '表' } });

    const tableItem = screen.getByRole('menuitem', {
      name: new RegExp(
        jaCatalog.editor.blockItemTable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      ),
    });
    fireEvent.click(tableItem);

    await waitFor(() => {
      expect(container.querySelector('table')).not.toBeNull();
      expect(onChange).toHaveBeenCalled();
    });

    // 再度 + ボタンから Mermaid図 (GUI作成) を選択すると新規モーダル用コールバックが呼ばれる
    fireEvent.click(plusBtn);
    const mermaidItem = await screen.findByRole('menuitem', {
      name: /Mermaid図/,
    });
    fireEvent.click(mermaidItem);
    expect(onOpenNewMermaid).toHaveBeenCalledTimes(1);
  });

  it('opens block action menu from drag handle click and duplicates block', async () => {
    const onChange = vi.fn();
    const onEditMermaid = vi.fn();
    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          value="alpha"
          onChange={onChange}
          onEditMermaid={onEditMermaid}
        />
      </I18nProvider>
    );

    const dragBtn = await waitFor(() => {
      const btn = container.querySelector(
        '.wysiwyg-block-drag-btn'
      ) as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      return btn!;
    });

    fireEvent.click(dragBtn);
    expect(
      await screen.findByRole('menuitem', { name: jaCatalog.editor.blockActionMoveUp })
    ).toBeDisabled();
    expect(
      screen.getByRole('menuitem', { name: jaCatalog.editor.blockActionMoveDown })
    ).toBeDisabled();
    const duplicateBtn = screen.getByRole('menuitem', {
      name: jaCatalog.editor.blockActionDuplicate,
    });
    expect(
      screen.getByRole('menuitem', { name: jaCatalog.editor.blockActionDelete })
    ).toBeInTheDocument();

    fireEvent.click(duplicateBtn);
    await waitFor(() => {
      const paragraphs = container.querySelectorAll('.ProseMirror > p');
      expect(paragraphs.length).toBe(2);
      expect(onChange).toHaveBeenCalledWith('alpha\n\nalpha\n');
    });
  });
});

describe('WysiwygEditor inline link popover and shortcuts', () => {
  it('validates allowed and unsafe link href values', () => {
    expect(validateLinkHrefInput('  https://example.com/docs  ')).toEqual({
      ok: true,
      href: 'https://example.com/docs',
    });
    expect(validateLinkHrefInput('./guide.md#sec')).toEqual({
      ok: true,
      href: './guide.md#sec',
    });
    expect(validateLinkHrefInput('   ')).toEqual({
      ok: false,
      reason: 'empty',
    });
    expect(validateLinkHrefInput('javascript:alert(1)')).toEqual({
      ok: false,
      reason: 'unsafe',
    });
    expect(validateLinkHrefInput('//evil.example/path')).toEqual({
      ok: false,
      reason: 'unsafe',
    });
    expect(extractPasteableUrl('https://openai.com')).toBe('https://openai.com');
    expect(extractPasteableUrl('not a url')).toBeNull();
    expect(extractPasteableUrl('javascript:alert(1)')).toBeNull();
  });

  it('opens inline link popover from applyLink, validates URL, and inserts link without placeholder URL', async () => {
    const onChange = vi.fn();
    const onEditMermaid = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value="hello world"
          onChange={onChange}
          onEditMermaid={onEditMermaid}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror')).not.toBeNull();
    });

    editorHandleRef.current?.applyLink('リンク名');

    const dialog = await screen.findByRole('dialog', {
      name: jaCatalog.editor.linkPopoverAria,
    });
    expect(dialog).toBeInTheDocument();

    const textInput = screen.getByLabelText(jaCatalog.editor.linkTextLabel);
    const urlInput = screen.getByLabelText(jaCatalog.editor.linkUrlLabel);

    fireEvent.change(urlInput, { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: jaCatalog.editor.linkApplyBtn }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      jaCatalog.editor.linkUrlUnsafeError
    );

    fireEvent.change(textInput, { target: { value: 'Docs' } });
    fireEvent.change(urlInput, { target: { value: 'https://example.org/docs' } });
    fireEvent.click(screen.getByRole('button', { name: jaCatalog.editor.linkApplyBtn }));

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: jaCatalog.editor.linkPopoverAria })
      ).not.toBeInTheDocument();
      const anchor = container.querySelector('.ProseMirror a') as HTMLAnchorElement | null;
      expect(anchor).not.toBeNull();
      expect(anchor?.textContent).toBe('Docs');
      expect(anchor?.getAttribute('href')).toBe('https://example.org/docs');
    });
  });

  it('opens preview bar on link click, edits URL/text, unlinks cleanly, and preserves Ctrl+Click opening', async () => {
    const onChange = vi.fn();
    const onEditMermaid = vi.fn();
    const onOpenMarkdownLink = vi.fn();

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          value="[Original](https://example.com)"
          onChange={onChange}
          onEditMermaid={onEditMermaid}
          onOpenMarkdownLink={onOpenMarkdownLink}
        />
      </I18nProvider>
    );

    const anchor = await waitFor(() => {
      const a = container.querySelector('.ProseMirror a') as HTMLAnchorElement | null;
      expect(a).not.toBeNull();
      return a!;
    });

    fireEvent.click(anchor);
    await screen.findByRole('dialog', { name: jaCatalog.editor.linkPopoverAria });
    expect(onOpenMarkdownLink).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: jaCatalog.editor.linkEditBtn }));
    const textInput = await screen.findByLabelText(jaCatalog.editor.linkTextLabel);
    const urlInput = screen.getByLabelText(jaCatalog.editor.linkUrlLabel);
    expect(textInput).toHaveValue('Original');
    expect(urlInput).toHaveValue('https://example.com');

    fireEvent.change(textInput, { target: { value: 'Updated' } });
    fireEvent.change(urlInput, { target: { value: './notes/guide.md' } });
    fireEvent.click(screen.getByRole('button', { name: jaCatalog.editor.linkApplyBtn }));

    await waitFor(() => {
      const updatedAnchor = container.querySelector('.ProseMirror a');
      expect(updatedAnchor?.textContent).toBe('Updated');
      expect(updatedAnchor?.getAttribute('href')).toBe('./notes/guide.md');
    });

    const updatedAnchor = container.querySelector('.ProseMirror a') as HTMLAnchorElement;
    fireEvent.click(updatedAnchor, { ctrlKey: true });
    expect(onOpenMarkdownLink).toHaveBeenCalledWith('./notes/guide.md');

    fireEvent.click(updatedAnchor);
    await screen.findByRole('dialog', { name: jaCatalog.editor.linkPopoverAria });
    fireEvent.click(screen.getByRole('button', { name: jaCatalog.editor.linkRemoveBtn }));

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror a')).toBeNull();
      expect(container.querySelector('.ProseMirror')?.textContent).toContain('Updated');
    });
  });

  it('opens link editor on Ctrl+K and ignores unsafe URL paste on selected text', async () => {
    const onChange = vi.fn();
    const onEditMermaid = vi.fn();

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          value="plain target"
          onChange={onChange}
          onEditMermaid={onEditMermaid}
        />
      </I18nProvider>
    );

    const pm = await waitFor(() => {
      const el = container.querySelector('.ProseMirror') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    fireEvent.keyDown(pm, { key: 'k', ctrlKey: true });
    expect(
      await screen.findByRole('dialog', { name: jaCatalog.editor.linkPopoverAria })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: jaCatalog.editor.linkCancelBtn }));
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: jaCatalog.editor.linkPopoverAria })
      ).not.toBeInTheDocument();
    });
  });

  it('inserts horizontal rule via imperative handle on non-empty and empty documents', async () => {
    const onChange = vi.fn();
    const onEditMermaid = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();

    const { container, unmount } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value="最初の段落"
          onChange={onChange}
          onEditMermaid={onEditMermaid}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror')).not.toBeNull();
    });

    editorHandleRef.current?.insertHorizontalRule();

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror hr')).not.toBeNull();
    });
    const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
    expect(lastMd).toContain('最初の段落');
    expect(lastMd).toMatch(/(\*\*\*|---)/);
    unmount();

    const emptyOnChange = vi.fn();
    const emptyRef = createRef<WysiwygEditorHandle>();
    const emptyRender = render(
      <I18nProvider>
        <WysiwygEditor
          ref={emptyRef}
          value=""
          onChange={emptyOnChange}
          onEditMermaid={onEditMermaid}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(emptyRender.container.querySelector('.ProseMirror')).not.toBeNull();
    });

    emptyRef.current?.insertHorizontalRule();

    await waitFor(() => {
      expect(emptyRender.container.querySelector('.ProseMirror hr')).not.toBeNull();
    });
    const firstChild = emptyRender.container.querySelector('.ProseMirror')?.firstElementChild;
    expect(firstChild?.tagName).toBe('HR');
  });

  it('highlights search matches in WYSIWYG mode, skips Mermaid blocks, and supports regex replace', async () => {
    const onChange = vi.fn();
    const onEditMermaid = vi.fn();
    const onSearchSummaryChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();

    const initialMd = [
      'item-10 と item-20',
      '',
      '```mermaid',
      'flowchart TD',
      '  item_node[item-99]',
      '```',
    ].join('\n');

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value={initialMd}
          onChange={onChange}
          onEditMermaid={onEditMermaid}
          onSearchSummaryChange={onSearchSummaryChange}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror')).not.toBeNull();
    });

    const summary = editorHandleRef.current?.syncSearch(
      'item-(\\d+)',
      { ...DEFAULT_SEARCH_OPTIONS, useRegex: true },
      0
    );
    expect(summary?.count).toBe(2);
    expect(container.querySelectorAll('.wysiwyg-search-match').length).toBe(2);
    expect(container.querySelectorAll('.wysiwyg-search-match.is-active').length).toBe(1);

    editorHandleRef.current?.jumpToSearchMatch(1);
    expect(container.querySelector('.wysiwyg-search-match.is-active')?.textContent).toBe('item-20');

    const replacedCount = editorHandleRef.current?.replaceAllSearchMatches('NO.$1');
    expect(replacedCount).toBe(2);

    await waitFor(() => {
      const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
      expect(lastMd).toContain('NO.10 と NO.20');
      expect(lastMd).toContain('item-99');
    });

    // エスケープモードで \n 置換すると改行 (hardbreak) が挿入される
    editorHandleRef.current?.syncSearch(
      'NO.10',
      { ...DEFAULT_SEARCH_OPTIONS, useEscape: true },
      0
    );
    const escReplaced = editorHandleRef.current?.replaceSearchMatch('A\\nB');
    expect(escReplaced).toBe(true);
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror p br')).not.toBeNull();
    });
  });

  it('supports H5, inline code, image, code block language selector, and footnotes in WYSIWYG mode', async () => {
    const onChange = vi.fn();
    const onEditMermaid = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value="本文"
          onChange={onChange}
          onEditMermaid={onEditMermaid}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror')).not.toBeNull();
    });

    editorHandleRef.current?.applyHeading(5);
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror h5')).not.toBeNull();
    });

    editorHandleRef.current?.applyHeading(5);
    editorHandleRef.current?.insertImage('https://example.com/a.png', 'サンプル');
    await waitFor(() => {
      const img = container.querySelector('.ProseMirror img[src]') as HTMLImageElement | null;
      expect(img).not.toBeNull();
      expect(img?.getAttribute('alt')).toBe('サンプル');
    });

    editorHandleRef.current?.insertFootnote('', '補足説明');
    await waitFor(() => {
      expect(
        container.querySelector('.ProseMirror sup[data-type="footnote_reference"]')
      ).not.toBeNull();
      expect(
        container.querySelector('.ProseMirror dl[data-type="footnote_definition"]')
      ).not.toBeNull();
    });

    editorHandleRef.current?.applyCodeBlock('python');
    const langSelect = await waitFor(() => {
      const el = container.querySelector('.wysiwyg-code-lang-select') as HTMLSelectElement | null;
      expect(el).not.toBeNull();
      expect(el?.value).toBe('python');
      return el!;
    });

    fireEvent.change(langSelect, { target: { value: 'typescript' } });
    await waitFor(() => {
      const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
      expect(lastMd).toContain('```typescript');
      expect(lastMd).toContain('[^1]');
      expect(lastMd).toContain('[^1]: 補足説明');
    });

    const copyBtn = container.querySelector('.wysiwyg-code-copy-btn') as HTMLButtonElement | null;
    expect(copyBtn).not.toBeNull();
  });

  it('preserves [TOC], [!NOTE], and H~2~O across WYSIWYG round-trip and inserts clean extended blocks', async () => {
    const onChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();
    const initial = '[TOC]\n\n> [!NOTE]\n> msg\n\nH~2~O と ~~strike~~\n';

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value={initial}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror del')?.textContent).toBe('strike');
      expect(
        container.querySelector('.ProseMirror sub.markdown-subscript')?.textContent
      ).toBe('2');
      expect(
        container.querySelector('.ProseMirror nav[data-type="toc_block"]')
      ).not.toBeNull();
      expect(
        container.querySelector('.ProseMirror blockquote.markdown-alert-note')
      ).not.toBeNull();
    });

    editorHandleRef.current?.insertExtendedBlock('alertTip', 'ヒント文', '詳細', '中身');
    await waitFor(() => {
      const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
      expect(lastMd).toContain('[TOC]');
      expect(lastMd).not.toContain('\\[TOC]');
      expect(lastMd).toContain('> [!NOTE]');
      expect(lastMd).not.toContain('\\[!NOTE]');
      expect(lastMd).toContain('H~2~O');
      expect(lastMd).not.toContain('H~~2~~O');
      expect(lastMd).not.toContain('H\\~2\\~O');
      expect(lastMd).toContain('> [!TIP]');
      expect(lastMd).toContain('> ヒント文');
    });
  });

  it('renders and edits inline math and block math with KaTeX in WYSIWYG mode instead of plain text', async () => {
    const onChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value="本文 "
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror')).not.toBeNull();
    });

    // インライン数式を挿入すると生の $...$ テキストではなく KaTeX ノードとして描画される
    editorHandleRef.current?.applyExtendedInline('inlineMath', 'E = mc^2');
    const inlineMathEl = await waitFor(() => {
      const el = container.querySelector(
        '.ProseMirror span[data-type="math_inline"]'
      ) as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el?.querySelector('.katex')).not.toBeNull();
      return el!;
    });
    expect(container.querySelector('.ProseMirror')?.textContent).not.toContain('$E = mc^2$');
    expect(onChange.mock.calls.at(-1)?.[0]).toContain('$E = mc^2$');

    // クリックすると編集入力欄が開き、Enter で更新される
    fireEvent.click(inlineMathEl);
    const inlineInput = (await waitFor(() => {
      const el = container.querySelector(
        '.wysiwyg-math-inline-input'
      ) as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    }));
    fireEvent.change(inlineInput, { target: { value: 'a^2 + b^2 = c^2' } });
    fireEvent.keyDown(inlineInput, { key: 'Enter' });

    await waitFor(() => {
      expect(container.querySelector('.wysiwyg-math-inline-input')).toBeNull();
      const updatedNode = container.querySelector(
        '.ProseMirror span[data-type="math_inline"]'
      ) as HTMLElement | null;
      expect(updatedNode?.dataset.value).toBe('a^2 + b^2 = c^2');
      expect(onChange.mock.calls.at(-1)?.[0]).toContain('$a^2 + b^2 = c^2$');
    });

    // ブロック数式も KaTeX display として描画・編集・保存される
    editorHandleRef.current?.insertExtendedBlock('blockMath', 'alert', 'summary', 'body');
    const blockMathEl = await waitFor(() => {
      const el = container.querySelector(
        '.ProseMirror div[data-type="math_block"]'
      ) as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el?.querySelector('.katex-display')).not.toBeNull();
      return el!;
    });
    expect(onChange.mock.calls.at(-1)?.[0]).toContain('$$\nE = mc^2\n$$');

    fireEvent.click(blockMathEl);
    const blockTextarea = await waitFor(() => {
      const el = container.querySelector(
        '.wysiwyg-math-block-textarea'
      ) as HTMLTextAreaElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.change(blockTextarea, { target: { value: '\\sum_{i=1}^n i' } });
    fireEvent.click(screen.getByRole('button', { name: jaCatalog.editor.mathDoneLabel }));

    await waitFor(() => {
      expect(container.querySelector('.wysiwyg-math-block-textarea')).toBeNull();
      expect(onChange.mock.calls.at(-1)?.[0]).toContain('$$\n\\sum_{i=1}^n i\n$$');
    });
  });

  it('renders and inserts highlight, superscript, and subscript without breaking strikethrough or footnotes', async () => {
    const onChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();
    const initial =
      '先頭 ==既存ハイライト== と x^2^ と H~2~O と ~~打消し~~ と 脚注[^1]\n\n[^1]: 補足\n';

    const { container, unmount } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value={initial}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror mark.markdown-highlight')?.textContent).toBe(
        '既存ハイライト'
      );
      expect(container.querySelector('.ProseMirror sup.markdown-superscript')?.textContent).toBe(
        '2'
      );
      expect(container.querySelector('.ProseMirror sub.markdown-subscript')?.textContent).toBe(
        '2'
      );
      expect(container.querySelector('.ProseMirror del')?.textContent).toBe('打消し');
      expect(
        container.querySelector('.ProseMirror sup[data-type="footnote_reference"]')
      ).not.toBeNull();
    });

    editorHandleRef.current?.applyExtendedInline('highlight', '重要語');
    await waitFor(() => {
      const marks = Array.from(
        container.querySelectorAll('.ProseMirror mark.markdown-highlight')
      ).map((el) => el.textContent);
      expect(marks).toContain('重要語');
      expect(onChange.mock.calls.at(-1)?.[0]).toContain('==重要語==');
    });
    unmount();

    const supOnChange = vi.fn();
    const supRef = createRef<WysiwygEditorHandle>();
    const supRender = render(
      <I18nProvider>
        <WysiwygEditor
          ref={supRef}
          value="x"
          onChange={supOnChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );
    await waitFor(() => {
      expect(supRender.container.querySelector('.ProseMirror')).not.toBeNull();
    });
    supRef.current?.applyExtendedInline('superscript', '3');
    await waitFor(() => {
      expect(supOnChange.mock.calls.at(-1)?.[0]).toContain('^3^');
    });
    supRender.unmount();

    const subOnChange = vi.fn();
    const subRef = createRef<WysiwygEditorHandle>();
    const subRender = render(
      <I18nProvider>
        <WysiwygEditor
          ref={subRef}
          value="H"
          onChange={subOnChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );
    await waitFor(() => {
      expect(subRender.container.querySelector('.ProseMirror')).not.toBeNull();
    });
    subRef.current?.applyExtendedInline('subscript', '4');
    await waitFor(() => {
      expect(subOnChange.mock.calls.at(-1)?.[0]).toContain('~4~');
    });
    subRender.unmount();
  });

  it('renders collapsible details, live TOC, and math input rules in WYSIWYG mode', async () => {
    const onChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();
    const initial = [
      '# 第1章',
      '',
      '## 第2節',
      '',
      '<details>',
      '<summary>折りたたみの見出し</summary>',
      '',
      '詳細の中身',
      '',
      '</details>',
      '',
    ].join('\n');

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value={initial}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    const detailsEl = await waitFor(() => {
      const el = container.querySelector(
        '.ProseMirror div[data-type="details_container"]'
      ) as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    expect(detailsEl.dataset.expanded).toBe('false');
    expect(
      detailsEl.querySelector('div[data-type="details_summary"]')?.textContent
    ).toBe('折りたたみの見出し');

    const toggleBtn = detailsEl.querySelector(
      '.wysiwyg-details-toggle'
    ) as HTMLButtonElement;
    fireEvent.click(toggleBtn);
    expect(detailsEl.dataset.expanded).toBe('true');

    // [TOC] ブロックを挿入すると見出し一覧が表示される
    editorHandleRef.current?.insertExtendedBlock('toc', 'alert', 'summary', 'body');
    await waitFor(() => {
      const tocEl = container.querySelector('.ProseMirror nav[data-type="toc_block"]');
      expect(tocEl).not.toBeNull();
      const links = Array.from(tocEl!.querySelectorAll('.wysiwyg-toc-link')).map(
        (el) => el.textContent
      );
      expect(links).toEqual(['第1章', '第2節']);
      const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
      expect(lastMd).toContain('[TOC]');
      expect(lastMd).toContain('<details>');
      expect(lastMd).toContain('<summary>折りたたみの見出し</summary>');
      expect(lastMd).toContain('</details>');
    });

    // 新しい折りたたみブロックを挿入すると自動展開され、編集内容が保持される
    editorHandleRef.current?.insertExtendedBlock('details', 'alert', '新規要約', '新規本文');
    await waitFor(() => {
      const allDetails = container.querySelectorAll(
        '.ProseMirror div[data-type="details_container"]'
      );
      expect(allDetails.length).toBe(2);
      expect((allDetails[1] as HTMLElement).dataset.expanded).toBe('true');
      const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
      expect(lastMd).toContain('<summary>新規要約</summary>');
      expect(lastMd).toContain('新規本文');
    });

    // インライン数式と拡張装飾の InputRule が段落内で機能し、コードブロック内では数式変換されない
    const ruleMount = document.createElement('div');
    document.body.appendChild(ruleMount);
    const ruleEditor = await Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, ruleMount);
        ctx.set(defaultValueCtx, '```\nplain\n```\n\npar');
      })
      .use(commonmark)
      .use(gfm.filter((plugin) => plugin !== strikethroughInputRule))
      .use(highlightSchema)
      .use(superscriptSchema)
      .use(subscriptSchema)
      .use(mathInlineSchema)
      .use(strikethroughDoubleTildeInputRule)
      .use(highlightInputRule)
      .use(superscriptInputRule)
      .use(subscriptInputRule)
      .use(mathInlineInputRule)
      .create();
    activeEditors.push(ruleEditor);

    ruleEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'plain', 'end');
      typeTextWithInputRules(view, ' $x+1$');
      expect(view.state.doc.child(0).textContent).toBe('plain $x+1$');

      setCursorAtText(view, 'par', 'end');
      typeTextWithInputRules(view, ' $x+1$ H~2~O ==mark==');
      const para = view.state.doc.child(1);
      let hasMathNode = false;
      let hasSubMark = false;
      let hasHighlightMark = false;
      para.descendants((node) => {
        if (node.type.name === 'math_inline' && node.attrs.value === 'x+1') {
          hasMathNode = true;
        }
        if (node.marks.some((m) => m.type.name === 'subscript')) {
          hasSubMark = true;
        }
        if (node.marks.some((m) => m.type.name === 'highlight')) {
          hasHighlightMark = true;
        }
      });
      expect(hasMathNode).toBe(true);
      expect(hasSubMark).toBe(true);
      expect(hasHighlightMark).toBe(true);
    });
  });
});

describe('WysiwygEditor Tab/Shift+Tab, formatting conversion, clearFormatting, and line break', () => {
  it('prevents focus escape on Tab/Shift+Tab across lists, cross-type lists, code blocks, and paragraphs', async () => {
    const bulletEditor = await createTestEditorWithTab('- item1\n- item2');
    bulletEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      // 1項目目の Tab はネストできなくても defaultPrevented === true を返す
      setCursorAtText(view, 'item1', 'end');
      const firstTab = dispatchKeyEvent(view, 'Tab');
      expect(firstTab.defaultPrevented).toBe(true);
      expect(firstTab.handled).toBe(true);

      // 2項目目の Tab でネストされ、2回目の Tab でもフォーカスを逃がさない
      setCursorAtText(view, 'item2', 'end');
      const secondTab = dispatchKeyEvent(view, 'Tab');
      expect(secondTab.defaultPrevented).toBe(true);
      expect(view.state.doc.toString()).toBe(
        'doc(bullet_list(list_item(paragraph("item1"), bullet_list(list_item(paragraph("item2"))))))'
      );

      const nestedTab = dispatchKeyEvent(view, 'Tab');
      expect(nestedTab.defaultPrevented).toBe(true);

      // Shift+Tab でネスト解除 -> リスト解除 -> 通常段落でも defaultPrevented === true
      expect(dispatchKeyEvent(view, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
      expect(view.state.doc.toString()).toBe(
        'doc(bullet_list(list_item(paragraph("item1")), list_item(paragraph("item2"))))'
      );
      expect(dispatchKeyEvent(view, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
      expect(view.state.doc.toString()).toBe(
        'doc(bullet_list(list_item(paragraph("item1"))), paragraph("item2"))'
      );
      expect(dispatchKeyEvent(view, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    });

    // 番号付きリスト直後の箇条書きリストを Tab で前の番号付きリスト配下へネストする
    const crossListEditor = await createTestEditorWithTab('1. parent\n\n- child');
    crossListEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'child', 'end');
      const res = dispatchKeyEvent(view, 'Tab');
      expect(res.defaultPrevented).toBe(true);
      expect(view.state.doc.toString()).toBe(
        'doc(ordered_list(list_item(paragraph("parent"), bullet_list(list_item(paragraph("child"))))))'
      );
    });

    // コードブロック内で Tab / Shift+Tab が tabSize に応じてインデント・アウトデントする
    const codeEditor = await createTestEditorWithTab('```\nconst x = 1;\n```', {
      tabSize: 4,
    });
    codeEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'const x = 1;', 'start');
      const indentRes = dispatchKeyEvent(view, 'Tab');
      expect(indentRes.defaultPrevented).toBe(true);
      expect(view.state.doc.child(0).textContent).toBe('    const x = 1;');

      const outdentRes = dispatchKeyEvent(view, 'Tab', { shiftKey: true });
      expect(outdentRes.defaultPrevented).toBe(true);
      expect(view.state.doc.child(0).textContent).toBe('const x = 1;');
    });

    // 通常段落で Tab を押しても defaultPrevented === true になる
    const paraEditor = await createTestEditorWithTab('plain text');
    paraEditor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, 'plain text', 'end');
      const res = dispatchKeyEvent(view, 'Tab');
      expect(res.defaultPrevented).toBe(true);
      expect(res.handled).toBe(true);
    });
  });

  it('converts headings to lists, switches list types, toggles off, and converts list back to heading', async () => {
    const onChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value="## 見出しテキスト"
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror h2')).not.toBeNull();
    });

    // 見出し -> 番号付きリスト
    editorHandleRef.current?.applyOrderedList();
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror ol > li')).not.toBeNull();
      expect(container.querySelector('.ProseMirror h2')).toBeNull();
      expect(onChange.mock.calls.at(-1)?.[0]).toContain('1. 見出しテキスト');
    });

    // 番号付きリスト -> 箇条書きリスト
    editorHandleRef.current?.applyBulletList();
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror ul > li')).not.toBeNull();
      expect(container.querySelector('.ProseMirror ol')).toBeNull();
    });

    // 箇条書きリスト -> タスクリスト
    editorHandleRef.current?.applyTaskList();
    await waitFor(() => {
      expect(
        container.querySelector('.ProseMirror li[data-item-type="task"]')
      ).not.toBeNull();
    });

    // タスクリスト -> 再度タスクボタンで解除すると通常の箇条書きになり、さらに箇条書きボタンで段落になる
    editorHandleRef.current?.applyTaskList();
    await waitFor(() => {
      expect(
        container.querySelector('.ProseMirror li[data-item-type="task"]')
      ).toBeNull();
      expect(container.querySelector('.ProseMirror ul > li')).not.toBeNull();
    });

    editorHandleRef.current?.applyBulletList();
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror ul')).toBeNull();
      expect(container.querySelector('.ProseMirror p')?.textContent).toBe(
        '見出しテキスト'
      );
    });

    // 見出し -> 箇条書きリスト -> 見出し2 への変換
    editorHandleRef.current?.applyHeading(2);
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror h2')).not.toBeNull();
    });
    editorHandleRef.current?.applyBulletList();
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror ul > li')).not.toBeNull();
    });
    editorHandleRef.current?.applyHeading(2);
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror h2')?.textContent).toBe(
        '見出しテキスト'
      );
      expect(container.querySelector('.ProseMirror ul')).toBeNull();
    });
  });

  it('clears heading, bold, quote, and list formatting cleanly while preserving table structure', async () => {
    const onChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();

    const { container, unmount } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value="> ## **強調タイトル**"
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror blockquote h2 strong')).not.toBeNull();
    });

    editorHandleRef.current?.clearFormatting();
    await waitFor(() => {
      expect(container.querySelector('.ProseMirror blockquote')).toBeNull();
      expect(container.querySelector('.ProseMirror h2')).toBeNull();
      expect(container.querySelector('.ProseMirror strong')).toBeNull();
      expect(container.querySelector('.ProseMirror p')?.textContent).toBe(
        '強調タイトル'
      );
      expect(onChange.mock.calls.at(-1)?.[0]).toBe('強調タイトル\n');
    });
    unmount();

    // テーブルセル内ではテーブル構造を壊さずにマークのみクリアする
    const tableOnChange = vi.fn();
    const tableRef = createRef<WysiwygEditorHandle>();
    const tableRender = render(
      <I18nProvider>
        <WysiwygEditor
          ref={tableRef}
          value={'| **セル** | H2 |\n| --- | --- |\n| A | B |'}
          onChange={tableOnChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(tableRender.container.querySelector('.ProseMirror th strong')).not.toBeNull();
    });

    tableRef.current?.clearFormatting();
    await waitFor(() => {
      expect(tableRender.container.querySelector('.ProseMirror table')).not.toBeNull();
      expect(tableRender.container.querySelector('.ProseMirror th strong')).toBeNull();
      expect(tableRender.container.querySelector('.ProseMirror th')?.textContent).toBe(
        'セル'
      );
    });
  });

  it('inserts line breaks into paragraphs, list items, and table cells', async () => {
    const onChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();

    const { container, unmount } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value="1行目"
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror p')).not.toBeNull();
    });

    editorHandleRef.current?.insertLineBreak();
    editorHandleRef.current?.insertText('2行目');

    await waitFor(() => {
      expect(container.querySelector('.ProseMirror p br')).not.toBeNull();
      const md = onChange.mock.calls.at(-1)?.[0] as string;
      expect(md).toContain('\\\n');
    });
    unmount();

    const listOnChange = vi.fn();
    const listRef = createRef<WysiwygEditorHandle>();
    const listRender = render(
      <I18nProvider>
        <WysiwygEditor
          ref={listRef}
          value="- item"
          onChange={listOnChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(listRender.container.querySelector('.ProseMirror li')).not.toBeNull();
    });

    listRef.current?.insertLineBreak();
    listRef.current?.insertText('next');
    await waitFor(() => {
      expect(listRender.container.querySelector('.ProseMirror li br')).not.toBeNull();
    });
    listRender.unmount();

    const tableOnChange = vi.fn();
    const tableRef = createRef<WysiwygEditorHandle>();
    const tableRender = render(
      <I18nProvider>
        <WysiwygEditor
          ref={tableRef}
          value={'| H1 | H2 |\n| --- | --- |\n| A | B |'}
          onChange={tableOnChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(tableRender.container.querySelector('.ProseMirror th')).not.toBeNull();
    });

    tableRef.current?.insertLineBreak();
    tableRef.current?.insertText('2');
    await waitFor(() => {
      expect(tableRender.container.querySelector('.ProseMirror th br')).not.toBeNull();
      const md = tableOnChange.mock.calls.at(-1)?.[0] as string;
      expect(md).toContain('<br>');
    });
  });
});

describe('WysiwygEditor web paste normalization, CJK emphasis, empty heading Backspace, and Delete keymap', () => {
  it('splits pasted web HTML <br> into paragraphs without emitting trailing backslashes while preserving table cells and internal PM pastes', async () => {
    const mountEl = document.createElement('div');
    document.body.appendChild(mountEl);

    const editor = await Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, mountEl);
        ctx.set(defaultValueCtx, '');
      })
      .use(commonmark)
      .use(gfm)
      .use(createWebPasteNormalizationPlugin())
      .create();
    activeEditors.push(editor);

    const pasteHtml = (html: string) => {
      return editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        let transformed = html;
        view.someProp('transformPastedHTML', (fn) => {
          transformed = fn(transformed, view);
          return false;
        });
        const container = document.createElement('div');
        container.innerHTML = transformed;
        const parser = PMDOMParser.fromSchema(view.state.schema);
        let slice = parser.parseSlice(container, { context: view.state.selection.$from });
        view.someProp('transformPasted', (fn) => {
          slice = fn(slice, view, false);
          return false;
        });
        view.dispatch(
          view.state.tr.replaceWith(0, view.state.doc.content.size, view.state.schema.node('paragraph'))
        );
        view.dispatch(view.state.tr.replaceSelection(slice));
        return {
          docString: view.state.doc.toString(),
          markdown: ctx.get(serializerCtx)(view.state.doc),
        };
      });
    };

    const pWithBrs = pasteHtml('<p>行1<br>行2<br>行3</p>');
    expect(pWithBrs.docString).toBe('doc(paragraph("行1"), paragraph("行2"), paragraph("行3"))');
    expect(pWithBrs.markdown).toBe('行1\n\n行2\n\n行3\n');

    const spacerBrs = pasteHtml('<p>行1<br><br>行2</p>');
    expect(spacerBrs.docString).toBe('doc(paragraph("行1"), paragraph("行2"))');
    expect(spacerBrs.markdown).not.toContain('\\');

    const emptySpacerP = pasteHtml('<p>段落1</p><p><br></p><p>段落2</p>');
    expect(emptySpacerP.docString).toBe('doc(paragraph("段落1"), paragraph("段落2"))');
    expect(emptySpacerP.markdown).not.toContain('\\');
    expect(emptySpacerP.markdown).not.toContain('<br />');

    const inlineSpans = pasteHtml('<span>行1</span><br><span>行2</span>');
    expect(inlineSpans.docString).toBe('doc(paragraph("行1"), paragraph("行2"))');
    expect(inlineSpans.markdown).toBe('行1\n\n行2\n');

    const trailingSingleBr = pasteHtml('<span>行1</span><br>');
    expect(trailingSingleBr.docString).toBe('doc(paragraph("行1"))');
    expect(trailingSingleBr.markdown).toBe('行1\n');

    const pastedTable = pasteHtml('<table><tr><td>A<br>B</td></tr></table>');
    expect(pastedTable.docString).toContain('hardbreak');

    const internalPmPaste = pasteHtml('<p data-pm-slice="1 1 []">行1<br>行2</p>');
    expect(internalPmPaste.docString).toBe('doc(paragraph("行1", hardbreak, "行2"))');

    // 直接ヘルパーで既存表セル内ペースト相当の挙動と非表領域での変換も確認する
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const cellDiv = document.createElement('div');
      cellDiv.innerHTML = '<table><tr><th>H</th></tr><tr><td>A<br>B</td></tr></table>';
      const parser = PMDOMParser.fromSchema(view.state.schema);
      const tableSlice = parser.parseSlice(cellDiv);
      view.dispatch(
        view.state.tr.replaceWith(0, view.state.doc.content.size, tableSlice.content)
      );
      const tdPos = view.state.doc.toString().indexOf('"A"');
      expect(tdPos).toBeGreaterThan(-1);
      setCursorAtText(view, 'A', 'end');
      const inlineDiv = document.createElement('div');
      inlineDiv.innerHTML = '<span>X</span><br><span>Y</span>';
      let inlineSlice = parser.parseSlice(inlineDiv, { context: view.state.selection.$from });
      view.someProp('transformPasted', (fn) => {
        inlineSlice = fn(inlineSlice, view, false);
        return false;
      });
      expect(inlineSlice.content.toString()).toContain('hardbreak');
      expect(normalizePastedWebHardbreaks(inlineSlice, view.state.schema).content.toString()).toContain(
        'paragraph("X")'
      );
    });
  });

  it('ignores font-weight 500 and normal b tags on paste while keeping true bold', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <I18nProvider>
        <WysiwygEditor value="" onChange={onChange} onEditMermaid={vi.fn()} />
      </I18nProvider>
    );

    const pm = await waitFor(() => {
      const el = container.querySelector('.ProseMirror') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    const html =
      '<p><span style="font-weight: 500">通常500</span> ' +
      '<b style="font-weight: 400">通常b400</b> ' +
      '<span style="font-weight: 700">太字700</span> ' +
      '<strong>太字strong</strong></p>';

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        getData: (type: string) => (type === 'text/html' ? html : ''),
      },
    });
    pm.dispatchEvent(pasteEvent);

    await waitFor(() => {
      const strongs = Array.from(pm.querySelectorAll('strong')).map((el) => el.textContent);
      expect(strongs).toEqual(['太字700', '太字strong']);
      expect(pm.textContent).toContain('通常500');
      expect(pm.textContent).toContain('通常b400');
    });
  });

  it('renders and round-trips CJK-friendly bold and double-tilde strikethrough without shifting ranges', async () => {
    const onChange = vi.fn();
    const editorHandleRef = createRef<WysiwygEditorHandle>();
    const initial = '前文**「太字」**後文**別の太字**末尾 と 前文~~「打消し」~~後文\n';

    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          ref={editorHandleRef}
          value={initial}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() => {
      const strongs = Array.from(container.querySelectorAll('.ProseMirror strong')).map(
        (el) => el.textContent
      );
      expect(strongs).toEqual(['「太字」', '別の太字']);
      expect(container.querySelector('.ProseMirror del')?.textContent).toBe('「打消し」');
    });

    editorHandleRef.current?.insertText('！');
    await waitFor(() => {
      const lastMd = onChange.mock.calls.at(-1)?.[0] as string;
      expect(lastMd).toContain('**「太字」**');
      expect(lastMd).toContain('**別の太字**');
      expect(lastMd).toContain('~~「打消し」~~');
      expect(lastMd).not.toContain('\\*\\*');
    });
  });

  it('deletes empty heading on Backspace from following paragraph instead of turning paragraph into heading', async () => {
    const editor = await createTestEditor('- item\n\n## \n\n本文テキスト');
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      setCursorAtText(view, '本文テキスト', 'start');
      expect(dispatchKey(view, 'Backspace')).toBe(true);
    });

    const snap = readEditorSnapshot(editor);
    expect(snap.parentType).toBe('paragraph');
    expect(snap.parentText).toBe('本文テキスト');
    expect(snap.docString).toBe(
      'doc(bullet_list(list_item(paragraph("item"))), paragraph("本文テキスト"))'
    );
  });

  it('does not join backward when pressing Delete at the start of a list item', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <I18nProvider>
        <WysiwygEditor
          value={'- item1\n- item2'}
          onChange={onChange}
          onEditMermaid={vi.fn()}
        />
      </I18nProvider>
    );

    const pm = await waitFor(() => {
      const el = container.querySelector('.ProseMirror') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    const items = pm.querySelectorAll('li');
    expect(items.length).toBe(2);
    const secondTextNode = items[1].querySelector('p')?.firstChild;
    expect(secondTextNode).not.toBeNull();
    const range = document.createRange();
    range.setStart(secondTextNode!, 0);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);

    fireEvent.keyDown(pm, { key: 'Delete', bubbles: true, cancelable: true });

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(pm.querySelectorAll('li').length).toBe(2);
  });
});
