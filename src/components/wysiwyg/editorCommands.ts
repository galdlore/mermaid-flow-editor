import type { MouseEvent as ReactMouseEvent, MutableRefObject } from 'react';
import { Editor, editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import {
  blockquoteSchema,
  bulletListSchema,
  codeBlockSchema,
  createCodeBlockCommand,
  hardbreakSchema,
  headingSchema,
  hrSchema,
  imageSchema,
  insertImageCommand,
  linkSchema,
  listItemSchema,
  orderedListSchema,
  paragraphSchema,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleStrongCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInOrderedListCommand,
} from '@milkdown/kit/preset/commonmark';
import {
  footnoteDefinitionSchema,
  footnoteReferenceSchema,
  insertTableCommand,
  toggleStrikethroughCommand,
} from '@milkdown/kit/preset/gfm';
import { lift, setBlockType, splitBlock, toggleMark, wrapIn } from '@milkdown/kit/prose/commands';
import { Fragment, type Node as ProseNode, type NodeType } from '@milkdown/kit/prose/model';
import { liftListItem } from '@milkdown/kit/prose/schema-list';
import { type EditorState, TextSelection } from '@milkdown/kit/prose/state';
import { isInTable } from '@milkdown/kit/prose/tables';
import type { EditorView } from '@milkdown/kit/prose/view';
import { callCommand } from '@milkdown/kit/utils';
import { normalizeCodeLanguage, type HeadingLevel } from '../../utils/codeLanguages';
import type { ExtendedMarkdownInsertKind } from '../../utils/markdownOutline';
import { sanitizeFootnoteLabel } from '../../utils/markdownFootnotes';
import type { SearchOptions } from '../../utils/searchReplace';
import {
  detailsContainerSchema,
  detailsSummarySchema,
  highlightSchema,
  mathBlockSchema,
  mathInlineSchema,
  subscriptSchema,
  superscriptSchema,
  tocBlockSchema,
} from './extendedMarkdown';
import {
  jumpWysiwygSearchMatch,
  replaceActiveWysiwygMatch,
  replaceAllWysiwygMatches,
  syncWysiwygSearch,
  type WysiwygSearchSummary,
} from './searchPlugin';
import {
  ensureParagraphAfterTrailingTable,
  insertCellHardBreak,
} from './tableActions';
import type { WysiwygEditorHandle } from './types';

export interface CreateWysiwygHandleDeps {
  editorRef: MutableRefObject<Editor | null>;
  readyRef: MutableRefObject<boolean>;
  runWithFocus: (fn: (editor: Editor) => void) => void;
  onOpenLinkEditor: () => void;
  flushCurrentMarkdown: () => void;
  pendingSearchRef: MutableRefObject<{
    query: string;
    options: SearchOptions;
    activeIndex?: number;
  } | null>;
}

interface EnclosingListContext {
  itemDepth: number;
  itemPos: number;
  itemNode: ProseNode;
  listDepth: number;
  listPos: number;
  listNode: ProseNode;
  isNested: boolean;
}

const CONTAINER_BOUNDARY_NAMES = new Set([
  'table_cell',
  'table_header',
  'footnote_definition',
  'details_container',
  'details_summary',
]);

function findEnclosingListContext(
  state: EditorState,
  listItemType: NodeType
): EnclosingListContext | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d -= 1) {
    const node = $from.node(d);
    if (CONTAINER_BOUNDARY_NAMES.has(node.type.name)) {
      break;
    }
    if (node.type === listItemType) {
      const listDepth = d - 1;
      if (listDepth < 1) {
        return null;
      }
      const listNode = $from.node(listDepth);
      if (
        listNode.type.name !== 'bullet_list' &&
        listNode.type.name !== 'ordered_list'
      ) {
        return null;
      }
      let isNested = false;
      for (let ad = listDepth - 1; ad > 0; ad -= 1) {
        const ancestor = $from.node(ad);
        if (CONTAINER_BOUNDARY_NAMES.has(ancestor.type.name)) {
          break;
        }
        if (ancestor.type === listItemType) {
          isNested = true;
          break;
        }
      }
      return {
        itemDepth: d,
        itemPos: $from.before(d),
        itemNode: node,
        listDepth,
        listPos: $from.before(listDepth),
        listNode,
        isNested,
      };
    }
  }
  return null;
}

function collectSelectedListItems(
  state: EditorState,
  listItemType: NodeType
): Array<{ pos: number; node: ProseNode }> {
  const { selection } = state;
  if (selection.empty) {
    const ctx = findEnclosingListContext(state, listItemType);
    return ctx ? [{ pos: ctx.itemPos, node: ctx.itemNode }] : [];
  }

  const listCtx = findEnclosingListContext(state, listItemType);
  if (!listCtx) {
    return [];
  }

  const items: Array<{ pos: number; node: ProseNode }> = [];
  const { from, to } = selection;
  let childPos = listCtx.listPos + 1;
  for (let i = 0; i < listCtx.listNode.childCount; i += 1) {
    const child = listCtx.listNode.child(i);
    const childEnd = childPos + child.nodeSize;
    if (child.type === listItemType && childEnd > from && childPos < to) {
      items.push({ pos: childPos, node: child });
    }
    childPos = childEnd;
  }
  if (items.length === 0) {
    items.push({ pos: listCtx.itemPos, node: listCtx.itemNode });
  }
  return items;
}

function ensureParagraphForList(ctx: Ctx, view: EditorView): void {
  const headingType = headingSchema.type(ctx);
  const codeBlockType = codeBlockSchema.type(ctx);
  const paragraphType = paragraphSchema.type(ctx);
  const { from, to, $from } = view.state.selection;
  let needsParagraph =
    $from.parent.type === headingType || $from.parent.type === codeBlockType;

  if (!needsParagraph && from !== to) {
    view.state.doc.nodesBetween(from, to, (node) => {
      if (node.type === headingType || node.type === codeBlockType) {
        needsParagraph = true;
        return false;
      }
      return true;
    });
  }

  if (needsParagraph) {
    setBlockType(paragraphType)(view.state, view.dispatch);
  }
}

function convertEnclosingListType(
  ctx: Ctx,
  view: EditorView,
  targetListType: NodeType
): boolean {
  const itemType = listItemSchema.type(ctx);
  const listCtx = findEnclosingListContext(view.state, itemType);
  if (!listCtx || listCtx.listNode.type === targetListType) {
    return false;
  }

  const isOrdered = targetListType.name === 'ordered_list';
  const { $from, $to } = view.state.selection;
  const listStart = listCtx.listPos + 1;
  const listEnd = listCtx.listPos + listCtx.listNode.nodeSize - 1;
  const selectionInsideList = $from.pos >= listStart && $to.pos <= listEnd;
  const startIdx = selectionInsideList ? $from.index(listCtx.listDepth) : 0;
  const endIdx = selectionInsideList
    ? $to.index(listCtx.listDepth)
    : listCtx.listNode.childCount - 1;
  const coversAllItems =
    startIdx === 0 && endIdx === listCtx.listNode.childCount - 1;

  if (coversAllItems || listCtx.isNested) {
    const targetAttrs = isOrdered
      ? { order: 1, spread: listCtx.listNode.attrs.spread }
      : { spread: listCtx.listNode.attrs.spread };
    let tr = view.state.tr.setNodeMarkup(
      listCtx.listPos,
      targetListType,
      targetAttrs
    );
    let childPos = listCtx.listPos + 1;
    for (let i = 0; i < listCtx.listNode.childCount; i += 1) {
      const child = listCtx.listNode.child(i);
      if (child.type === itemType) {
        tr = tr.setNodeMarkup(childPos, undefined, {
          ...child.attrs,
          checked: null,
          listType: isOrdered ? 'ordered' : 'bullet',
          label: isOrdered ? `${i + 1}.` : '•',
        });
      }
      childPos += child.nodeSize;
    }
    view.dispatch(tr.scrollIntoView());
    return true;
  }

  if (!liftListItem(itemType)(view.state, view.dispatch)) {
    return false;
  }
  if (!wrapIn(targetListType)(view.state, view.dispatch)) {
    return false;
  }
  const wrappedItems = collectSelectedListItems(view.state, itemType);
  if (wrappedItems.length > 0) {
    let tr = view.state.tr;
    wrappedItems.forEach((item, idx) => {
      tr = tr.setNodeMarkup(item.pos, undefined, {
        ...item.node.attrs,
        checked: null,
        listType: isOrdered ? 'ordered' : 'bullet',
        label: isOrdered ? `${idx + 1}.` : '•',
      });
    });
    view.dispatch(tr.scrollIntoView());
  }
  return true;
}

/**
 * 選択範囲または現在ブロックのインラインマーク・ブロック書式を解除して標準の段落へ戻す。
 */
export function clearWysiwygFormatting(ctx: Ctx, view: EditorView): void {
  const paragraphType = paragraphSchema.type(ctx);
  const itemType = listItemSchema.type(ctx);
  const blockquoteType = blockquoteSchema.type(ctx);

  const { selection } = view.state;
  if (selection instanceof TextSelection) {
    const markFrom = selection.empty ? selection.$from.start() : selection.from;
    const markTo = selection.empty ? selection.$from.end() : selection.to;
    let tr = view.state.tr;
    if (markTo > markFrom) {
      tr = tr.removeMark(markFrom, markTo);
    }
    tr = tr.setStoredMarks([]);
    view.dispatch(tr);
  }

  setBlockType(paragraphType)(view.state, view.dispatch);

  for (let i = 0; i < 12; i += 1) {
    const { $from } = view.state.selection;
    let containerType: 'list_item' | 'blockquote' | null = null;
    for (let d = $from.depth; d > 0; d -= 1) {
      const node = $from.node(d);
      if (CONTAINER_BOUNDARY_NAMES.has(node.type.name)) {
        break;
      }
      if (node.type === itemType) {
        containerType = 'list_item';
        break;
      }
      if (node.type === blockquoteType) {
        containerType = 'blockquote';
        break;
      }
    }
    if (!containerType) {
      break;
    }
    const lifted =
      containerType === 'list_item'
        ? liftListItem(itemType)(view.state, view.dispatch)
        : lift(view.state, view.dispatch);
    if (!lifted) {
      break;
    }
  }

  setBlockType(paragraphType)(view.state, view.dispatch);
  view.dispatch(view.state.tr.setStoredMarks([]).scrollIntoView());
}

export function createWysiwygImperativeHandle({
  editorRef,
  readyRef,
  runWithFocus,
  onOpenLinkEditor,
  flushCurrentMarkdown,
  pendingSearchRef,
}: CreateWysiwygHandleDeps): WysiwygEditorHandle {
  return {
    focus() {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return;
      }
      editor.action((ctx) => {
        ctx.get(editorViewCtx).focus();
      });
    },

    applyHeading(level: HeadingLevel) {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const headingType = headingSchema.type(ctx);
          const paragraphType = paragraphSchema.type(ctx);
          const itemType = listItemSchema.type(ctx);
          const { $from } = view.state.selection;
          if ($from.parent.type === headingType && $from.parent.attrs.level === level) {
            setBlockType(paragraphType)(view.state, view.dispatch);
            return;
          }
          for (let i = 0; i < 10; i += 1) {
            if (!findEnclosingListContext(view.state, itemType)) {
              break;
            }
            if (!liftListItem(itemType)(view.state, view.dispatch)) {
              break;
            }
          }
          setBlockType(headingType, { level })(view.state, view.dispatch);
        });
      });
    },

    applyBold() {
      runWithFocus((editor) => {
        editor.action(callCommand(toggleStrongCommand.key));
      });
    },

    applyItalic() {
      runWithFocus((editor) => {
        editor.action(callCommand(toggleEmphasisCommand.key));
      });
    },

    applyStrike() {
      runWithFocus((editor) => {
        editor.action(callCommand(toggleStrikethroughCommand.key));
      });
    },

    applyInlineCode() {
      runWithFocus((editor) => {
        editor.action(callCommand(toggleInlineCodeCommand.key));
      });
    },

    clearFormatting() {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          clearWysiwygFormatting(ctx, ctx.get(editorViewCtx));
        });
      });
    },

    applyLink(_placeholder: string) {
      onOpenLinkEditor();
    },

    insertImage(src: string, alt: string) {
      const cleanSrc = src.trim();
      if (!cleanSrc) {
        return;
      }
      runWithFocus((editor) => {
        editor.action(
          callCommand(insertImageCommand.key, {
            src: cleanSrc,
            alt: alt.trim(),
            title: '',
          })
        );
      });
    },

    getSelectedText() {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return '';
      }
      let selected = '';
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { from, to } = view.state.selection;
        if (from !== to) {
          selected = view.state.doc.textBetween(from, to, ' ').trim();
        }
      });
      return selected;
    },

    insertLink(label: string, href: string) {
      const cleanHref = href.trim();
      if (!cleanHref) {
        return;
      }
      const textLabel = label.trim() || cleanHref;
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const linkType = linkSchema.type(ctx);
          const mark = linkType.create({ href: cleanHref });
          const textNode = view.state.schema.text(textLabel, [mark]);
          const tr = view.state.tr
            .replaceSelectionWith(textNode, false)
            .removeStoredMark(linkType)
            .scrollIntoView();
          view.dispatch(tr);
        });
      });
    },

    applyBulletList() {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          ensureParagraphForList(ctx, view);
          const itemType = listItemSchema.type(ctx);
          const bulletType = bulletListSchema.type(ctx);
          const listCtx = findEnclosingListContext(view.state, itemType);
          if (listCtx) {
            if (listCtx.listNode.type === bulletType) {
              const selectedItems = collectSelectedListItems(view.state, itemType);
              const hasTask = selectedItems.some(
                (item) => item.node.attrs.checked != null
              );
              if (hasTask) {
                let tr = view.state.tr;
                for (const item of selectedItems) {
                  tr = tr.setNodeMarkup(item.pos, undefined, {
                    ...item.node.attrs,
                    checked: null,
                    listType: 'bullet',
                    label: '•',
                  });
                }
                view.dispatch(tr.scrollIntoView());
              } else {
                liftListItem(itemType)(view.state, view.dispatch);
              }
              return;
            }
            convertEnclosingListType(ctx, view, bulletType);
            return;
          }
          callCommand(wrapInBulletListCommand.key)(ctx);
        });
      });
    },

    applyOrderedList() {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          ensureParagraphForList(ctx, view);
          const itemType = listItemSchema.type(ctx);
          const orderedType = orderedListSchema.type(ctx);
          const listCtx = findEnclosingListContext(view.state, itemType);
          if (listCtx) {
            if (listCtx.listNode.type === orderedType) {
              liftListItem(itemType)(view.state, view.dispatch);
              return;
            }
            convertEnclosingListType(ctx, view, orderedType);
            return;
          }
          callCommand(wrapInOrderedListCommand.key)(ctx);
        });
      });
    },

    applyTaskList() {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          ensureParagraphForList(ctx, view);
          const itemType = listItemSchema.type(ctx);
          const bulletType = bulletListSchema.type(ctx);
          const listCtx = findEnclosingListContext(view.state, itemType);
          if (listCtx && listCtx.listNode.type !== bulletType) {
            convertEnclosingListType(ctx, view, bulletType);
          } else if (!listCtx) {
            callCommand(wrapInBulletListCommand.key)(ctx);
          }

          const selectedItems = collectSelectedListItems(view.state, itemType);
          if (selectedItems.length > 0) {
            const hasUncheckedTaskAttr = selectedItems.some(
              (item) => item.node.attrs.checked == null
            );
            const nextChecked = hasUncheckedTaskAttr ? false : null;
            let tr = view.state.tr;
            for (const item of selectedItems) {
              tr = tr.setNodeMarkup(item.pos, undefined, {
                ...item.node.attrs,
                checked: nextChecked,
              });
            }
            view.dispatch(tr.scrollIntoView());
          }
        });
      });
    },

    applyQuote() {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const blockquoteType = blockquoteSchema.type(ctx);
          const { $from } = view.state.selection;
          let directBlockquote = false;
          for (let d = $from.depth - 1; d > 0; d -= 1) {
            const node = $from.node(d);
            if (
              node.type.name === 'list_item' ||
              CONTAINER_BOUNDARY_NAMES.has(node.type.name)
            ) {
              break;
            }
            if (node.type === blockquoteType) {
              directBlockquote = true;
              break;
            }
          }
          if (directBlockquote) {
            lift(view.state, view.dispatch);
            return;
          }
          callCommand(wrapInBlockquoteCommand.key)(ctx);
        });
      });
    },

    applyCodeBlock(language?: string) {
      const normalized = normalizeCodeLanguage(language ?? '');
      runWithFocus((editor) => {
        if (!normalized) {
          editor.action(callCommand(createCodeBlockCommand.key));
          return;
        }
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const cbType = codeBlockSchema.type(ctx);
          const applied = setBlockType(cbType, { language: normalized })(
            view.state,
            view.dispatch
          );
          if (!applied) {
            const node = cbType.create({ language: normalized });
            view.dispatch(view.state.tr.replaceSelectionWith(node).scrollIntoView());
          }
        });
      });
    },

    insertFootnote(rawLabel: string, noteText: string) {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const refType = footnoteReferenceSchema.type(ctx);
          const defType = footnoteDefinitionSchema.type(ctx);
          const paragraphType = paragraphSchema.type(ctx);

          let maxNumeric = 0;
          const existingDefLabels = new Set<string>();
          view.state.doc.descendants((node) => {
            if (node.type === refType || node.type === defType) {
              const raw = String(node.attrs.label ?? '');
              const num = Number(raw);
              if (Number.isInteger(num) && num > maxNumeric) {
                maxNumeric = num;
              }
              if (node.type === defType && raw) {
                existingDefLabels.add(raw);
              }
            }
            return true;
          });

          const label = sanitizeFootnoteLabel(rawLabel) || String(maxNumeric + 1);
          const insertPos = view.state.selection.to;
          const refNode = refType.create({ label });
          let tr = view.state.tr.insert(insertPos, refNode);

          if (!existingDefLabels.has(label)) {
            const cleanNote = noteText.replace(/\r?\n/g, ' ').trim();
            const paraContent = cleanNote ? view.state.schema.text(cleanNote) : undefined;
            const defNode = defType.create(
              { label },
              paragraphType.create(null, paraContent)
            );
            tr = tr.insert(tr.doc.content.size, defNode);
          }

          const afterRefPos = Math.min(insertPos + refNode.nodeSize, tr.doc.content.size);
          tr = tr.setSelection(TextSelection.near(tr.doc.resolve(afterRefPos)));
          view.dispatch(tr.scrollIntoView());
        });
      });
    },

    insertLineBreak() {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const codeBlockType = codeBlockSchema.type(ctx);
          const headingType = headingSchema.type(ctx);
          const { $from } = view.state.selection;

          if ($from.parent.type === codeBlockType) {
            view.dispatch(view.state.tr.insertText('\n').scrollIntoView());
            return;
          }

          if ($from.parent.type === headingType) {
            splitBlock(view.state, view.dispatch);
            return;
          }

          if (isInTable(view.state)) {
            insertCellHardBreak(ctx, view);
            return;
          }

          const hardbreakNode = hardbreakSchema.type(ctx).create();
          view.dispatch(
            view.state.tr
              .setMeta('hardbreak', true)
              .replaceSelectionWith(hardbreakNode, false)
              .scrollIntoView()
          );
        });
      });
    },

    insertHorizontalRule() {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const hrType = hrSchema.type(ctx);
          const paragraphType = paragraphSchema.type(ctx);
          const nodes = Fragment.from([hrType.create(), paragraphType.create()]);
          const { selection, doc } = view.state;
          const { $from } = selection;

          if (
            $from.depth === 1 &&
            $from.parent.type === paragraphType &&
            $from.parent.content.size === 0
          ) {
            const start = $from.before(1);
            const end = $from.after(1);
            const tr = view.state.tr.replaceWith(start, end, nodes);
            tr.setSelection(TextSelection.create(tr.doc, start + 2));
            view.dispatch(tr.scrollIntoView());
            return;
          }

          const insertPos =
            $from.depth >= 1 ? $from.after(1) : Math.min(selection.to, doc.content.size);
          const tr = view.state.tr.insert(insertPos, nodes);
          tr.setSelection(TextSelection.create(tr.doc, insertPos + 2));
          view.dispatch(tr.scrollIntoView());
        });
      });
    },

    insertTable(rows: number, cols: number) {
      const safeRows = Math.max(1, Math.min(20, rows));
      const safeCols = Math.max(1, Math.min(12, cols));
      runWithFocus((editor) => {
        editor.action(callCommand(insertTableCommand.key, { row: safeRows + 1, col: safeCols }));
        editor.action((ctx) => {
          ensureParagraphAfterTrailingTable(ctx, ctx.get(editorViewCtx));
        });
      });
    },

    insertMermaidBlock(code: string) {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const cbType = codeBlockSchema.type(ctx);
          const textNode = code ? view.state.schema.text(code) : undefined;
          const blockNode = cbType.create({ language: 'mermaid' }, textNode);
          view.dispatch(view.state.tr.replaceSelectionWith(blockNode).scrollIntoView());
        });
      });
    },

    insertText(text: string) {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          view.dispatch(view.state.tr.insertText(text));
        });
      });
    },

    applyExtendedInline(
      kind: 'inlineMath' | 'highlight' | 'superscript' | 'subscript',
      placeholder: string
    ) {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const { from, to } = view.state.selection;

          if (kind === 'inlineMath') {
            const selected =
              from !== to ? view.state.doc.textBetween(from, to, ' ').trim() : '';
            const formula = selected || placeholder;
            const mathNode = mathInlineSchema.type(ctx).create({ value: formula });
            const tr = view.state.tr.replaceSelectionWith(mathNode, false);
            const afterPos = Math.min(from + mathNode.nodeSize, tr.doc.content.size);
            tr.setSelection(TextSelection.near(tr.doc.resolve(afterPos)));
            view.dispatch(tr.scrollIntoView());
            return;
          }

          const markType =
            kind === 'highlight'
              ? highlightSchema.type(ctx)
              : kind === 'superscript'
                ? superscriptSchema.type(ctx)
                : subscriptSchema.type(ctx);

          if (from !== to) {
            toggleMark(markType)(view.state, view.dispatch);
            return;
          }

          const text = placeholder || kind;
          const textNode = view.state.schema.text(text, [markType.create()]);
          let tr = view.state.tr.replaceSelectionWith(textNode, false);
          const insertedEnd = Math.min(from + text.length, tr.doc.content.size);
          tr = tr.setSelection(TextSelection.create(tr.doc, from, insertedEnd));
          view.dispatch(tr.scrollIntoView());
        });
      });
    },

    insertExtendedBlock(
      kind: ExtendedMarkdownInsertKind,
      alertPlaceholder: string,
      detailsSummary: string,
      detailsBody: string
    ) {
      const alertTypeMap: Partial<Record<ExtendedMarkdownInsertKind, string>> = {
        alertNote: 'NOTE',
        alertTip: 'TIP',
        alertImportant: 'IMPORTANT',
        alertWarning: 'WARNING',
        alertCaution: 'CAUTION',
      };
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const { state } = view;
          const schema = state.schema;
          const paragraphType = paragraphSchema.type(ctx);
          const blockquoteType = blockquoteSchema.type(ctx);

          let insertedNodes: ProseNode[] = [];
          const alertType = alertTypeMap[kind];
          if (alertType) {
            insertedNodes = [
              blockquoteType.create(null, [
                paragraphType.create(null, schema.text(`[!${alertType}]`)),
                paragraphType.create(null, schema.text(alertPlaceholder)),
              ]),
            ];
          } else if (kind === 'details') {
            insertedNodes = [
              detailsContainerSchema.type(ctx).create({ open: false }, [
                detailsSummarySchema
                  .type(ctx)
                  .create(null, detailsSummary ? schema.text(detailsSummary) : undefined),
                paragraphType.create(
                  null,
                  detailsBody ? schema.text(detailsBody) : undefined
                ),
              ]),
            ];
          } else if (kind === 'blockMath') {
            insertedNodes = [
              mathBlockSchema.type(ctx).create({ value: 'E = mc^2' }),
              paragraphType.create(),
            ];
          } else if (kind === 'toc') {
            insertedNodes = [tocBlockSchema.type(ctx).create(), paragraphType.create()];
          }

          if (insertedNodes.length === 0) {
            return;
          }

          const fragment = Fragment.from(insertedNodes);
          const { $from } = state.selection;
          let tr = state.tr;

          if (
            $from.depth === 1 &&
            $from.parent.type === paragraphType &&
            $from.parent.content.size === 0
          ) {
            const start = $from.before(1);
            const end = $from.after(1);
            tr = tr.replaceWith(start, end, fragment);
            const cursorTarget = Math.min(start + fragment.size, tr.doc.content.size);
            tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursorTarget), -1));
          } else {
            const insertPos =
              $from.depth >= 1
                ? $from.after(1)
                : Math.min(state.selection.to, state.doc.content.size);
            tr = tr.insert(insertPos, fragment);
            const cursorTarget = Math.min(insertPos + fragment.size, tr.doc.content.size);
            tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursorTarget), -1));
          }

          view.dispatch(tr.scrollIntoView());
        });
      });
    },

    syncSearch(query: string, options: SearchOptions, activeIndex?: number): WysiwygSearchSummary {
      pendingSearchRef.current = query ? { query, options, activeIndex } : null;
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return { count: 0, activeIndex: -1, truncated: false };
      }
      return syncWysiwygSearch(editor, query, options, activeIndex);
    },

    jumpToSearchMatch(index: number): WysiwygSearchSummary {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return { count: 0, activeIndex: -1, truncated: false };
      }
      return jumpWysiwygSearchMatch(editor, index);
    },

    replaceSearchMatch(replacement: string): boolean {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return false;
      }
      const replaced = replaceActiveWysiwygMatch(editor, replacement);
      if (replaced) {
        flushCurrentMarkdown();
      }
      return replaced;
    },

    replaceAllSearchMatches(replacement: string): number {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return 0;
      }
      const count = replaceAllWysiwygMatches(editor, replacement);
      if (count > 0) {
        flushCurrentMarkdown();
      }
      return count;
    },

    scrollToHeading(headingIndex: number): void {
      const editor = editorRef.current;
      if (!editor || !readyRef.current || headingIndex < 0) {
        return;
      }
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const headingEls = view.dom.querySelectorAll('h1, h2, h3, h4, h5, h6');
        const target = headingEls[headingIndex] as HTMLElement | undefined;
        if (!target) {
          return;
        }
        target.scrollIntoView?.({ block: 'start' });
        try {
          const domPos = view.posAtDOM(target, 0);
          const $pos = view.state.doc.resolve(domPos);
          view.dispatch(view.state.tr.setSelection(TextSelection.near($pos)));
          view.focus();
        } catch {
          // DOMとProseMirror位置解決が一致しない場合はスクロールのみ維持する
        }
      });
    },
  };
}

export function toggleTaskListItemAtDom(editor: Editor, taskLi: HTMLElement): void {
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    try {
      const pos = view.posAtDOM(taskLi, 0);
      const $pos = view.state.doc.resolve(pos);
      const itemType = listItemSchema.type(ctx);
      for (let d = $pos.depth; d >= 0; d -= 1) {
        if ($pos.node(d).type === itemType) {
          const itemPos = $pos.before(d);
          const itemNode = $pos.node(d);
          view.dispatch(
            view.state.tr.setNodeMarkup(itemPos, undefined, {
              ...itemNode.attrs,
              checked: !itemNode.attrs.checked,
            })
          );
          break;
        }
      }
    } catch {
      // 位置解決失敗時は無視する
    }
  });
}

export function handleWysiwygContainerClick(
  event: ReactMouseEvent<HTMLDivElement>,
  editor: Editor | null,
  ready: boolean,
  onOpenMarkdownLink: ((href: string) => void) | undefined,
  flushCurrentMarkdown: () => void,
  onClickLink?: (anchorEl: HTMLAnchorElement, href: string) => void
): void {
  const target = event.target as HTMLElement | null;
  const footnoteSup = target?.closest('sup[data-type="footnote_reference"]') as HTMLElement | null;
  if (footnoteSup) {
    event.preventDefault();
    const label = footnoteSup.dataset.label;
    if (label) {
      const container = footnoteSup.closest('.ProseMirror');
      const defs = container?.querySelectorAll('dl[data-type="footnote_definition"]');
      defs?.forEach((el) => {
        if ((el as HTMLElement).dataset.label === label && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ block: 'nearest' });
        }
      });
    }
    return;
  }

  const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
  if (anchor) {
    const rawHref = anchor.getAttribute('href') ?? '';
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      if (rawHref.trim()) {
        event.stopPropagation();
        if (onOpenMarkdownLink) {
          onOpenMarkdownLink(rawHref);
        } else if (/^https?:\/\//i.test(rawHref.trim())) {
          window.open(rawHref.trim(), '_blank', 'noopener,noreferrer');
        }
      }
      return;
    }
    onClickLink?.(anchor, rawHref);
    return;
  }

  const taskLi = target?.closest('li[data-item-type="task"]') as HTMLElement | null;
  if (taskLi && editor && ready) {
    const rect = taskLi.getBoundingClientRect();
    // 左端のチェックボックス描画領域がクリックされたときだけトグルする
    if (event.clientX - rect.left <= 28) {
      event.preventDefault();
      toggleTaskListItemAtDom(editor, taskLi);
      flushCurrentMarkdown();
      return;
    }
  }

  if (event.defaultPrevented || event.button !== 0 || !editor || !ready) {
    return;
  }
  if (typeof window !== 'undefined' && window.getSelection()?.isCollapsed === false) {
    return;
  }
  if (
    target?.closest(
      'button, input, textarea, select, a, summary, .wysiwyg-table-controls, .wysiwyg-block-handle, .wysiwyg-block-menu, .wysiwyg-link-popover'
    )
  ) {
    return;
  }

  let appended = false;
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    if (target && view.dom.contains(target) && target !== view.dom) {
      return;
    }
    const lastBlockEl = view.dom.lastElementChild as HTMLElement | null;
    const lastChild = view.state.doc.lastChild;
    if (!lastBlockEl || !lastChild) {
      return;
    }
    const lastBlockRect = lastBlockEl.getBoundingClientRect();
    if (lastBlockRect.height <= 0 || event.clientY <= lastBlockRect.bottom) {
      return;
    }
    if (lastChild.type.name !== 'paragraph') {
      const paragraph = paragraphSchema.type(ctx).createAndFill();
      if (!paragraph) {
        return;
      }
      const endPos = view.state.doc.content.size;
      const tr = view.state.tr.insert(endPos, paragraph);
      tr.setSelection(TextSelection.create(tr.doc, endPos + 1));
      view.dispatch(tr.scrollIntoView());
      view.focus();
      appended = true;
    } else if (target && !view.dom.contains(target)) {
      const tr = view.state.tr.setSelection(TextSelection.atEnd(view.state.doc));
      view.dispatch(tr.scrollIntoView());
      view.focus();
    }
  });
  if (appended) {
    flushCurrentMarkdown();
  }
}
