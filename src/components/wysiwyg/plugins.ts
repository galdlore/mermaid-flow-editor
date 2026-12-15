import type { MutableRefObject } from 'react';
import { editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { BlockProvider } from '@milkdown/kit/plugin/block';
import {
  blockquoteSchema,
  codeBlockSchema,
  linkSchema,
  listItemSchema,
  paragraphSchema,
} from '@milkdown/kit/preset/commonmark';
import { lift } from '@milkdown/kit/prose/commands';
import { Fragment, type Node as ProseNode, type NodeType } from '@milkdown/kit/prose/model';
import { liftListItem, sinkListItem } from '@milkdown/kit/prose/schema-list';
import {
  type Command,
  type EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from '@milkdown/kit/prose/state';
import { isInTable } from '@milkdown/kit/prose/tables';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $prose, $shortcut } from '@milkdown/kit/utils';
import { computeTabIndentEdit } from '../../utils/markdownTabIndent';
import {
  canMoveBlockDown,
  canMoveBlockUp,
  detectSlashCommand,
  type BlockInsertItemId,
  type ResolvedBlockInsertItem,
} from '../../utils/wysiwygBlockActions';
import { applyLinkRangeUpdate, extractPasteableUrl } from './linkUtils';
import {
  insertCellHardBreak,
  insertParagraphAfterTableAt,
  moveTableCellHorizontal,
  moveTableCellVertical,
  resolveTableContextAtSelection,
} from './tableActions';
import type { WysiwygEditorStrings, WysiwygMenuState } from './types';

const PLUS_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>';

const GRIP_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/></svg>';

function resolveFallbackBlockPos(view: EditorView): number {
  const { doc, selection } = view.state;
  if (doc.childCount === 0) {
    return 0;
  }
  if (selection instanceof NodeSelection) {
    return selection.from;
  }
  const { $from } = selection;
  return $from.depth >= 1 ? $from.before(1) : 0;
}

/**
 * リスト項目や引用内の空の段落で Backspace を押したとき、1段階外側のコンテナへ抜ける Milkdown ショートカットを生成する。
 */
export function createExitEmptyContainerOnBackspacePlugin() {
  return $shortcut((ctx) => ({
    Backspace: {
      key: 'Backspace',
      // Milkdown 標準の listItemKeymap (既定 priority: 50) の joinBackward より先に判定させる
      priority: 100,
      onRun: (): Command => (state, dispatch) => {
        const { selection } = state;
        if (!(selection instanceof TextSelection) || !selection.empty) {
          return false;
        }

        const { $from } = selection;
        if ($from.depth < 2) {
          return false;
        }
        if ($from.parent.type !== paragraphSchema.type(ctx)) {
          return false;
        }
        if ($from.parent.content.size !== 0 || $from.parentOffset !== 0) {
          return false;
        }

        const parentNode = $from.node(-1);
        const itemType = listItemSchema.type(ctx);
        if (parentNode.type === itemType) {
          if (parentNode.childCount === 1) {
            return liftListItem(itemType)(state, dispatch);
          }
          if ($from.index(-1) > 0) {
            return lift(state, dispatch);
          }
          return false;
        }

        if (parentNode.type === blockquoteSchema.type(ctx)) {
          return lift(state, dispatch);
        }

        return false;
      },
    },
  }));
}

export interface SlashSyncDeps {
  mountEl: HTMLElement;
  menuStateRef: MutableRefObject<WysiwygMenuState | null>;
  menuActiveIndexRef: MutableRefObject<number>;
  dismissedSlashTextRef: MutableRefObject<string | null>;
  setMenuState: (next: WysiwygMenuState | null) => void;
  setMenuActiveIndex: (index: number) => void;
}

export function syncSlashMenuState(innerCtx: Ctx, deps: SlashSyncDeps): void {
  try {
    const view = innerCtx.get(editorViewCtx);
    const match = detectSlashCommand(view.state);
    if (!match) {
      deps.dismissedSlashTextRef.current = null;
      if (deps.menuStateRef.current?.kind === 'slash') {
        deps.menuStateRef.current = null;
        deps.setMenuState(null);
        deps.setMenuActiveIndex(0);
        deps.menuActiveIndexRef.current = 0;
      }
      return;
    }

    const rawText = `/${match.query}`;
    if (deps.dismissedSlashTextRef.current === rawText) {
      return;
    }

    let anchorTop = 0;
    let anchorLeft = 0;
    try {
      const coords = view.coordsAtPos(match.to);
      anchorTop = coords.bottom + 6;
      anchorLeft = coords.left;
    } catch {
      const fallbackRect = deps.mountEl.getBoundingClientRect();
      anchorTop = fallbackRect.top + 24;
      anchorLeft = fallbackRect.left + 52;
    }

    const prevMenu = deps.menuStateRef.current;
    if (!prevMenu || prevMenu.kind !== 'slash' || prevMenu.query !== match.query) {
      deps.menuActiveIndexRef.current = 0;
      deps.setMenuActiveIndex(0);
    }

    const nextMenu: WysiwygMenuState = {
      kind: 'slash',
      query: match.query,
      from: match.from,
      to: match.to,
      anchorTop,
      anchorLeft,
    };
    deps.menuStateRef.current = nextMenu;
    deps.setMenuState(nextMenu);
  } catch {
    // ビュー未初期化時は無視する
  }
}

export interface SlashKeymapDeps {
  menuStateRef: MutableRefObject<WysiwygMenuState | null>;
  menuActiveIndexRef: MutableRefObject<number>;
  filteredInsertItemsRef: MutableRefObject<ResolvedBlockInsertItem[]>;
  dismissedSlashTextRef: MutableRefObject<string | null>;
  setMenuActiveIndex: (index: number) => void;
  closeMenu: () => void;
  executeInsertItem: (itemId: BlockInsertItemId) => void;
}

export function createSlashKeymapPlugin(deps: SlashKeymapDeps) {
  return $prose(() => {
    return new Plugin({
      key: new PluginKey('WYSIWYG_SLASH_KEYMAP'),
      props: {
        handleKeyDown: (_view, event) => {
          const currentMenu = deps.menuStateRef.current;
          if (!currentMenu || currentMenu.kind !== 'slash') {
            return false;
          }

          const items = deps.filteredInsertItemsRef.current;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (items.length > 0) {
              const nextIdx = (deps.menuActiveIndexRef.current + 1) % items.length;
              deps.menuActiveIndexRef.current = nextIdx;
              deps.setMenuActiveIndex(nextIdx);
            }
            return true;
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (items.length > 0) {
              const nextIdx =
                (deps.menuActiveIndexRef.current - 1 + items.length) % items.length;
              deps.menuActiveIndexRef.current = nextIdx;
              deps.setMenuActiveIndex(nextIdx);
            }
            return true;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            deps.dismissedSlashTextRef.current = `/${currentMenu.query}`;
            deps.closeMenu();
            return true;
          }
          if (event.key === 'Enter') {
            if (items.length > 0) {
              event.preventDefault();
              const safeIdx = Math.min(deps.menuActiveIndexRef.current, items.length - 1);
              deps.executeInsertItem(items[safeIdx].id);
              return true;
            }
            deps.closeMenu();
            return false;
          }
          return false;
        },
      },
    });
  });
}

export interface BlockHandleViewDeps {
  mountEl: HTMLElement;
  getStrings: () => WysiwygEditorStrings;
  blockProviderRef: MutableRefObject<BlockProvider | null>;
  blockPlusBtnRef: MutableRefObject<HTMLButtonElement | null>;
  blockDragBtnRef: MutableRefObject<HTMLButtonElement | null>;
  menuStateRef: MutableRefObject<WysiwygMenuState | null>;
  menuActiveIndexRef: MutableRefObject<number>;
  setMenuState: (next: WysiwygMenuState | null) => void;
  setMenuQuery: (next: string) => void;
  setMenuActiveIndex: (idx: number) => void;
  closeMenu: () => void;
}

export function createBlockHandleViewFactory(ctx: Ctx, deps: BlockHandleViewDeps) {
  const strings = deps.getStrings();
  const handleDom = document.createElement('div');
  handleDom.className = 'wysiwyg-block-handle';

  const plusBtn = document.createElement('button');
  plusBtn.type = 'button';
  plusBtn.tabIndex = -1;
  plusBtn.draggable = false;
  plusBtn.className = 'wysiwyg-block-handle-btn wysiwyg-block-plus-btn';
  plusBtn.title = strings.blockAddTitle;
  plusBtn.setAttribute('aria-label', strings.blockAddTitle);
  plusBtn.innerHTML = PLUS_SVG;

  const dragBtn = document.createElement('button');
  dragBtn.type = 'button';
  dragBtn.tabIndex = -1;
  dragBtn.className = 'wysiwyg-block-handle-btn wysiwyg-block-drag-btn';
  dragBtn.title = strings.blockDragTitle;
  dragBtn.setAttribute('aria-label', strings.blockDragTitle);
  dragBtn.innerHTML = GRIP_SVG;

  handleDom.append(plusBtn, dragBtn);
  deps.blockPlusBtnRef.current = plusBtn;
  deps.blockDragBtnRef.current = dragBtn;

  const provider = new BlockProvider({
    ctx,
    content: handleDom,
    root: deps.mountEl,
    getPlacement: () => 'left-start',
    getOffset: () => ({ mainAxis: 8, crossAxis: 0 }),
    getPosition: ({ active }) => {
      const rect = active.el.getBoundingClientRect();
      if (active.node.type.name === 'list_item') {
        return {
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          left: rect.left - 22,
          width: rect.width + 22,
          height: rect.height,
          x: (rect.x ?? rect.left) - 22,
          y: rect.y ?? rect.top,
        };
      }
      return rect;
    },
  });
  deps.blockProviderRef.current = provider;

  let didDrag = false;

  const onHandleDragStart = (): void => {
    didDrag = true;
    deps.closeMenu();
  };
  const onPlusMouseDown = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  const onPlusMouseUp = (event: MouseEvent): void => {
    event.stopPropagation();
  };
  const onPlusDragStart = (event: DragEvent): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  const onPlusClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    const view = ctx.get(editorViewCtx);
    const blockPos = provider.active
      ? provider.active.$pos.pos
      : resolveFallbackBlockPos(view);

    if (
      deps.menuStateRef.current?.kind === 'insert' &&
      deps.menuStateRef.current.blockPos === blockPos
    ) {
      deps.closeMenu();
      return;
    }

    const rect = plusBtn.getBoundingClientRect();
    const nextMenu: WysiwygMenuState = {
      kind: 'insert',
      blockPos,
      anchorTop: rect.bottom + 4,
      anchorLeft: rect.left,
    };
    deps.menuStateRef.current = nextMenu;
    deps.setMenuQuery('');
    deps.menuActiveIndexRef.current = 0;
    deps.setMenuActiveIndex(0);
    deps.setMenuState(nextMenu);
  };
  const onDragMouseDown = (): void => {
    didDrag = false;
  };
  const onDragClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    if (didDrag) {
      didDrag = false;
      return;
    }

    const view = ctx.get(editorViewCtx);
    const blockPos = provider.active
      ? provider.active.$pos.pos
      : resolveFallbackBlockPos(view);

    if (
      deps.menuStateRef.current?.kind === 'actions' &&
      deps.menuStateRef.current.blockPos === blockPos
    ) {
      deps.closeMenu();
      return;
    }

    const rect = dragBtn.getBoundingClientRect();
    const nextMenu: WysiwygMenuState = {
      kind: 'actions',
      blockPos,
      canMoveUp: canMoveBlockUp(view.state.doc, blockPos),
      canMoveDown: canMoveBlockDown(view.state.doc, blockPos),
      anchorTop: rect.bottom + 4,
      anchorLeft: rect.left,
    };
    deps.menuStateRef.current = nextMenu;
    deps.setMenuState(nextMenu);
  };

  handleDom.addEventListener('dragstart', onHandleDragStart);
  plusBtn.addEventListener('mousedown', onPlusMouseDown);
  plusBtn.addEventListener('mouseup', onPlusMouseUp);
  plusBtn.addEventListener('dragstart', onPlusDragStart);
  plusBtn.addEventListener('click', onPlusClick);
  dragBtn.addEventListener('mousedown', onDragMouseDown);
  dragBtn.addEventListener('click', onDragClick);

  provider.update();

  return {
    update: () => {
      provider.update();
    },
    destroy: () => {
      handleDom.removeEventListener('dragstart', onHandleDragStart);
      plusBtn.removeEventListener('mousedown', onPlusMouseDown);
      plusBtn.removeEventListener('mouseup', onPlusMouseUp);
      plusBtn.removeEventListener('dragstart', onPlusDragStart);
      plusBtn.removeEventListener('click', onPlusClick);
      dragBtn.removeEventListener('mousedown', onDragMouseDown);
      dragBtn.removeEventListener('click', onDragClick);
      provider.destroy();
      if (deps.blockProviderRef.current === provider) {
        deps.blockProviderRef.current = null;
      }
      if (deps.blockPlusBtnRef.current === plusBtn) {
        deps.blockPlusBtnRef.current = null;
      }
      if (deps.blockDragBtnRef.current === dragBtn) {
        deps.blockDragBtnRef.current = null;
      }
    },
  };
}

export interface LinkInteractionDeps {
  onOpenLinkEditor: () => void;
  onAfterLinkMutated: () => void;
}

/**
 * Ctrl+K / Cmd+K でリンク編集ポップオーバーを開き、選択テキストへのURL貼り付けを自動でリンク化する。
 */
export function createLinkInteractionPlugin(deps: LinkInteractionDeps) {
  return $prose((ctx) => {
    return new Plugin({
      key: new PluginKey('WYSIWYG_LINK_INTERACTION'),
      props: {
        handleKeyDown: (_view, event) => {
          if (
            !event.isComposing &&
            (event.ctrlKey || event.metaKey) &&
            !event.altKey &&
            !event.shiftKey &&
            event.key.toLowerCase() === 'k'
          ) {
            event.preventDefault();
            deps.onOpenLinkEditor();
            return true;
          }
          return false;
        },
        handlePaste: (view, event) => {
          const { selection } = view.state;
          if (selection.empty) {
            return false;
          }
          const rawText = event.clipboardData?.getData('text/plain') ?? '';
          const url = extractPasteableUrl(rawText);
          if (!url) {
            return false;
          }
          const selectedLabel = view.state.doc.textBetween(
            selection.from,
            selection.to,
            ''
          );
          if (!selectedLabel.trim()) {
            return false;
          }
          event.preventDefault();
          applyLinkRangeUpdate(
            view,
            linkSchema.type(ctx),
            { from: selection.from, to: selection.to },
            selectedLabel,
            url
          );
          deps.onAfterLinkMutated();
          return true;
        },
      },
    });
  });
}

export interface TableInteractionDeps {
  isSlashMenuOpen: () => boolean;
  onAfterTableMutated: () => void;
}

/**
 * 表セル内での純Excel風キーボード操作・セル内改行・脱出を提供する Milkdown プラグイン。
 * - Tab / Shift+Tab: 左右セル移動（最右下Tabで末尾に行追加）
 * - Enter / Shift+Enter: 上下セル移動（最終行Enterで末尾に行追加）
 * - Ctrl+Enter / Alt+Enter: セル内改行 (<br>)
 * - Ctrl+Shift+Enter: 表の直後に新しい段落を追加して脱出
 */
export function createTableInteractionPlugin(deps: TableInteractionDeps) {
  return $prose((ctx) => {
    return new Plugin({
      key: new PluginKey('WYSIWYG_TABLE_INTERACTION'),
      props: {
        handleKeyDown: (view, event) => {
          const tableCtx = resolveTableContextAtSelection(view.state);
          if (event.isComposing || event.keyCode === 229) {
            // 表内で IME 変換確定の Enter が後続の Milkdown tableKeymap (ExitTable) を誤発動させない
            if (tableCtx && event.key === 'Enter') {
              return true;
            }
            return false;
          }
          if (deps.isSlashMenuOpen()) {
            return false;
          }
          if (!tableCtx) {
            return false;
          }

          const isMod = event.ctrlKey || event.metaKey;
          if (event.key === 'Enter') {
            if (isMod && event.shiftKey && !event.altKey) {
              event.preventDefault();
              if (insertParagraphAfterTableAt(ctx, view, tableCtx.tablePos)) {
                deps.onAfterTableMutated();
              }
              return true;
            }
            if ((isMod || event.altKey) && !event.shiftKey) {
              event.preventDefault();
              if (insertCellHardBreak(ctx, view)) {
                deps.onAfterTableMutated();
              }
              return true;
            }
            if (!isMod && !event.altKey) {
              event.preventDefault();
              const dir = event.shiftKey ? -1 : 1;
              if (moveTableCellVertical(ctx, view, dir)) {
                deps.onAfterTableMutated();
              }
              return true;
            }
            return false;
          }

          if (event.key === 'Tab' && !isMod && !event.altKey) {
            event.preventDefault();
            const dir = event.shiftKey ? -1 : 1;
            if (moveTableCellHorizontal(ctx, view, dir)) {
              deps.onAfterTableMutated();
            }
            return true;
          }

          return false;
        },
      },
    });
  });
}

/**
 * 直前ブロックが別種のリストである先頭リスト項目を、前のリスト末尾項目の子リストとしてネストする。
 */
export function sinkListItemIntoPrecedingList(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  itemType: NodeType
): boolean {
  const { $from, $to } = state.selection;
  const range = $from.blockRange(
    $to,
    (node) => node.childCount > 0 && node.firstChild?.type === itemType
  );
  if (!range || range.startIndex !== 0) {
    return false;
  }

  const listDepth = range.depth;
  if (listDepth < 1) {
    return false;
  }

  const listIndex = range.$from.index(listDepth - 1);
  if (listIndex === 0) {
    return false;
  }

  const listParent = range.$from.node(listDepth - 1);
  const prevBlock = listParent.child(listIndex - 1);
  if (
    prevBlock.type.name !== 'bullet_list' &&
    prevBlock.type.name !== 'ordered_list'
  ) {
    return false;
  }

  const prevLastItem = prevBlock.lastChild;
  if (!prevLastItem || prevLastItem.type !== itemType) {
    return false;
  }

  const curListPos = range.$from.before(listDepth);
  const curListEnd = range.$from.after(listDepth);
  const prevLastItemEnd = curListPos - 2;
  if (
    prevLastItemEnd < 0 ||
    state.doc.resolve(prevLastItemEnd).parent !== prevLastItem
  ) {
    return false;
  }

  const movedItems: ProseNode[] = [];
  for (let i = range.startIndex; i < range.endIndex; i += 1) {
    movedItems.push(range.parent.child(i));
  }
  if (movedItems.length === 0) {
    return false;
  }
  if (!dispatch) {
    return true;
  }

  const anchorRel = state.selection.anchor - range.start;
  const headRel = state.selection.head - range.start;
  const tr = state.tr;

  if (range.endIndex === range.parent.childCount) {
    tr.delete(curListPos, curListEnd);
  } else {
    tr.delete(range.start, range.end);
  }

  let newFirstItemStart: number;
  if (
    prevLastItem.lastChild?.type === range.parent.type &&
    prevLastItemEnd - 1 >= 0 &&
    tr.doc.resolve(prevLastItemEnd - 1).parent === prevLastItem.lastChild
  ) {
    const insertPos = prevLastItemEnd - 1;
    tr.insert(insertPos, Fragment.from(movedItems));
    newFirstItemStart = insertPos;
  } else {
    const insertPos = prevLastItemEnd;
    const wrapped = range.parent.type.create(range.parent.attrs, movedItems);
    tr.insert(insertPos, wrapped);
    newFirstItemStart = insertPos + 1;
  }

  const nextAnchor = newFirstItemStart + anchorRel;
  const nextHead = newFirstItemStart + headRel;
  try {
    const $a = tr.doc.resolve(nextAnchor);
    const $h = tr.doc.resolve(nextHead);
    if ($a.parent.inlineContent && $h.parent.inlineContent) {
      tr.setSelection(TextSelection.create(tr.doc, nextAnchor, nextHead));
    } else {
      tr.setSelection(
        TextSelection.near(
          tr.doc.resolve(Math.min(newFirstItemStart + 1, tr.doc.content.size))
        )
      );
    }
  } catch {
    tr.setSelection(
      TextSelection.near(
        tr.doc.resolve(Math.min(newFirstItemStart + 1, tr.doc.content.size))
      )
    );
  }

  dispatch(tr.scrollIntoView());
  return true;
}

export interface TabAndListInteractionDeps {
  isSlashMenuOpen: () => boolean;
  getTabSize: () => number;
  onClearFormatting: () => void;
  onAfterMutated: () => void;
}

/**
 * テーブル外での Tab / Shift+Tab によるフォーカス飛びを防ぎ、
 * リストのネスト/解除（異種リスト間を含む）・コードブロックのインデント・Ctrl+\ 書式クリアを制御する。
 */
export function createTabAndListInteractionPlugin(deps: TabAndListInteractionDeps) {
  return $prose((ctx) => {
    return new Plugin({
      key: new PluginKey('WYSIWYG_TAB_AND_LIST_INTERACTION'),
      props: {
        handleKeyDown: (view, event) => {
          if (event.isComposing || event.keyCode === 229) {
            return false;
          }

          if (
            (event.ctrlKey || event.metaKey) &&
            !event.altKey &&
            !event.shiftKey &&
            (event.key === '\\' || event.code === 'Backslash')
          ) {
            event.preventDefault();
            deps.onClearFormatting();
            return true;
          }

          if (
            event.key === 'Tab' &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            if (isInTable(view.state)) {
              return false;
            }
            event.preventDefault();
            if (deps.isSlashMenuOpen()) {
              return true;
            }

            const { $from, $to } = view.state.selection;
            const listItemType = listItemSchema.type(ctx);
            let inListItem = false;
            for (let d = $from.depth; d > 0; d -= 1) {
              const name = $from.node(d).type.name;
              if (
                name === 'table_cell' ||
                name === 'table_header' ||
                name === 'footnote_definition'
              ) {
                break;
              }
              if (name === 'list_item') {
                inListItem = true;
                break;
              }
            }

            if (inListItem) {
              const changed = event.shiftKey
                ? liftListItem(listItemType)(view.state, view.dispatch)
                : sinkListItem(listItemType)(view.state, view.dispatch) ||
                  sinkListItemIntoPrecedingList(
                    view.state,
                    view.dispatch,
                    listItemType
                  );
              if (changed) {
                deps.onAfterMutated();
              }
              return true;
            }

            const codeBlockType = codeBlockSchema.type(ctx);
            if ($from.parent.type === codeBlockType && $from.sameParent($to)) {
              const blockStart = $from.start();
              const blockEnd = $from.end();
              const currentText = $from.parent.textContent;
              const result = computeTabIndentEdit(
                currentText,
                $from.parentOffset,
                $to.parentOffset,
                deps.getTabSize(),
                event.shiftKey
              );
              if (result.nextValue !== currentText) {
                let tr = view.state.tr;
                if (result.nextValue.length === 0) {
                  tr = tr.delete(blockStart, blockEnd);
                } else {
                  tr = tr.replaceWith(
                    blockStart,
                    blockEnd,
                    view.state.schema.text(result.nextValue)
                  );
                }
                tr = tr.setSelection(
                  TextSelection.create(
                    tr.doc,
                    blockStart + result.nextStart,
                    blockStart + result.nextEnd
                  )
                );
                view.dispatch(tr.scrollIntoView());
                deps.onAfterMutated();
              }
              return true;
            }

            if (event.shiftKey) {
              const blockquoteType = blockquoteSchema.type(ctx);
              let inBlockquote = false;
              for (let d = $from.depth; d > 0; d -= 1) {
                const name = $from.node(d).type.name;
                if (
                  name === 'table_cell' ||
                  name === 'table_header' ||
                  name === 'footnote_definition'
                ) {
                  break;
                }
                if ($from.node(d).type === blockquoteType) {
                  inBlockquote = true;
                  break;
                }
              }
              if (inBlockquote && lift(view.state, view.dispatch)) {
                deps.onAfterMutated();
              }
            }

            return true;
          }

          return false;
        },
      },
    });
  });
}
