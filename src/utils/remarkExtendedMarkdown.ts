import { createHeadingSlugger } from './markdownOutline';

interface MdastNode {
  type: string;
  value?: string;
  depth?: number;
  children?: MdastNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

const ALERT_MARKER_RE = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*\r?\n|[ \t]*$)/i;

const ALERT_TITLES: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};

const DETAILS_SINGLE_BLOCK_RE =
  /^<details(\s+open(?:\s*=\s*(?:"(?:open)?"|'(?:open)?'|open))?)?\s*>([\s\S]*?)<\/details>\s*$/i;
const DETAILS_OPEN_TAG_RE =
  /^<details(\s+open(?:\s*=\s*(?:"(?:open)?"|'(?:open)?'|open))?)?\s*>(?:\s*<summary>([\s\S]*?)<\/summary>)?\s*$/i;
const DETAILS_CLOSE_TAG_RE = /^\s*<\/details>\s*$/i;
const SUMMARY_TAG_RE = /<summary>([\s\S]*?)<\/summary>/i;
const SUMMARY_SOLO_RE = /^\s*<summary>([\s\S]*?)<\/summary>\s*$/i;

const SKIP_INLINE_PARENT_TYPES = new Set([
  'code',
  'inlineCode',
  'math',
  'inlineMath',
  'html',
  'definition',
]);

function extractMdastPlainText(node: MdastNode): string {
  if (typeof node.value === 'string') {
    return node.value;
  }
  if (node.type === 'image' && typeof node.alt === 'string') {
    return node.alt;
  }
  if (!Array.isArray(node.children)) {
    return '';
  }
  return node.children.map(extractMdastPlainText).join('');
}

function transformAlertBlockquotes(node: MdastNode): void {
  if (node.type === 'blockquote' && Array.isArray(node.children) && node.children.length > 0) {
    const firstChild = node.children[0];
    if (
      firstChild.type === 'paragraph' &&
      Array.isArray(firstChild.children) &&
      firstChild.children.length > 0
    ) {
      const firstInline = firstChild.children[0];
      if (firstInline.type === 'text' && typeof firstInline.value === 'string') {
        const match = ALERT_MARKER_RE.exec(firstInline.value);
        if (match) {
          const alertType = match[1].toLowerCase();
          const remaining = firstInline.value.slice(match[0].length);

          if (remaining.length > 0) {
            firstInline.value = remaining;
          } else {
            firstChild.children.shift();
            if (firstChild.children[0]?.type === 'break') {
              firstChild.children.shift();
            }
          }

          if (firstChild.children.length === 0) {
            node.children.shift();
          }

          node.data = {
            ...(node.data ?? {}),
            hName: 'div',
            hProperties: {
              ...(node.data?.hProperties ?? {}),
              className: ['markdown-alert', `markdown-alert-${alertType}`],
              'data-alert-type': alertType,
            },
          };

          const titleParagraph: MdastNode = {
            type: 'paragraph',
            data: {
              hName: 'p',
              hProperties: {
                className: ['markdown-alert-title'],
              },
            },
            children: [
              {
                type: 'text',
                value: ALERT_TITLES[alertType] ?? match[1],
              },
            ],
          };

          node.children.unshift(titleParagraph);
        }
      }
    }
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      transformAlertBlockquotes(child);
    }
  }
}

/** GitHub形式のコールアウト (`> [!NOTE]` 等) を安全な div.markdown-alert へ変換する */
export function remarkGithubAlerts() {
  return (tree: MdastNode): void => {
    transformAlertBlockquotes(tree);
  };
}

function buildSafeDetailsNode(
  isOpen: boolean,
  summaryText: string,
  bodyNodes: MdastNode[]
): MdastNode {
  const summaryNode: MdastNode = {
    type: 'summaryElement',
    data: {
      hName: 'summary',
    },
    children: [
      {
        type: 'text',
        value: summaryText.trim() || 'Details',
      },
    ],
  };

  const children: MdastNode[] = [summaryNode];
  if (bodyNodes.length > 0) {
    children.push({
      type: 'detailsBody',
      data: {
        hName: 'div',
        hProperties: {
          className: ['markdown-details-body'],
        },
      },
      children: bodyNodes,
    });
  }

  return {
    type: 'detailsContainer',
    data: {
      hName: 'details',
      hProperties: {
        className: ['markdown-details'],
        ...(isOpen ? { open: true } : {}),
      },
    },
    children,
  };
}

function parseSingleBlockDetails(rawHtml: string): MdastNode | null {
  const singleMatch = DETAILS_SINGLE_BLOCK_RE.exec(rawHtml.trim());
  if (!singleMatch) {
    return null;
  }

  const isOpen = Boolean(singleMatch[1]);
  let inner = singleMatch[2];
  let summaryText = 'Details';

  const summaryMatch = SUMMARY_TAG_RE.exec(inner);
  if (summaryMatch) {
    summaryText = summaryMatch[1].replace(/\r?\n/g, ' ').trim() || 'Details';
    inner = inner.slice(0, summaryMatch.index) + inner.slice(summaryMatch.index + summaryMatch[0].length);
  }

  const trimmedBody = inner.trim();
  const bodyNodes: MdastNode[] = trimmedBody
    ? [
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              value: trimmedBody,
            },
          ],
        },
      ]
    : [];

  return buildSafeDetailsNode(isOpen, summaryText, bodyNodes);
}

function transformDetailsInChildren(nodes: MdastNode[]): MdastNode[] {
  const result: MdastNode[] = [];

  for (let i = 0; i < nodes.length; i += 1) {
    const current = nodes[i];

    if (current.type === 'html' && typeof current.value === 'string') {
      const singleNode = parseSingleBlockDetails(current.value);
      if (singleNode) {
        if (current.position) {
          singleNode.position = current.position;
        }
        result.push(singleNode);
        continue;
      }

      const openMatch = DETAILS_OPEN_TAG_RE.exec(current.value.trim());
      if (openMatch) {
        let depth = 1;
        let closeIdx = -1;

        for (let j = i + 1; j < nodes.length; j += 1) {
          const candidate = nodes[j];
          if (candidate.type === 'html' && typeof candidate.value === 'string') {
            const trimmedVal = candidate.value.trim();
            if (!DETAILS_SINGLE_BLOCK_RE.test(trimmedVal) && DETAILS_OPEN_TAG_RE.test(trimmedVal)) {
              depth += 1;
            } else if (DETAILS_CLOSE_TAG_RE.test(trimmedVal)) {
              depth -= 1;
              if (depth === 0) {
                closeIdx = j;
                break;
              }
            }
          }
        }

        if (closeIdx !== -1) {
          const isOpen = Boolean(openMatch[1]);
          let summaryText = openMatch[2] ? openMatch[2].replace(/\r?\n/g, ' ').trim() : '';
          let innerNodes = nodes.slice(i + 1, closeIdx);

          if (
            !summaryText &&
            innerNodes.length > 0 &&
            innerNodes[0].type === 'html' &&
            typeof innerNodes[0].value === 'string'
          ) {
            const soloSummaryMatch = SUMMARY_SOLO_RE.exec(innerNodes[0].value);
            if (soloSummaryMatch) {
              summaryText = soloSummaryMatch[1].replace(/\r?\n/g, ' ').trim();
              innerNodes = innerNodes.slice(1);
            }
          }

          const transformedInner = transformDetailsInChildren(innerNodes);
          const detailsNode = buildSafeDetailsNode(
            isOpen,
            summaryText || 'Details',
            transformedInner
          );
          if (current.position) {
            detailsNode.position = current.position;
          }
          result.push(detailsNode);
          i = closeIdx;
          continue;
        }
      }
    }

    if (Array.isArray(current.children)) {
      current.children = transformDetailsInChildren(current.children);
    }
    result.push(current);
  }

  return result;
}

/** rehype-raw を使わずに `<details><summary>` だけを安全な HAST ノードへ変換する */
export function remarkSafeDetails() {
  return (tree: MdastNode): void => {
    if (Array.isArray(tree.children)) {
      tree.children = transformDetailsInChildren(tree.children);
    }
  };
}

function findClosingHighlight(text: string, fromIndex: number): number {
  let cursor = fromIndex;
  while (cursor < text.length) {
    const end = text.indexOf('==', cursor);
    if (end === -1) {
      return -1;
    }
    if (text[end + 2] === '=') {
      cursor = end + 1;
      continue;
    }
    return end;
  }
  return -1;
}

function splitExtendedInlineText(value: string): MdastNode[] {
  const nodes: MdastNode[] = [];
  let plainStart = 0;
  let i = 0;

  const flushPlain = (end: number): void => {
    if (end > plainStart) {
      nodes.push({ type: 'text', value: value.slice(plainStart, end) });
    }
  };

  while (i < value.length) {
    if (value[i] === '\\' && i + 1 < value.length) {
      i += 2;
      continue;
    }

    if (value[i] === '=' && value[i + 1] === '=' && value[i - 1] !== '=' && value[i + 2] !== '=') {
      const closeIdx = findClosingHighlight(value, i + 2);
      if (closeIdx > i + 2) {
        const inner = value.slice(i + 2, closeIdx);
        if (!/[\r\n]/.test(inner) && !/^\s|\s$/.test(inner) && !inner.startsWith('=')) {
          flushPlain(i);
          nodes.push({
            type: 'highlightInline',
            data: {
              hName: 'mark',
              hProperties: {
                className: ['markdown-highlight'],
              },
            },
            children: [{ type: 'text', value: inner }],
          });
          i = closeIdx + 2;
          plainStart = i;
          continue;
        }
      }
    }

    if (
      value[i] === '^' &&
      value[i - 1] !== '^' &&
      value[i - 1] !== '[' &&
      value[i + 1] !== '^'
    ) {
      const closeIdx = value.indexOf('^', i + 1);
      if (closeIdx > i + 1 && value[closeIdx + 1] !== '^') {
        const inner = value.slice(i + 1, closeIdx);
        if (inner.length > 0 && !/[\s\r\n]/.test(inner)) {
          flushPlain(i);
          nodes.push({
            type: 'superscriptInline',
            data: {
              hName: 'sup',
            },
            children: [{ type: 'text', value: inner }],
          });
          i = closeIdx + 1;
          plainStart = i;
          continue;
        }
      }
    }

    if (
      value[i] === '~' &&
      value[i - 1] !== '~' &&
      value[i + 1] !== '~'
    ) {
      const closeIdx = value.indexOf('~', i + 1);
      if (closeIdx > i + 1 && value[closeIdx + 1] !== '~') {
        const inner = value.slice(i + 1, closeIdx);
        if (inner.length > 0 && !/[\s\r\n]/.test(inner)) {
          flushPlain(i);
          nodes.push({
            type: 'subscriptInline',
            data: {
              hName: 'sub',
            },
            children: [{ type: 'text', value: inner }],
          });
          i = closeIdx + 1;
          plainStart = i;
          continue;
        }
      }
    }

    i += 1;
  }

  flushPlain(value.length);
  return nodes;
}

function transformInlineChildren(node: MdastNode): void {
  if (!Array.isArray(node.children) || SKIP_INLINE_PARENT_TYPES.has(node.type)) {
    return;
  }

  const nextChildren: MdastNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string') {
      const splitNodes = splitExtendedInlineText(child.value);
      nextChildren.push(...splitNodes);
    } else {
      transformInlineChildren(child);
      nextChildren.push(child);
    }
  }
  node.children = nextChildren;
}

/** `==強調==`, `^上付き^`, `~下付き~` を安全なインライン要素へ変換する */
export function remarkExtendedInline() {
  return (tree: MdastNode): void => {
    transformInlineChildren(tree);
  };
}

interface CollectedHeading {
  id: string;
  depth: number;
  text: string;
}

function assignHeadingIds(
  node: MdastNode,
  slugger: ReturnType<typeof createHeadingSlugger>,
  collected: CollectedHeading[]
): void {
  if (node.type === 'heading' && typeof node.depth === 'number') {
    const text = extractMdastPlainText(node).trim();
    if (text) {
      const id = slugger.slug(text);
      node.data = {
        ...(node.data ?? {}),
        hProperties: {
          ...(node.data?.hProperties ?? {}),
          id,
        },
      };
      collected.push({ id, depth: node.depth, text });
    }
    return;
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      assignHeadingIds(child, slugger, collected);
    }
  }
}

function buildTocNode(headings: CollectedHeading[]): MdastNode {
  const items: MdastNode[] = headings.map((heading) => ({
    type: 'tocItem',
    data: {
      hName: 'li',
      hProperties: {
        className: ['markdown-toc-item', `markdown-toc-level-${heading.depth}`],
      },
    },
    children: [
      {
        type: 'link',
        url: `#${heading.id}`,
        children: [{ type: 'text', value: heading.text }],
      },
    ],
  }));

  return {
    type: 'tocNav',
    data: {
      hName: 'nav',
      hProperties: {
        className: ['markdown-toc'],
        'aria-label': 'Table of contents',
      },
    },
    children: [
      {
        type: 'tocList',
        data: {
          hName: 'ul',
          hProperties: {
            className: ['markdown-toc-list'],
          },
        },
        children: items,
      },
    ],
  };
}

function replaceTocMarkers(node: MdastNode, headings: CollectedHeading[]): void {
  if (!Array.isArray(node.children)) {
    return;
  }

  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    if (
      child.type === 'paragraph' &&
      extractMdastPlainText(child).trim().toUpperCase() === '[TOC]'
    ) {
      node.children[i] = buildTocNode(headings);
      continue;
    }
    replaceTocMarkers(child, headings);
  }
}

/** 全見出しに一意の id 属性を付与し、`[TOC]` 段落を自動生成目次へ置換する */
export function remarkTocAndHeadingIds() {
  return (tree: MdastNode): void => {
    const slugger = createHeadingSlugger();
    const collected: CollectedHeading[] = [];
    assignHeadingIds(tree, slugger, collected);
    replaceTocMarkers(tree, collected);
  };
}

interface RemarkTextNodeLike {
  value?: string;
}

interface RemarkParentLike {
  type?: string;
}

interface RemarkStringifyStateLike {
  safe: (value: string, config: { before: string; after: string }) => string;
}

interface RemarkStringifyInfoLike {
  before: string;
  after: string;
}

const UNESCAPE_SINGLE_TILDE_RE = /(^|[^\\])((?:\\\\)*)((?:\\~)+)/g;
const ALERT_TEXT_PREFIX_RE =
  /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?=[ \t]*(?:\r?\n|$))/i;

function restoreSingleTildeEscapes(serialized: string): string {
  return serialized.replace(
    UNESCAPE_SINGLE_TILDE_RE,
    (full, lead: string, evenSlashes: string, escapedTildes: string) =>
      escapedTildes === '\\~' ? `${lead}${evenSlashes}~` : full
  );
}

/**
 * Milkdownシリアライズ時に `[TOC]` や `> [!NOTE]` マーカー、単一チルダ `~sub~` へ不要なバックスラッシュが付くのを防ぐ。
 */
export function extendedMarkdownTextRemarkHandler(
  node: RemarkTextNodeLike,
  parent: RemarkParentLike | undefined,
  state: RemarkStringifyStateLike,
  info: RemarkStringifyInfoLike
): string {
  const val = String(node?.value ?? '');
  if (parent?.type === 'paragraph') {
    if (val.trim().toUpperCase() === '[TOC]') {
      return val;
    }
    const alertMatch = ALERT_TEXT_PREFIX_RE.exec(val);
    if (alertMatch) {
      const prefix = alertMatch[0];
      const rest = val.slice(prefix.length);
      if (!rest) {
        return prefix;
      }
      const serializedRest = state.safe(rest, {
        before: prefix.slice(-1),
        after: info.after,
      });
      return prefix + restoreSingleTildeEscapes(serializedRest);
    }
  }
  return restoreSingleTildeEscapes(
    state.safe(val, { before: info.before, after: info.after })
  );
}

interface HastNodeLike {
  type?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  position?: { start?: { line?: number } };
  children?: HastNodeLike[];
}

const SOURCE_LINE_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'table',
  'tr',
  'hr',
  'div',
  'details',
]);

function applySourceLineToHast(node: HastNodeLike): void {
  if (
    node.type === 'element' &&
    typeof node.tagName === 'string' &&
    SOURCE_LINE_TAGS.has(node.tagName)
  ) {
    const startLine = node.position?.start?.line;
    if (typeof startLine === 'number' && startLine >= 1) {
      if (!node.properties) {
        node.properties = {};
      }
      if (node.properties['data-source-line'] === undefined) {
        node.properties['data-source-line'] = startLine;
      }
    }
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      applySourceLineToHast(child);
    }
  }
}

/** プレビューのブロック要素へ元Markdownの開始行番号 (`data-source-line`) を付与する */
export function rehypeSourceLine() {
  return (tree: HastNodeLike): void => {
    applySourceLineToHast(tree);
  };
}
