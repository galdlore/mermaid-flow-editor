import type { MouseEvent as ReactMouseEvent, MutableRefObject } from 'react';
import { Editor, editorViewCtx } from '@milkdown/kit/core';
import {
  blockquoteSchema,
  codeBlockSchema,
  createCodeBlockCommand,
  headingSchema,
  hrSchema,
  htmlSchema,
  imageSchema,
  insertImageCommand,
  linkSchema,
  listItemSchema,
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
import { setBlockType } from '@milkdown/kit/prose/commands';
import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import { callCommand } from '@milkdown/kit/utils';
import { normalizeCodeLanguage, type HeadingLevel } from '../../utils/codeLanguages';
import type { ExtendedMarkdownInsertKind } from '../../utils/markdownOutline';
import { sanitizeFootnoteLabel } from '../../utils/markdownFootnotes';
import type { SearchOptions } from '../../utils/searchReplace';
import {
  jumpWysiwygSearchMatch,
  replaceActiveWysiwygMatch,
  replaceAllWysiwygMatches,
  syncWysiwygSearch,
  type WysiwygSearchSummary,
} from './searchPlugin';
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
          const { $from } = view.state.selection;
          if ($from.parent.type === headingType && $from.parent.attrs.level === level) {
            setBlockType(paragraphType)(view.state, view.dispatch);
          } else {
            setBlockType(headingType, { level })(view.state, view.dispatch);
          }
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
        editor.action(callCommand(wrapInBulletListCommand.key));
      });
    },

    applyOrderedList() {
      runWithFocus((editor) => {
        editor.action(callCommand(wrapInOrderedListCommand.key));
      });
    },

    applyTaskList() {
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const itemType = listItemSchema.type(ctx);
          const findListItemDepth = (): number => {
            const { $from } = view.state.selection;
            for (let d = $from.depth; d > 0; d -= 1) {
              if ($from.node(d).type === itemType) {
                return d;
              }
            }
            return -1;
          };

          if (findListItemDepth() < 0) {
            callCommand(wrapInBulletListCommand.key)(ctx);
          }

          const depth = findListItemDepth();
          if (depth > 0) {
            const pos = view.state.selection.$from.before(depth);
            const node = view.state.selection.$from.node(depth);
            const nextChecked = node.attrs.checked == null ? false : null;
            view.dispatch(
              view.state.tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                checked: nextChecked,
              })
            );
          }
        });
      });
    },

    applyQuote() {
      runWithFocus((editor) => {
        editor.action(callCommand(wrapInBlockquoteCommand.key));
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
          const htmlType = htmlSchema.type(ctx);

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
              htmlType.create({ value: `<details>\n<summary>${detailsSummary}</summary>` }),
              paragraphType.create(null, schema.text(detailsBody)),
              htmlType.create({ value: '</details>' }),
            ];
          } else if (kind === 'blockMath') {
            insertedNodes = [paragraphType.create(null, schema.text('$$\nE = mc^2\n$$'))];
          } else if (kind === 'toc') {
            insertedNodes = [paragraphType.create(null, schema.text('[TOC]'))];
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
  if (!taskLi || !editor || !ready) {
    return;
  }
  const rect = taskLi.getBoundingClientRect();
  // 左端のチェックボックス描画領域がクリックされたときだけトグルする
  if (event.clientX - rect.left > 28) {
    return;
  }
  event.preventDefault();
  toggleTaskListItemAtDom(editor, taskLi);
  flushCurrentMarkdown();
}
