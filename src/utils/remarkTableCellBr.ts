interface MdastNodeLike {
  type: string;
  value?: string;
  children?: MdastNodeLike[];
}

export interface RemarkBreakHandlerState {
  stack: string[];
}

export interface RemarkBreakHandlerInfo {
  before: string;
}

const BR_HTML_RE = /^<br\s*\/?>$/i;
const BLOCK_BR_ONLY_RE = /^(?:<br\s*\/?>\s*)+$/i;
const BR_TAG_GLOBAL_RE = /<br\s*\/?>/gi;
const LEADING_NEWLINE_RE = /^\r?\n/;
const BLOCK_CONTAINER_TYPES = new Set(['root', 'blockquote', 'listItem', 'footnoteDefinition']);

function stripLeadingNewlineAfterBr(nodes: MdastNodeLike[], index: number): void {
  const nextNode = nodes[index + 1];
  if (!nextNode || nextNode.type !== 'text' || typeof nextNode.value !== 'string') {
    return;
  }
  if (!LEADING_NEWLINE_RE.test(nextNode.value)) {
    return;
  }
  const trimmed = nextNode.value.replace(LEADING_NEWLINE_RE, '');
  if (trimmed === '') {
    nodes.splice(index + 1, 1);
  } else {
    nextNode.value = trimmed;
  }
}

function replaceBrInInlineChildren(nodes: MdastNodeLike[]): void {
  for (let i = 0; i < nodes.length; i += 1) {
    const child = nodes[i];
    if (
      child.type === 'html' &&
      typeof child.value === 'string' &&
      BR_HTML_RE.test(child.value.trim())
    ) {
      nodes[i] = { type: 'break' };
      stripLeadingNewlineAfterBr(nodes, i);
      continue;
    }
    if (Array.isArray(child.children)) {
      visitMdastForBr(child);
    }
  }
}

function replaceBrInBlockChildren(nodes: MdastNodeLike[]): void {
  for (let i = 0; i < nodes.length; i += 1) {
    const child = nodes[i];
    if (
      child.type === 'html' &&
      typeof child.value === 'string' &&
      BLOCK_BR_ONLY_RE.test(child.value.trim())
    ) {
      const matches = child.value.match(BR_TAG_GLOBAL_RE);
      const count = matches ? matches.length : 1;
      nodes[i] = {
        type: 'paragraph',
        children: Array.from({ length: count }, () => ({ type: 'break' })),
      };
      continue;
    }
    if (Array.isArray(child.children)) {
      visitMdastForBr(child);
    }
  }
}

function visitMdastForBr(node: MdastNodeLike): void {
  if (!Array.isArray(node.children)) {
    return;
  }
  if (BLOCK_CONTAINER_TYPES.has(node.type)) {
    replaceBrInBlockChildren(node.children);
    return;
  }
  replaceBrInInlineChildren(node.children);
}

/**
 * ドキュメント全体の `<br>` HTMLノードおよび単独 `<br>` ブロックだけを安全な `break` ノードへ変換するremarkプラグイン。
 * `<br>` 以外の生HTMLは一切変換しない。
 */
export function remarkTableCellBr() {
  return (tree: MdastNodeLike): void => {
    visitMdastForBr(tree);
  };
}

/**
 * tableCell内の `break` ノードを `<br>` として直列化し、セル外の改行は通常のMarkdown表現を保つハンドラ。
 */
export function tableCellBreakRemarkHandler(
  _node: unknown,
  _parent: unknown,
  state: RemarkBreakHandlerState,
  info: RemarkBreakHandlerInfo
): string {
  if (state.stack.includes('tableCell')) {
    return '<br>';
  }
  if (state.stack.includes('heading')) {
    return /[\t ]/.test(info.before) ? '' : ' ';
  }
  return '\\\n';
}

export function createTableCellBreakHandler() {
  return tableCellBreakRemarkHandler;
}
