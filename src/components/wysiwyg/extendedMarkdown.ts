import katex from 'katex';
import 'katex/dist/katex.min.css';
import remarkMath from 'remark-math';
import { InputRule } from '@milkdown/kit/prose/inputrules';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { markRule } from '@milkdown/kit/prose';
import { Plugin, PluginKey, NodeSelection, TextSelection } from '@milkdown/kit/prose/state';
import {
  Decoration,
  DecorationSet,
  type EditorView,
  type NodeView,
  type ViewMutationRecord,
} from '@milkdown/kit/prose/view';
import {
  $inputRule,
  $markSchema,
  $nodeSchema,
  $prose,
  $remark,
  $shortcut,
  $view,
} from '@milkdown/kit/utils';
import { editorViewCtx, serializerCtx } from '@milkdown/kit/core';
import {
  codeBlockSchema,
  inlineCodeSchema,
  paragraphSchema,
} from '@milkdown/kit/preset/commonmark';
import { strikethroughSchema } from '@milkdown/kit/preset/gfm';
import {
  remarkExtendedInline,
  remarkSafeDetails,
} from '../../utils/remarkExtendedMarkdown';
import type { WysiwygEditorStrings } from './types';

interface MdastNodeLike {
  type: string;
  value?: string;
  children?: MdastNodeLike[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

interface RemarkStringifyTracker {
  move: (text: string) => string;
  current: () => Record<string, unknown>;
}

interface RemarkStringifyState {
  enter: (constructName: string) => () => void;
  createTracker: (info: Record<string, unknown>) => RemarkStringifyTracker;
  containerPhrasing: (node: unknown, info: Record<string, unknown>) => string;
}

const ALERT_MARKER_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*(?:\r?\n|$))/i;

const PASSTHROUGH_EVENTS = new Set([
  'pointermove',
  'dragstart',
  'dragover',
  'dragenter',
  'dragleave',
  'drop',
  'dragend',
]);

const CHEVRON_RIGHT_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

const PENCIL_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>';

function extractMdastText(node: MdastNodeLike): string {
  if (typeof node.value === 'string') {
    return node.value;
  }
  if (!Array.isArray(node.children)) {
    return '';
  }
  return node.children.map(extractMdastText).join('');
}

function replaceTocParagraphs(node: MdastNodeLike): void {
  if (!Array.isArray(node.children)) {
    return;
  }
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    if (
      child.type === 'paragraph' &&
      extractMdastText(child).trim().toUpperCase() === '[TOC]'
    ) {
      node.children[i] = { type: 'tocBlock' };
      continue;
    }
    replaceTocParagraphs(child);
  }
}

const DETAILS_TAG_ONLY_RE = /^<\/?(?:details|summary)\b/i;
const DETAILS_CONTAINER_TYPES = new Set([
  'root',
  'blockquote',
  'listItem',
  'footnoteDefinition',
  'detailsBody',
]);

function unwrapDetailsHtmlParagraphs(
  node: MdastNodeLike,
  unwrapped: WeakSet<MdastNodeLike>
): void {
  if (!Array.isArray(node.children)) {
    return;
  }
  if (DETAILS_CONTAINER_TYPES.has(node.type)) {
    for (let i = 0; i < node.children.length; i += 1) {
      const child = node.children[i];
      if (
        child.type === 'paragraph' &&
        Array.isArray(child.children) &&
        child.children.length === 1 &&
        child.children[0].type === 'html' &&
        typeof child.children[0].value === 'string' &&
        DETAILS_TAG_ONLY_RE.test(child.children[0].value.trim())
      ) {
        const htmlNode = child.children[0];
        unwrapped.add(htmlNode);
        node.children[i] = htmlNode;
        continue;
      }
      unwrapDetailsHtmlParagraphs(child, unwrapped);
    }
    return;
  }
  for (const child of node.children) {
    unwrapDetailsHtmlParagraphs(child, unwrapped);
  }
}

function rewrapRemainingHtmlParagraphs(
  node: MdastNodeLike,
  unwrapped: WeakSet<MdastNodeLike>
): void {
  if (!Array.isArray(node.children)) {
    return;
  }
  if (DETAILS_CONTAINER_TYPES.has(node.type)) {
    for (let i = 0; i < node.children.length; i += 1) {
      const child = node.children[i];
      if (child.type === 'html' && unwrapped.has(child)) {
        node.children[i] = {
          type: 'paragraph',
          children: [child],
        };
        continue;
      }
      rewrapRemainingHtmlParagraphs(child, unwrapped);
    }
    return;
  }
  for (const child of node.children) {
    rewrapRemainingHtmlParagraphs(child, unwrapped);
  }
}

function remarkWysiwygExtended() {
  const detailsTransform = remarkSafeDetails();
  const inlineTransform = remarkExtendedInline();
  return (tree: unknown): void => {
    const mdastTree = tree as MdastNodeLike;
    const unwrappedHtmlNodes = new WeakSet<MdastNodeLike>();
    unwrapDetailsHtmlParagraphs(mdastTree, unwrappedHtmlNodes);
    detailsTransform(mdastTree);
    rewrapRemainingHtmlParagraphs(mdastTree, unwrappedHtmlNodes);
    inlineTransform(mdastTree);
    replaceTocParagraphs(mdastTree);
  };
}

/**
 * remark-math プラグインを Milkdown の remark パイプラインへ組み込む。
 */
export const remarkMathPlugin = $remark('remarkMath', () => remarkMath);

/**
 * WYSIWYG モード向けに `<details>`・`==強調==`・`^上付き^`・`~下付き~`・`[TOC]` を MDAST ノードへ変換する。
 */
export const remarkWysiwygExtendedPlugin = $remark(
  'wysiwygExtended',
  () => remarkWysiwygExtended
);

function createDelimitedInlineRemarkHandler(
  constructName: string,
  marker: string
) {
  return (
    node: unknown,
    _parent: unknown,
    state: RemarkStringifyState,
    info: Record<string, unknown>
  ): string => {
    const exit = state.enter(constructName);
    const tracker = state.createTracker(info);
    let value = tracker.move(marker);
    value += tracker.move(
      state.containerPhrasing(node, {
        before: value,
        after: marker[0] ?? marker,
        ...tracker.current(),
      })
    );
    value += tracker.move(marker);
    exit();
    return value;
  };
}

export const extendedMarkdownRemarkHandlers = {
  highlightInline: createDelimitedInlineRemarkHandler('highlightInline', '=='),
  superscriptInline: createDelimitedInlineRemarkHandler('superscriptInline', '^'),
  subscriptInline: createDelimitedInlineRemarkHandler('subscriptInline', '~'),
};

/** ハイライト装飾 (`==text==`) のマークスキーマ */
export const highlightSchema = $markSchema('highlight', () => ({
  parseDOM: [{ tag: 'mark' }],
  toDOM: () => ['mark', { class: 'markdown-highlight' }, 0],
  parseMarkdown: {
    match: (node) => node.type === 'highlightInline',
    runner: (state, node, markType) => {
      state.openMark(markType);
      state.next(node.children);
      state.closeMark(markType);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'highlight',
    runner: (state, mark) => {
      state.withMark(mark, 'highlightInline');
    },
  },
}));

/** 上付き文字 (`^sup^`) のマークスキーマ */
export const superscriptSchema = $markSchema('superscript', () => ({
  excludes: 'subscript',
  parseDOM: [{ tag: 'sup:not([data-type="footnote_reference"])' }],
  toDOM: () => ['sup', { class: 'markdown-superscript' }, 0],
  parseMarkdown: {
    match: (node) => node.type === 'superscriptInline',
    runner: (state, node, markType) => {
      state.openMark(markType);
      state.next(node.children);
      state.closeMark(markType);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'superscript',
    runner: (state, mark) => {
      state.withMark(mark, 'superscriptInline');
    },
  },
}));

/** 下付き文字 (`~sub~`) のマークスキーマ */
export const subscriptSchema = $markSchema('subscript', () => ({
  excludes: 'superscript',
  parseDOM: [{ tag: 'sub' }],
  toDOM: () => ['sub', { class: 'markdown-subscript' }, 0],
  parseMarkdown: {
    match: (node) => node.type === 'subscriptInline',
    runner: (state, node, markType) => {
      state.openMark(markType);
      state.next(node.children);
      state.closeMark(markType);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'subscript',
    runner: (state, mark) => {
      state.withMark(mark, 'subscriptInline');
    },
  },
}));

/** インライン数式 (`$...$`) のノードスキーマ */
export const mathInlineSchema = $nodeSchema('math_inline', () => ({
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  attrs: {
    value: { default: '' },
  },
  parseDOM: [
    {
      tag: 'span[data-type="math_inline"]',
      getAttrs: (dom) => ({
        value: (dom as HTMLElement).dataset.value ?? '',
      }),
    },
  ],
  toDOM: (node) => [
    'span',
    {
      'data-type': 'math_inline',
      'data-value': String(node.attrs.value ?? ''),
      class: 'wysiwyg-math-inline',
    },
    `$${String(node.attrs.value ?? '')}$`,
  ],
  parseMarkdown: {
    match: (node) => node.type === 'inlineMath',
    runner: (state, node, type) => {
      state.addNode(type, { value: String(node.value ?? '') });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'math_inline',
    runner: (state, node) => {
      state.addNode('inlineMath', undefined, String(node.attrs.value ?? ''));
    },
  },
}));

/** ブロック数式 (`$$...$$`) のノードスキーマ */
export const mathBlockSchema = $nodeSchema('math_block', () => ({
  group: 'block',
  atom: true,
  selectable: true,
  attrs: {
    value: { default: '' },
  },
  parseDOM: [
    {
      tag: 'div[data-type="math_block"]',
      getAttrs: (dom) => ({
        value: (dom as HTMLElement).dataset.value ?? '',
      }),
    },
  ],
  toDOM: (node) => [
    'div',
    {
      'data-type': 'math_block',
      'data-value': String(node.attrs.value ?? ''),
      class: 'wysiwyg-math-block',
    },
    String(node.attrs.value ?? ''),
  ],
  parseMarkdown: {
    match: (node) => node.type === 'math',
    runner: (state, node, type) => {
      state.addNode(type, { value: String(node.value ?? '') });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'math_block',
    runner: (state, node) => {
      state.addNode('math', undefined, String(node.attrs.value ?? ''));
    },
  },
}));

/** 自動目次 (`[TOC]`) のノードスキーマ */
export const tocBlockSchema = $nodeSchema('toc_block', () => ({
  group: 'block',
  atom: true,
  selectable: true,
  parseDOM: [{ tag: 'nav[data-type="toc_block"]' }],
  toDOM: () => [
    'nav',
    {
      'data-type': 'toc_block',
      class: 'markdown-toc wysiwyg-toc-block',
    },
    '[TOC]',
  ],
  parseMarkdown: {
    match: (node) => node.type === 'tocBlock',
    runner: (state, _node, type) => {
      state.addNode(type);
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'toc_block',
    runner: (state) => {
      state.openNode('paragraph');
      state.addNode('text', undefined, '[TOC]');
      state.closeNode();
    },
  },
}));

/** 折りたたみブロックの見出し (`<summary>`) スキーマ */
export const detailsSummarySchema = $nodeSchema('details_summary', () => ({
  content: 'text*',
  defining: true,
  isolating: true,
  parseDOM: [{ tag: 'div[data-type="details_summary"]' }],
  toDOM: () => [
    'div',
    {
      'data-type': 'details_summary',
      class: 'wysiwyg-details-summary',
    },
    0,
  ],
  parseMarkdown: {
    match: (node) => node.type === 'summaryElement',
    runner: (state, node, type) => {
      state.openNode(type);
      state.next(node.children);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'details_summary',
    runner: () => {
      // 親ノードの details_container 側で <details><summary>...</summary> として出力する
    },
  },
}));

/** 折りたたみブロック (`<details>`) スキーマ */
export const detailsContainerSchema = $nodeSchema('details_container', () => ({
  group: 'block',
  content: 'details_summary block+',
  defining: true,
  attrs: {
    open: { default: false },
  },
  parseDOM: [
    {
      tag: 'div[data-type="details_container"]',
      getAttrs: (dom) => ({
        open: (dom as HTMLElement).dataset.open === 'true',
      }),
    },
  ],
  toDOM: (node) => [
    'div',
    {
      'data-type': 'details_container',
      class: 'markdown-details wysiwyg-details',
      'data-open': node.attrs.open ? 'true' : 'false',
    },
    0,
  ],
  parseMarkdown: {
    match: (node) => node.type === 'detailsContainer',
    runner: (state, node, type) => {
      const mdastNode = node as unknown as MdastNodeLike;
      const isOpen = Boolean(mdastNode.data?.hProperties?.open);
      const children = Array.isArray(mdastNode.children) ? mdastNode.children : [];
      const summaryNode = children.find((c) => c.type === 'summaryElement');
      const bodyContainer = children.find((c) => c.type === 'detailsBody');
      const bodyChildren = Array.isArray(bodyContainer?.children)
        ? bodyContainer.children
        : [];

      state.openNode(type, { open: isOpen });
      if (summaryNode) {
        state.next([summaryNode as unknown as typeof node]);
      } else {
        state.openNode(state.schema.nodes.details_summary);
        state.addText('Details');
        state.closeNode();
      }
      if (bodyChildren.length > 0) {
        state.next(bodyChildren as unknown as typeof node[]);
      } else {
        state.openNode(state.schema.nodes.paragraph).closeNode();
      }
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'details_container',
    runner: (state, node) => {
      const isOpen = Boolean(node.attrs.open);
      const summaryText =
        node.firstChild?.textContent
          .replace(/\r?\n/g, ' ')
          .replace(/<\/?(?:summary|details)>/gi, '')
          .trim() || 'Details';
      const openAttr = isOpen ? ' open' : '';

      state.addNode(
        'html',
        undefined,
        `<details${openAttr}>\n<summary>${summaryText}</summary>`
      );

      const isSingleEmptyParagraph =
        node.childCount === 2 &&
        node.child(1).type.name === 'paragraph' &&
        node.child(1).content.size === 0;

      if (!isSingleEmptyParagraph) {
        for (let i = 1; i < node.childCount; i += 1) {
          state.next(node.child(i));
        }
      }

      state.addNode('html', undefined, '</details>');
    },
  },
}));

/**
 * Milkdown 標準の単一チルダ取り消し線ルール (`~text~`) を無効化し、`~~text~~` のみを許可する入力ルール。
 */
export const strikethroughDoubleTildeInputRule = $inputRule((ctx) =>
  markRule(/(?<![\w:/])(~~)(.+?)\1(?!\w|\/)$/, strikethroughSchema.type(ctx))
);

/** `==highlight==` の入力ルール */
export const highlightInputRule = $inputRule((ctx) =>
  markRule(
    /(?<!=)==([^=\s\r\n](?:[^\r\n]*?[^=\s\r\n])?|[^=\s\r\n])==(?!=)$/,
    highlightSchema.type(ctx)
  )
);

/** `^sup^` の入力ルール */
export const superscriptInputRule = $inputRule((ctx) =>
  markRule(/(?<!\^|\[)\^([^\s^\r\n]+)\^(?!\^)$/, superscriptSchema.type(ctx))
);

/** `~sub~` の入力ルール */
export const subscriptInputRule = $inputRule((ctx) =>
  markRule(/(?<!~)~([^\s~\r\n]+)~(?!~)$/, subscriptSchema.type(ctx))
);

/** `$...$` をインライン数式ノードへ変換する入力ルール */
export const mathInlineInputRule = $inputRule((ctx) => {
  const mathType = mathInlineSchema.type(ctx);
  const codeBlockType = codeBlockSchema.type(ctx);
  const inlineCodeType = inlineCodeSchema.type(ctx);
  return new InputRule(/(?<!\\|\$)\$([^$\r\n]+?)\$(?!\$)$/, (state, match, start, end) => {
    const inner = match[1];
    if (!inner || !inner.trim()) {
      return null;
    }
    const $start = state.doc.resolve(start);
    if ($start.parent.type === codeBlockType) {
      return null;
    }
    if (
      state.doc.rangeHasMark(start, end, inlineCodeType) ||
      state.storedMarks?.some((m) => m.type === inlineCodeType)
    ) {
      return null;
    }
    const node = mathType.create({ value: inner });
    const tr = state.tr.replaceWith(start, end, node);
    tr.setSelection(TextSelection.create(tr.doc, start + node.nodeSize));
    return tr;
  });
});

/** 行頭の `$$ ` をブロック数式ノードへ変換する入力ルール */
export const mathBlockInputRule = $inputRule((ctx) => {
  const mathBlockType = mathBlockSchema.type(ctx);
  const paragraphType = paragraphSchema.type(ctx);
  return new InputRule(/^\$\$\s$/, (state, _match, start, end) => {
    const $start = state.doc.resolve(start);
    if ($start.parent.type !== paragraphType) {
      return null;
    }
    if (start !== $start.start()) {
      return null;
    }
    const paraStart = $start.before();
    const paraEnd = $start.after();
    if ($start.parent.content.size > end - start) {
      return null;
    }
    const node = mathBlockType.create({ value: '' });
    const tr = state.tr.replaceWith(paraStart, paraEnd, node);
    return tr.setSelection(NodeSelection.create(tr.doc, paraStart));
  });
});

function renderKatexSafely(target: HTMLElement, formula: string, displayMode: boolean): void {
  const trimmed = formula.trim();
  if (!trimmed) {
    target.textContent = displayMode ? '$$' : '$?$';
    target.classList.add('is-empty');
    return;
  }
  target.classList.remove('is-empty');
  katex.render(formula, target, {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
  });
}

export interface ExtendedNodeViewDeps {
  getStrings: () => WysiwygEditorStrings;
  getLastEmitted: () => string;
  onSyncExternalMarkdown: (nextMarkdown: string) => void;
}

/**
 * インライン数式 (`math_inline`) の KaTeX 表示とクリック編集 NodeView を生成する。
 */
export function createMathInlineViewPlugin(deps: ExtendedNodeViewDeps) {
  return $view(mathInlineSchema.node, (ctx) => {
    return (initialNode, view, getPos): NodeView => {
      let currentNode = initialNode;
      let isEditing = false;

      const dom = document.createElement('span');
      dom.className = 'wysiwyg-math-inline';
      dom.dataset.type = 'math_inline';
      dom.dataset.value = String(initialNode.attrs.value ?? '');
      dom.contentEditable = 'false';
      dom.title = deps.getStrings().mathEditTitle;

      const renderSpan = document.createElement('span');
      renderSpan.className = 'wysiwyg-math-inline-render';
      dom.appendChild(renderSpan);

      const renderPreview = (): void => {
        isEditing = false;
        dom.classList.remove('is-editing');
        dom.title = deps.getStrings().mathEditTitle;
        const val = String(currentNode.attrs.value ?? '');
        dom.dataset.value = val;
        renderKatexSafely(renderSpan, val, false);
        dom.replaceChildren(renderSpan);
      };

      const syncExternal = (): void => {
        const serialized = ctx.get(serializerCtx)(view.state.doc);
        if (serialized !== deps.getLastEmitted()) {
          deps.onSyncExternalMarkdown(serialized);
        }
      };

      const openInlineEditor = (): void => {
        if (isEditing) {
          return;
        }
        isEditing = true;
        dom.classList.add('is-editing');

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'wysiwyg-math-inline-input';
        input.placeholder = deps.getStrings().mathPlaceholder;
        input.value = String(currentNode.attrs.value ?? '');
        input.size = Math.max(8, Math.min(48, input.value.length + 2));

        let settled = false;
        const commit = (refocusEditor: boolean): void => {
          if (settled) {
            return;
          }
          settled = true;
          const pos = typeof getPos === 'function' ? getPos() : undefined;
          const nextValue = input.value.trim();

          if (typeof pos === 'number') {
            if (!nextValue) {
              const tr = view.state.tr.delete(pos, pos + currentNode.nodeSize);
              if (refocusEditor) {
                tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))));
              }
              view.dispatch(tr);
              syncExternal();
              if (refocusEditor) {
                view.focus();
              }
              return;
            }
            if (nextValue !== String(currentNode.attrs.value ?? '')) {
              const tr = view.state.tr.setNodeMarkup(pos, undefined, {
                ...currentNode.attrs,
                value: nextValue,
              });
              if (refocusEditor) {
                const afterPos = Math.min(pos + currentNode.nodeSize, tr.doc.content.size);
                tr.setSelection(TextSelection.near(tr.doc.resolve(afterPos)));
              }
              view.dispatch(tr);
              syncExternal();
            } else if (refocusEditor) {
              const afterPos = Math.min(pos + currentNode.nodeSize, view.state.doc.content.size);
              view.dispatch(
                view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(afterPos)))
              );
            }
          }

          renderPreview();
          if (refocusEditor) {
            view.focus();
          }
        };

        const cancel = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          renderPreview();
          view.focus();
        };

        input.addEventListener('input', () => {
          input.size = Math.max(8, Math.min(48, input.value.length + 2));
        });
        input.addEventListener('keydown', (event) => {
          if (event.isComposing) {
            return;
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            commit(true);
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }
        });
        input.addEventListener('blur', () => {
          commit(false);
        });

        dom.replaceChildren(input);
        requestAnimationFrame(() => {
          input.focus();
          input.select();
        });
      };

      const handleMouseDown = (event: MouseEvent): void => {
        if (isEditing) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      };

      const handleClick = (event: MouseEvent): void => {
        if (isEditing) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        openInlineEditor();
      };

      dom.addEventListener('mousedown', handleMouseDown);
      dom.addEventListener('click', handleClick);
      renderPreview();

      return {
        dom,
        update(nextNode) {
          if (nextNode.type !== initialNode.type) {
            return false;
          }
          currentNode = nextNode;
          if (!isEditing) {
            renderPreview();
          }
          return true;
        },
        stopEvent(event) {
          if (isEditing) {
            return true;
          }
          return !PASSTHROUGH_EVENTS.has(event.type);
        },
        ignoreMutation() {
          return true;
        },
        destroy() {
          dom.removeEventListener('mousedown', handleMouseDown);
          dom.removeEventListener('click', handleClick);
        },
      };
    };
  });
}

/**
 * ブロック数式 (`math_block`) の KaTeX 表示と編集 UI NodeView を生成する。
 */
export function createMathBlockViewPlugin(deps: ExtendedNodeViewDeps) {
  return $view(mathBlockSchema.node, (ctx) => {
    return (initialNode, view, getPos): NodeView => {
      let currentNode = initialNode;
      let isEditing = false;

      const dom = document.createElement('div');
      dom.className = 'wysiwyg-math-block';
      dom.dataset.type = 'math_block';
      dom.dataset.value = String(initialNode.attrs.value ?? '');
      dom.contentEditable = 'false';

      const syncExternal = (): void => {
        const serialized = ctx.get(serializerCtx)(view.state.doc);
        if (serialized !== deps.getLastEmitted()) {
          deps.onSyncExternalMarkdown(serialized);
        }
      };

      const renderPreviewMode = (): void => {
        isEditing = false;
        dom.classList.remove('is-editing');
        const val = String(currentNode.attrs.value ?? '');
        dom.dataset.value = val;

        const previewCard = document.createElement('div');
        previewCard.className = 'wysiwyg-math-block-preview';
        previewCard.title = deps.getStrings().mathEditTitle;

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'wysiwyg-math-edit-btn';
        editBtn.title = deps.getStrings().mathEditTitle;
        editBtn.setAttribute('aria-label', deps.getStrings().mathEditTitle);
        editBtn.innerHTML = PENCIL_SVG;
        editBtn.addEventListener('mousedown', (event) => {
          event.preventDefault();
          event.stopPropagation();
        });
        editBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          openBlockEditor();
        });

        const katexBox = document.createElement('div');
        katexBox.className = 'wysiwyg-math-block-render';
        renderKatexSafely(katexBox, val, true);

        previewCard.append(editBtn, katexBox);
        dom.replaceChildren(previewCard);
      };

      const openBlockEditor = (): void => {
        if (isEditing) {
          return;
        }
        isEditing = true;
        dom.classList.add('is-editing');
        const strings = deps.getStrings();

        const editorWrap = document.createElement('div');
        editorWrap.className = 'wysiwyg-math-block-editor';

        const livePreview = document.createElement('div');
        livePreview.className = 'wysiwyg-math-block-live-preview';
        renderKatexSafely(livePreview, String(currentNode.attrs.value ?? ''), true);

        const textarea = document.createElement('textarea');
        textarea.className = 'wysiwyg-math-block-textarea';
        textarea.rows = 3;
        textarea.placeholder = strings.mathPlaceholder;
        textarea.value = String(currentNode.attrs.value ?? '');

        const actions = document.createElement('div');
        actions.className = 'wysiwyg-math-block-actions';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'wysiwyg-math-action-btn';
        cancelBtn.textContent = strings.mathCancelLabel;

        const doneBtn = document.createElement('button');
        doneBtn.type = 'button';
        doneBtn.className = 'wysiwyg-math-action-btn is-primary';
        doneBtn.textContent = strings.mathDoneLabel;

        actions.append(cancelBtn, doneBtn);
        editorWrap.append(livePreview, textarea, actions);
        dom.replaceChildren(editorWrap);

        const commit = (): void => {
          const pos = typeof getPos === 'function' ? getPos() : undefined;
          const nextValue = textarea.value.replace(/\r\n/g, '\n').trim();
          if (typeof pos === 'number') {
            if (nextValue !== String(currentNode.attrs.value ?? '')) {
              const tr = view.state.tr.setNodeMarkup(pos, undefined, {
                ...currentNode.attrs,
                value: nextValue,
              });
              view.dispatch(tr);
              syncExternal();
            }
          }
          renderPreviewMode();
          view.focus();
        };

        const cancel = (): void => {
          renderPreviewMode();
          view.focus();
        };

        textarea.addEventListener('input', () => {
          renderKatexSafely(livePreview, textarea.value, true);
        });
        textarea.addEventListener('keydown', (event) => {
          if (event.isComposing) {
            return;
          }
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            commit();
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }
        });
        doneBtn.addEventListener('mousedown', (event) => event.preventDefault());
        doneBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          commit();
        });
        cancelBtn.addEventListener('mousedown', (event) => event.preventDefault());
        cancelBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        });

        requestAnimationFrame(() => {
          textarea.focus();
        });
      };

      const handleClick = (event: MouseEvent): void => {
        if (isEditing) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        openBlockEditor();
      };

      dom.addEventListener('click', handleClick);
      renderPreviewMode();

      return {
        dom,
        update(nextNode) {
          if (nextNode.type !== initialNode.type) {
            return false;
          }
          currentNode = nextNode;
          if (!isEditing) {
            renderPreviewMode();
          }
          return true;
        },
        stopEvent(event) {
          if (isEditing) {
            return true;
          }
          return !PASSTHROUGH_EVENTS.has(event.type);
        },
        ignoreMutation() {
          return true;
        },
        destroy() {
          dom.removeEventListener('click', handleClick);
        },
      };
    };
  });
}

/**
 * `[TOC]` ブロックのライブ目次 NodeView とドキュメント見出し追従プラグインを生成する。
 */
export function createTocBlockViewPlugin(
  getStrings: () => WysiwygEditorStrings
) {
  const activeRefreshers = new Set<() => void>();

  const viewPlugin = $view(tocBlockSchema.node, () => {
    return (_initialNode, view): NodeView => {
      const nav = document.createElement('nav');
      nav.className = 'markdown-toc wysiwyg-toc-block';
      nav.dataset.type = 'toc_block';
      nav.contentEditable = 'false';
      nav.setAttribute('aria-label', 'Table of contents');

      const refresh = (): void => {
        const strings = getStrings();
        const headings: Array<{ level: number; text: string; index: number }> = [];
        let headingIndex = 0;

        view.state.doc.descendants((node) => {
          if (node.type.name === 'heading') {
            const text = node.textContent.trim();
            if (text) {
              headings.push({
                level: Number(node.attrs.level ?? 1),
                text,
                index: headingIndex,
              });
            }
            headingIndex += 1;
            return false;
          }
          return true;
        });

        const header = document.createElement('div');
        header.className = 'wysiwyg-toc-header';
        header.textContent = strings.tocTitleLabel;

        if (headings.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'wysiwyg-toc-empty';
          empty.textContent = strings.tocEmptyLabel;
          nav.replaceChildren(header, empty);
          return;
        }

        const list = document.createElement('ul');
        list.className = 'markdown-toc-list';

        for (const item of headings) {
          const li = document.createElement('li');
          li.className = `markdown-toc-item markdown-toc-level-${item.level}`;

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'wysiwyg-toc-link';
          btn.textContent = item.text;
          btn.addEventListener('mousedown', (event) => {
            event.preventDefault();
            event.stopPropagation();
          });
          btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const headingEls = view.dom.querySelectorAll('h1, h2, h3, h4, h5, h6');
            const target = headingEls[item.index] as HTMLElement | undefined;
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
              // DOM 位置解決に失敗した場合はスクロールのみ維持する
            }
          });

          li.appendChild(btn);
          list.appendChild(li);
        }

        nav.replaceChildren(header, list);
      };

      activeRefreshers.add(refresh);
      refresh();

      return {
        dom: nav,
        update() {
          refresh();
          return true;
        },
        stopEvent(event) {
          return !PASSTHROUGH_EVENTS.has(event.type);
        },
        ignoreMutation() {
          return true;
        },
        destroy() {
          activeRefreshers.delete(refresh);
        },
      };
    };
  });

  const syncPlugin = $prose(
    () =>
      new Plugin({
        key: new PluginKey('WYSIWYG_TOC_SYNC'),
        view() {
          return {
            update(view, prevState) {
              if (!view.state.doc.eq(prevState.doc)) {
                activeRefreshers.forEach((refresh) => refresh());
              }
            },
          };
        },
      })
  );

  return [viewPlugin, syncPlugin];
}

/**
 * 折りたたみブロック (`details_container`) の開閉 NodeView・選択追従・Enter 移動ショートカットを生成する。
 */
export function createDetailsContainerViewPlugin(
  getStrings: () => WysiwygEditorStrings
) {
  const expandCallbacks = new Map<HTMLElement, () => void>();

  const viewPlugin = $view(detailsContainerSchema.node, () => {
    return (initialNode): NodeView => {
      let currentNode = initialNode;
      let expanded = Boolean(initialNode.attrs.open);

      const dom = document.createElement('div');
      dom.className = 'markdown-details wysiwyg-details';
      dom.dataset.type = 'details_container';
      dom.dataset.open = currentNode.attrs.open ? 'true' : 'false';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'wysiwyg-details-toggle';
      toggleBtn.contentEditable = 'false';
      toggleBtn.innerHTML = CHEVRON_RIGHT_SVG;

      const contentEl = document.createElement('div');
      contentEl.className = 'wysiwyg-details-content';

      const syncExpandedAttr = (): void => {
        dom.dataset.expanded = expanded ? 'true' : 'false';
        toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        toggleBtn.setAttribute('aria-label', getStrings().detailsToggleAria);
        toggleBtn.title = getStrings().detailsToggleAria;
      };

      syncExpandedAttr();

      const handleToggleMouseDown = (event: MouseEvent): void => {
        event.preventDefault();
        event.stopPropagation();
      };

      const handleToggleClick = (event: MouseEvent): void => {
        event.preventDefault();
        event.stopPropagation();
        expanded = !expanded;
        syncExpandedAttr();
      };

      toggleBtn.addEventListener('mousedown', handleToggleMouseDown);
      toggleBtn.addEventListener('click', handleToggleClick);

      expandCallbacks.set(dom, () => {
        if (!expanded) {
          expanded = true;
          syncExpandedAttr();
        }
      });

      dom.append(toggleBtn, contentEl);

      return {
        dom,
        contentDOM: contentEl,
        update(nextNode) {
          if (nextNode.type !== initialNode.type) {
            return false;
          }
          if (Boolean(nextNode.attrs.open) !== Boolean(currentNode.attrs.open)) {
            expanded = Boolean(nextNode.attrs.open);
          }
          currentNode = nextNode;
          dom.dataset.open = currentNode.attrs.open ? 'true' : 'false';
          syncExpandedAttr();
          return true;
        },
        stopEvent(event) {
          return Boolean(
            event.target instanceof Node && toggleBtn.contains(event.target)
          );
        },
        ignoreMutation(mutation: ViewMutationRecord) {
          if (
            mutation.target === dom ||
            mutation.target === toggleBtn ||
            toggleBtn.contains(mutation.target)
          ) {
            return true;
          }
          return false;
        },
        destroy() {
          expandCallbacks.delete(dom);
          toggleBtn.removeEventListener('mousedown', handleToggleMouseDown);
          toggleBtn.removeEventListener('click', handleToggleClick);
        },
      };
    };
  });

  const autoExpandPlugin = $prose(
    () =>
      new Plugin({
        key: new PluginKey('WYSIWYG_DETAILS_AUTO_EXPAND'),
        view() {
          return {
            update(view) {
              const { $from } = view.state.selection;
              for (let d = $from.depth; d > 0; d -= 1) {
                const node = $from.node(d);
                if (node.type.name === 'details_container') {
                  const childInBody =
                    $from.depth > d && $from.node(d + 1).type.name !== 'details_summary';
                  if (childInBody) {
                    const containerPos = $from.before(d);
                    const nodeDom = view.nodeDOM(containerPos);
                    if (nodeDom instanceof HTMLElement) {
                      expandCallbacks.get(nodeDom)?.();
                    }
                  }
                  break;
                }
              }
            },
          };
        },
      })
  );

  const summaryEnterShortcut = $shortcut((ctx) => ({
    Enter: {
      key: 'Enter',
      priority: 100,
      onRun: () => (state, dispatch) => {
        const { $from } = state.selection;
        if ($from.parent.type !== detailsSummarySchema.type(ctx)) {
          return false;
        }
        if ($from.depth < 2) {
          return false;
        }
        const containerDepth = $from.depth - 1;
        const containerNode = $from.node(containerDepth);
        if (
          containerNode.type !== detailsContainerSchema.type(ctx) ||
          containerNode.childCount < 2
        ) {
          return false;
        }
        const summaryPos = $from.before($from.depth);
        const bodyStartPos = summaryPos + $from.parent.nodeSize;
        if (dispatch) {
          const tr = state.tr.setSelection(
            TextSelection.near(state.doc.resolve(bodyStartPos))
          );
          dispatch(tr.scrollIntoView());
        }
        return true;
      },
    },
  }));

  return [viewPlugin, autoExpandPlugin, summaryEnterShortcut];
}

function buildGithubAlertDecorations(doc: ProseNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (node.type.name !== 'blockquote' || node.childCount === 0) {
      return true;
    }
    const firstChild = node.firstChild;
    if (!firstChild || firstChild.type.name !== 'paragraph' || firstChild.childCount === 0) {
      return true;
    }
    const firstInline = firstChild.firstChild;
    if (!firstInline || !firstInline.isText || !firstInline.text) {
      return true;
    }

    const match = ALERT_MARKER_RE.exec(firstInline.text);
    if (!match) {
      return true;
    }

    const alertType = match[1].toLowerCase();
    const markerLen = match[1].length + 3;
    const markerFrom = pos + 2;
    const markerTo = markerFrom + markerLen;

    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {
        class: `markdown-alert markdown-alert-${alertType} wysiwyg-alert-blockquote`,
        'data-alert-type': alertType,
      })
    );
    decorations.push(
      Decoration.inline(markerFrom, markerTo, {
        class: 'markdown-alert-title wysiwyg-alert-marker',
        'data-alert-type': alertType,
      })
    );
    return true;
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * GitHub 形式のコールアウト (`> [!NOTE]` 等) へ WYSIWYG 装飾を適用するプラグイン。
 */
export function createGithubAlertDecorationPlugin() {
  return $prose(
    () =>
      new Plugin({
        key: new PluginKey('WYSIWYG_GITHUB_ALERTS'),
        state: {
          init: (_config, state) => buildGithubAlertDecorations(state.doc),
          apply: (tr, prev, _oldState, newState) =>
            tr.docChanged ? buildGithubAlertDecorations(newState.doc) : prev,
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      })
  );
}
