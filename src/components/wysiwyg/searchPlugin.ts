import { editorViewCtx } from '@milkdown/kit/core';
import type { Editor } from '@milkdown/kit/core';
import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, type Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import {
  computeReplacementText,
  DEFAULT_SEARCH_OPTIONS,
  findTextMatches,
  type SearchOptions,
  type TextMatch,
} from '../../utils/searchReplace';

export interface WysiwygSearchMatch {
  from: number;
  to: number;
  text: string;
  groups: string[];
  namedGroups: Record<string, string>;
  blockText: string;
  matchStartInBlock: number;
  matchEndInBlock: number;
}

export interface WysiwygSearchSummary {
  count: number;
  activeIndex: number;
  error?: string;
  truncated: boolean;
}

interface WysiwygSearchPluginState {
  query: string;
  options: SearchOptions;
  matches: WysiwygSearchMatch[];
  activeIndex: number;
  error?: string;
  truncated: boolean;
}

type SearchMetaAction =
  | {
      type: 'sync';
      query: string;
      options: SearchOptions;
      activeIndex?: number;
    }
  | {
      type: 'set-active';
      activeIndex: number;
    };

export const wysiwygSearchPluginKey = new PluginKey<WysiwygSearchPluginState>(
  'wysiwyg-search'
);

function buildTextblockPosMap(blockNode: ProseNode, contentStartPos: number): {
  blockText: string;
  posMap: number[];
} {
  let blockText = '';
  const posMap: number[] = [];
  let offset = 0;

  blockNode.forEach((child, childOffset) => {
    const childStart = contentStartPos + childOffset;
    if (child.isText && child.text) {
      for (let i = 0; i < child.text.length; i += 1) {
        blockText += child.text[i];
        posMap.push(childStart + i);
      }
    } else if (child.type.name === 'hardbreak') {
      blockText += '\n';
      posMap.push(childStart);
    } else if (child.isInline) {
      // 画像などのインラインLeafノードでオフセットがずれないようにプレースホルダを置く
      blockText += '\uFFFC';
      posMap.push(childStart);
    }
    offset += child.nodeSize;
  });
  void offset;
  posMap.push(contentStartPos + blockNode.content.size);

  return { blockText, posMap };
}

export function findWysiwygDocMatches(
  doc: ProseNode,
  query: string,
  options: SearchOptions,
  maxMatches = 2000
): {
  matches: WysiwygSearchMatch[];
  error?: string;
  truncated: boolean;
} {
  if (!query) {
    return { matches: [], truncated: false };
  }

  const matches: WysiwygSearchMatch[] = [];
  let error: string | undefined;
  let truncated = false;

  doc.descendants((node, pos) => {
    if (truncated || error) {
      return false;
    }
    if (node.type.name === 'code_block' && node.attrs.language === 'mermaid') {
      return false;
    }
    if (!node.isTextblock) {
      return true;
    }

    const { blockText, posMap } = buildTextblockPosMap(node, pos + 1);
    const remaining = maxMatches - matches.length;
    if (remaining <= 0) {
      truncated = true;
      return false;
    }

    const res = findTextMatches(blockText, query, options, remaining);
    if (!res.valid) {
      error = res.error;
      return false;
    }

    for (const m of res.matches) {
      const from = posMap[m.start];
      const to = posMap[m.end];
      if (typeof from === 'number' && typeof to === 'number' && to >= from) {
        matches.push({
          from,
          to,
          text: m.text,
          groups: m.groups,
          namedGroups: m.namedGroups,
          blockText,
          matchStartInBlock: m.start,
          matchEndInBlock: m.end,
        });
      }
    }

    if (res.truncated) {
      truncated = true;
    }
    return false;
  });

  return { matches, error, truncated };
}

function clampActiveIndex(desired: number, count: number): number {
  if (count <= 0) {
    return -1;
  }
  if (desired < 0) {
    return 0;
  }
  if (desired >= count) {
    return count - 1;
  }
  return desired;
}

function toSummary(state: WysiwygSearchPluginState): WysiwygSearchSummary {
  return {
    count: state.matches.length,
    activeIndex: state.activeIndex,
    error: state.error,
    truncated: state.truncated,
  };
}

export function createWysiwygSearchPlugin(
  getOnSummaryChange: () => ((summary: WysiwygSearchSummary) => void) | undefined
) {
  return $prose(
    () =>
      new Plugin<WysiwygSearchPluginState>({
        key: wysiwygSearchPluginKey,
        state: {
          init: () => ({
            query: '',
            options: DEFAULT_SEARCH_OPTIONS,
            matches: [],
            activeIndex: -1,
            truncated: false,
          }),
          apply(tr, prev, _oldState, newState) {
            const meta = tr.getMeta(wysiwygSearchPluginKey) as
              | SearchMetaAction
              | undefined;

            if (!meta && !tr.docChanged) {
              return prev;
            }

            if (meta?.type === 'set-active') {
              const nextActive = clampActiveIndex(meta.activeIndex, prev.matches.length);
              if (nextActive === prev.activeIndex) {
                return prev;
              }
              const nextState: WysiwygSearchPluginState = {
                ...prev,
                activeIndex: nextActive,
              };
              getOnSummaryChange()?.(toSummary(nextState));
              return nextState;
            }

            const query = meta?.type === 'sync' ? meta.query : prev.query;
            const options = meta?.type === 'sync' ? meta.options : prev.options;
            const desiredActive =
              meta?.type === 'sync' && typeof meta.activeIndex === 'number'
                ? meta.activeIndex
                : prev.activeIndex;

            if (!query) {
              if (!prev.query && prev.matches.length === 0 && !prev.error) {
                return prev;
              }
              const cleared: WysiwygSearchPluginState = {
                query: '',
                options,
                matches: [],
                activeIndex: -1,
                truncated: false,
              };
              getOnSummaryChange()?.(toSummary(cleared));
              return cleared;
            }

            const found = findWysiwygDocMatches(newState.doc, query, options);
            const activeIndex = clampActiveIndex(desiredActive, found.matches.length);
            const nextState: WysiwygSearchPluginState = {
              query,
              options,
              matches: found.matches,
              activeIndex,
              error: found.error,
              truncated: found.truncated,
            };

            if (
              prev.matches.length !== nextState.matches.length ||
              prev.activeIndex !== nextState.activeIndex ||
              prev.error !== nextState.error ||
              prev.truncated !== nextState.truncated
            ) {
              getOnSummaryChange()?.(toSummary(nextState));
            }
            return nextState;
          },
        },
        props: {
          decorations(state) {
            const pluginState = wysiwygSearchPluginKey.getState(state);
            if (!pluginState || pluginState.matches.length === 0) {
              return DecorationSet.empty;
            }
            const decorations: Decoration[] = [];
            pluginState.matches.forEach((m, idx) => {
              if (m.from < m.to) {
                decorations.push(
                  Decoration.inline(m.from, m.to, {
                    class:
                      idx === pluginState.activeIndex
                        ? 'wysiwyg-search-match is-active'
                        : 'wysiwyg-search-match',
                  })
                );
              }
            });
            return DecorationSet.create(state.doc, decorations);
          },
        },
      })
  );
}

export function scrollActiveWysiwygMatchIntoView(view: EditorView): void {
  const activeEl = view.dom.querySelector('.wysiwyg-search-match.is-active');
  if (activeEl && typeof (activeEl as HTMLElement).scrollIntoView === 'function') {
    (activeEl as HTMLElement).scrollIntoView({ block: 'nearest' });
  }
}

export function syncWysiwygSearch(
  editor: Editor,
  query: string,
  options: SearchOptions,
  activeIndex?: number
): WysiwygSearchSummary {
  let summary: WysiwygSearchSummary = {
    count: 0,
    activeIndex: -1,
    truncated: false,
  };
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const meta: SearchMetaAction = {
      type: 'sync',
      query,
      options,
      activeIndex,
    };
    view.dispatch(view.state.tr.setMeta(wysiwygSearchPluginKey, meta));
    const pluginState = wysiwygSearchPluginKey.getState(view.state);
    if (pluginState) {
      summary = toSummary(pluginState);
    }
    if (summary.count > 0 && typeof activeIndex === 'number') {
      scrollActiveWysiwygMatchIntoView(view);
    }
  });
  return summary;
}

export function jumpWysiwygSearchMatch(editor: Editor, index: number): WysiwygSearchSummary {
  let summary: WysiwygSearchSummary = {
    count: 0,
    activeIndex: -1,
    truncated: false,
  };
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const meta: SearchMetaAction = {
      type: 'set-active',
      activeIndex: index,
    };
    view.dispatch(view.state.tr.setMeta(wysiwygSearchPluginKey, meta));
    const pluginState = wysiwygSearchPluginKey.getState(view.state);
    if (pluginState) {
      summary = toSummary(pluginState);
    }
    if (summary.count > 0) {
      scrollActiveWysiwygMatchIntoView(view);
    }
  });
  return summary;
}

function applyWysiwygReplacementRange(
  tr: Transaction,
  from: number,
  to: number,
  nextText: string
): Transaction {
  const schema = tr.doc.type.schema;
  const $from = tr.doc.resolve(from);
  const hardbreakType = schema.nodes.hardbreak;
  if (
    $from.parent.type.name !== 'code_block' &&
    nextText.includes('\n') &&
    hardbreakType
  ) {
    const parts = nextText.split('\n');
    const nodes: ProseNode[] = [];
    parts.forEach((part, idx) => {
      if (part.length > 0) {
        nodes.push(schema.text(part));
      }
      if (idx < parts.length - 1) {
        nodes.push(hardbreakType.create());
      }
    });
    return tr.replaceWith(from, to, Fragment.from(nodes));
  }
  return tr.insertText(nextText, from, to);
}

export function replaceActiveWysiwygMatch(
  editor: Editor,
  replacement: string
): boolean {
  let replaced = false;
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const pluginState = wysiwygSearchPluginKey.getState(view.state);
    if (
      !pluginState ||
      pluginState.activeIndex < 0 ||
      pluginState.activeIndex >= pluginState.matches.length
    ) {
      return;
    }

    const match = pluginState.matches[pluginState.activeIndex];
    const textMatch: TextMatch = {
      start: match.matchStartInBlock,
      end: match.matchEndInBlock,
      text: match.text,
      groups: match.groups,
      namedGroups: match.namedGroups,
    };
    const nextText = computeReplacementText(
      replacement,
      textMatch,
      match.blockText,
      pluginState.options
    );

    const tr = applyWysiwygReplacementRange(view.state.tr, match.from, match.to, nextText);
    const meta: SearchMetaAction = {
      type: 'sync',
      query: pluginState.query,
      options: pluginState.options,
      activeIndex: pluginState.activeIndex,
    };
    tr.setMeta(wysiwygSearchPluginKey, meta);
    view.dispatch(tr.scrollIntoView());
    replaced = true;
  });
  return replaced;
}

export function replaceAllWysiwygMatches(
  editor: Editor,
  replacement: string
): number {
  let count = 0;
  editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const pluginState = wysiwygSearchPluginKey.getState(view.state);
    if (!pluginState || pluginState.matches.length === 0) {
      return;
    }

    let tr = view.state.tr;
    for (let i = pluginState.matches.length - 1; i >= 0; i -= 1) {
      const match = pluginState.matches[i];
      const textMatch: TextMatch = {
        start: match.matchStartInBlock,
        end: match.matchEndInBlock,
        text: match.text,
        groups: match.groups,
        namedGroups: match.namedGroups,
      };
      const nextText = computeReplacementText(
        replacement,
        textMatch,
        match.blockText,
        pluginState.options
      );
      tr = applyWysiwygReplacementRange(tr, match.from, match.to, nextText);
      count += 1;
    }

    const meta: SearchMetaAction = {
      type: 'sync',
      query: pluginState.query,
      options: pluginState.options,
      activeIndex: 0,
    };
    tr.setMeta(wysiwygSearchPluginKey, meta);
    view.dispatch(tr.scrollIntoView());
  });
  return count;
}
