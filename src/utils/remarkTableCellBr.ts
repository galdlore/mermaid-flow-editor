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

function replaceBrHtmlInTableCellChildren(nodes: MdastNodeLike[]): void {
  for (let i = 0; i < nodes.length; i += 1) {
    const child = nodes[i];
    if (
      child.type === 'html' &&
      typeof child.value === 'string' &&
      BR_HTML_RE.test(child.value.trim())
    ) {
      nodes[i] = { type: 'break' };
      continue;
    }
    if (Array.isArray(child.children)) {
      replaceBrHtmlInTableCellChildren(child.children);
    }
  }
}

function visitMdastForTableCellBr(node: MdastNodeLike): void {
  if (node.type === 'tableCell') {
    if (Array.isArray(node.children)) {
      replaceBrHtmlInTableCellChildren(node.children);
    }
    return;
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      visitMdastForTableCellBr(child);
    }
  }
}

/**
 * MarkdownのtableCell配下にある `<br>` HTMLノードだけを安全な `break` ノードへ変換するremarkプラグイン。
 * 表セル外のHTMLは一切変換しない。
 */
export function remarkTableCellBr() {
  return (tree: MdastNodeLike): void => {
    visitMdastForTableCellBr(tree);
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
