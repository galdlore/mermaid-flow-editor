import type { Language } from '../locales/types.ts';
import type {
  AgentFlowConnectorData,
  AgentFlowDiagramData,
  AgentFlowDirection,
  AgentFlowEdgeData,
  AgentFlowEdgeKind,
  AgentFlowGroupData,
  AgentFlowNodeData,
  AgentFlowNodeKind,
} from '../types/editor.ts';
import {
  allocateUniqueId,
  extractGuiStateJson,
  formatGuiStateLine,
  sanitizeSingleLineComment,
  sanitizeYamlSingleQuoted,
  unquoteYamlString,
} from './mermaidEnvelope.ts';

export const AGENTFLOW_DIRECTION_OPTIONS: ReadonlyArray<AgentFlowDirection> = [
  'TB',
  'TD',
  'BT',
  'LR',
  'RL',
];

export const AGENTFLOW_NODE_KIND_OPTIONS: ReadonlyArray<AgentFlowNodeKind> = [
  'task',
  'tool',
  'input',
  'decision',
  'refdoc',
  'action',
];

export const AGENTFLOW_EDGE_KIND_OPTIONS: ReadonlyArray<AgentFlowEdgeKind> = [
  'sequence',
  'failure',
  'reference',
];

const DIRECTION_SET = new Set<string>(AGENTFLOW_DIRECTION_OPTIONS);
const NODE_KIND_SET = new Set<string>(AGENTFLOW_NODE_KIND_OPTIONS);
const EDGE_KIND_SET = new Set<string>(AGENTFLOW_EDGE_KIND_OPTIONS);

const AGENTFLOW_SHAPE_ALIAS_MAP: Record<string, AgentFlowNodeKind> = {
  task: 'task',
  roundedrect: 'task',
  rect: 'task',
  squarerect: 'task',
  round: 'task',
  tool: 'tool',
  subroutine: 'tool',
  subprocess: 'tool',
  subproc: 'tool',
  'framed-rectangle': 'tool',
  input: 'input',
  'lean-right': 'input',
  lean_right: 'input',
  decision: 'decision',
  diamond: 'decision',
  refdoc: 'refdoc',
  'lin-doc': 'refdoc',
  'lined-document': 'refdoc',
  action: 'action',
  hexagon: 'action',
  hex: 'action',
};

const RESERVED_AGENTFLOW_IDS = new Set([
  'end',
  'flow',
  'connector',
  'connectors',
  'global',
  'direction',
  'style',
  'linkstyle',
  'classdef',
  'class',
  'click',
  'default',
  'agentflow',
]);

export function sanitizeAgentFlowId(raw: string, fallback = 'af_item'): string {
  const ascii = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+/, '');
  let base = ascii || fallback;
  if (!/^[a-zA-Z]/.test(base)) {
    base = `af_${base}`;
  }
  if (RESERVED_AGENTFLOW_IDS.has(base.toLowerCase())) {
    base = `af_${base}`;
  }
  return base;
}

function sanitizeAgentFlowText(raw: string, fallback: string): string {
  const cleaned = raw.replace(/["\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

function normalizeNodeKind(raw?: string): AgentFlowNodeKind {
  if (!raw) {
    return 'task';
  }
  const lower = raw.trim().toLowerCase();
  if (NODE_KIND_SET.has(lower)) {
    return lower as AgentFlowNodeKind;
  }
  return AGENTFLOW_SHAPE_ALIAS_MAP[lower] ?? 'task';
}

export function createDefaultAgentFlowData(
  lang: Language = 'ja'
): AgentFlowDiagramData {
  if (lang === 'en') {
    return {
      diagramType: 'agentflow',
      direction: 'TB',
      flows: [{ id: 'triageFlow', title: 'Support Triage' }],
      connectors: [{ id: 'slackConn', title: 'Slack Webhook' }],
      nodes: [
        { id: 'userInput', label: 'Customer Inquiry', kind: 'input', flowId: 'triageFlow' },
        { id: 'classifyTask', label: 'Classify Intent', kind: 'task', flowId: 'triageFlow' },
        { id: 'needEscalation', label: 'Needs Escalation?', kind: 'decision', flowId: 'triageFlow' },
        { id: 'kbSearch', label: 'Search Knowledge Base', kind: 'tool' },
        { id: 'policyDoc', label: 'Escalation Policy', kind: 'refdoc' },
        { id: 'replyAction', label: 'Send Draft Reply', kind: 'action' },
      ],
      edges: [
        { id: 'af_edge_1', source: 'slackConn', target: 'userInput', kind: 'sequence', label: 'Trigger' },
        { id: 'af_edge_2', source: 'userInput', target: 'classifyTask', kind: 'sequence' },
        { id: 'af_edge_3', source: 'classifyTask', target: 'needEscalation', kind: 'sequence' },
        { id: 'af_edge_4', source: 'needEscalation', target: 'kbSearch', kind: 'sequence', label: 'No' },
        { id: 'af_edge_5', source: 'needEscalation', target: 'replyAction', kind: 'failure', label: 'Timeout' },
        { id: 'af_edge_6', source: 'kbSearch', target: 'replyAction', kind: 'sequence' },
        { id: 'af_edge_7', source: 'needEscalation', target: 'policyDoc', kind: 'reference' },
      ],
    };
  }

  return {
    diagramType: 'agentflow',
    direction: 'TB',
    flows: [{ id: 'triageFlow', title: '問い合わせ一次対応' }],
    connectors: [{ id: 'slackConn', title: 'Slack連携' }],
    nodes: [
      { id: 'userInput', label: '問い合わせ入力', kind: 'input', flowId: 'triageFlow' },
      { id: 'classifyTask', label: '意図の分類', kind: 'task', flowId: 'triageFlow' },
      { id: 'needEscalation', label: 'エスカレーション判定', kind: 'decision', flowId: 'triageFlow' },
      { id: 'kbSearch', label: 'ナレッジ検索ツール', kind: 'tool' },
      { id: 'policyDoc', label: '対応ポリシー文書', kind: 'refdoc' },
      { id: 'replyAction', label: '回答案を送信', kind: 'action' },
    ],
    edges: [
      { id: 'af_edge_1', source: 'slackConn', target: 'userInput', kind: 'sequence', label: '受信' },
      { id: 'af_edge_2', source: 'userInput', target: 'classifyTask', kind: 'sequence' },
      { id: 'af_edge_3', source: 'classifyTask', target: 'needEscalation', kind: 'sequence' },
      { id: 'af_edge_4', source: 'needEscalation', target: 'kbSearch', kind: 'sequence', label: '自動対応' },
      { id: 'af_edge_5', source: 'needEscalation', target: 'replyAction', kind: 'failure', label: 'タイムアウト' },
      { id: 'af_edge_6', source: 'kbSearch', target: 'replyAction', kind: 'sequence' },
      { id: 'af_edge_7', source: 'needEscalation', target: 'policyDoc', kind: 'reference' },
    ],
  };
}

function normalizeAgentFlowData(raw: AgentFlowDiagramData): AgentFlowDiagramData {
  const direction: AgentFlowDirection = DIRECTION_SET.has(raw.direction)
    ? raw.direction
    : 'TB';
  const usedIds = new Set<string>();
  const flowIdMap = new Map<string, string>();
  const endpointIdMap = new Map<string, string>();

  const flows: AgentFlowGroupData[] = [];
  for (let i = 0; i < raw.flows.length; i++) {
    const f = raw.flows[i];
    const id = allocateUniqueId(sanitizeAgentFlowId(f.id, `flow_${i + 1}`), usedIds);
    flowIdMap.set(f.id, id);
    flows.push({
      id,
      title: sanitizeAgentFlowText(f.title, `Flow ${i + 1}`),
    });
  }

  const connectors: AgentFlowConnectorData[] = [];
  for (let i = 0; i < raw.connectors.length; i++) {
    const c = raw.connectors[i];
    const id = allocateUniqueId(sanitizeAgentFlowId(c.id, `conn_${i + 1}`), usedIds);
    endpointIdMap.set(c.id, id);
    connectors.push({
      id,
      title: sanitizeAgentFlowText(c.title, `Connector ${i + 1}`),
    });
  }

  const validFlowIds = new Set(flows.map((f) => f.id));
  const nodes: AgentFlowNodeData[] = [];
  for (let i = 0; i < raw.nodes.length; i++) {
    const n = raw.nodes[i];
    const id = allocateUniqueId(sanitizeAgentFlowId(n.id, `node_${i + 1}`), usedIds);
    endpointIdMap.set(n.id, id);
    const mappedFlowId = n.flowId ? flowIdMap.get(n.flowId) ?? n.flowId : undefined;
    const flowId = mappedFlowId && validFlowIds.has(mappedFlowId) ? mappedFlowId : undefined;
    nodes.push({
      id,
      label: sanitizeAgentFlowText(n.label, `Node ${i + 1}`),
      kind: normalizeNodeKind(n.kind),
      ...(flowId ? { flowId } : {}),
    });
  }

  const usedEdgeIds = new Set<string>();
  const edges: AgentFlowEdgeData[] = [];
  for (let i = 0; i < raw.edges.length; i++) {
    const e = raw.edges[i];
    const source = endpointIdMap.get(e.source);
    const target = endpointIdMap.get(e.target);
    if (!source || !target) {
      continue;
    }
    const kind: AgentFlowEdgeKind = EDGE_KIND_SET.has(e.kind) ? e.kind : 'sequence';
    const label =
      kind !== 'reference' && e.label
        ? sanitizeAgentFlowText(e.label, '')
        : '';
    const id = allocateUniqueId(
      sanitizeAgentFlowId(e.id || `af_edge_${i + 1}`, `af_edge_${i + 1}`),
      usedEdgeIds
    );
    edges.push({
      id,
      source,
      target,
      kind,
      ...(label ? { label } : {}),
    });
  }

  const comments = (raw.comments ?? [])
    .map((c) => sanitizeSingleLineComment(c))
    .filter(Boolean);
  const title = raw.title ? raw.title.replace(/[\r\n]+/g, ' ').trim() : undefined;

  return {
    diagramType: 'agentflow',
    ...(title ? { title } : {}),
    direction,
    flows,
    connectors,
    nodes,
    edges,
    ...(comments.length > 0 ? { comments } : {}),
  };
}

export function generateAgentFlowCode(rawData: AgentFlowDiagramData): string {
  const data = normalizeAgentFlowData(rawData);
  const lines: string[] = [];

  if (data.title) {
    lines.push('---');
    lines.push(`title: '${sanitizeYamlSingleQuoted(data.title)}'`);
    lines.push('---');
  }

  lines.push(`agentflow ${data.direction}`);

  for (const comment of data.comments ?? []) {
    lines.push(`  %% ${comment}`);
  }

  for (const conn of data.connectors) {
    lines.push(`  connector ${conn.id}["${conn.title}"]`);
  }

  const nodesByFlow = new Map<string, AgentFlowNodeData[]>();
  const standaloneNodes: AgentFlowNodeData[] = [];
  for (const node of data.nodes) {
    if (node.flowId) {
      const bucket = nodesByFlow.get(node.flowId) ?? [];
      bucket.push(node);
      nodesByFlow.set(node.flowId, bucket);
    } else {
      standaloneNodes.push(node);
    }
  }

  for (const flow of data.flows) {
    const members = nodesByFlow.get(flow.id) ?? [];
    if (members.length === 0) {
      continue;
    }
    lines.push(`  flow ${flow.id}["${flow.title}"]`);
    for (const node of members) {
      lines.push(`    ${node.id}@{ shape: ${node.kind}, label: "${node.label}" }`);
    }
    lines.push('  end');
  }

  for (const node of standaloneNodes) {
    lines.push(`  ${node.id}@{ shape: ${node.kind}, label: "${node.label}" }`);
  }

  for (const edge of data.edges) {
    if (edge.kind === 'reference') {
      lines.push(`  ${edge.source} -.- ${edge.target}`);
    } else if (edge.kind === 'failure') {
      lines.push(
        edge.label
          ? `  ${edge.source} --x|"${edge.label}"| ${edge.target}`
          : `  ${edge.source} --x ${edge.target}`
      );
    } else {
      lines.push(
        edge.label
          ? `  ${edge.source} -->|"${edge.label}"| ${edge.target}`
          : `  ${edge.source} --> ${edge.target}`
      );
    }
  }

  lines.push(formatGuiStateLine(data));
  return lines.join('\n');
}

function isValidAgentFlowGuiState(val: unknown): val is AgentFlowDiagramData {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    return false;
  }
  const rec = val as Record<string, unknown>;
  return (
    rec.diagramType === 'agentflow' &&
    Array.isArray(rec.nodes) &&
    Array.isArray(rec.edges)
  );
}

function stripOuterQuotes(raw: string): string {
  const t = raw.trim();
  if (
    (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
    (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
  ) {
    return t.slice(1, -1);
  }
  return t;
}

function parseVertexExpr(
  token: string
): { id: string; label?: string; kind?: AgentFlowNodeKind } | null {
  const t = token.trim();
  if (!t) return null;

  const metaMatch = t.match(/^([a-zA-Z0-9_-]+)@\{([\s\S]+)\}$/);
  if (metaMatch) {
    const id = metaMatch[1];
    const body = metaMatch[2];
    const shapeMatch = body.match(/shape\s*:\s*["']?([a-zA-Z0-9_-]+)["']?/i);
    const labelMatch = body.match(/label\s*:\s*(?:"([^"]*)"|'([^']*)'|([^,}\n]+))/i);
    const label = labelMatch ? (labelMatch[1] ?? labelMatch[2] ?? labelMatch[3] ?? '').trim() : undefined;
    return {
      id,
      ...(label ? { label } : {}),
      kind: normalizeNodeKind(shapeMatch?.[1]),
    };
  }

  const subMatch = t.match(/^([a-zA-Z0-9_-]+)\[\[([\s\S]+)\]\]$/);
  if (subMatch) {
    return { id: subMatch[1], label: stripOuterQuotes(subMatch[2]), kind: 'tool' };
  }

  const hexMatch = t.match(/^([a-zA-Z0-9_-]+)\{\{([\s\S]+)\}\}$/);
  if (hexMatch) {
    return { id: hexMatch[1], label: stripOuterQuotes(hexMatch[2]), kind: 'action' };
  }

  const diamondMatch = t.match(/^([a-zA-Z0-9_-]+)\{([\s\S]+)\}$/);
  if (diamondMatch) {
    return { id: diamondMatch[1], label: stripOuterQuotes(diamondMatch[2]), kind: 'decision' };
  }

  const leanMatch = t.match(/^([a-zA-Z0-9_-]+)\[\/([\s\S]+)\/\]$/);
  if (leanMatch) {
    return { id: leanMatch[1], label: stripOuterQuotes(leanMatch[2]), kind: 'input' };
  }

  const roundMatch = t.match(/^([a-zA-Z0-9_-]+)\(([\s\S]+)\)$/);
  if (roundMatch) {
    return { id: roundMatch[1], label: stripOuterQuotes(roundMatch[2]), kind: 'task' };
  }

  const rectMatch = t.match(/^([a-zA-Z0-9_-]+)\[([\s\S]+)\]$/);
  if (rectMatch) {
    return { id: rectMatch[1], label: stripOuterQuotes(rectMatch[2]), kind: 'task' };
  }

  const bareMatch = t.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)$/);
  if (bareMatch) {
    return { id: bareMatch[1] };
  }

  return null;
}

export function parseAgentFlowCodeToGuiData(code: string): AgentFlowDiagramData {
  const lines = code.split(/\r?\n/);
  const guiState = extractGuiStateJson<AgentFlowDiagramData>(
    lines,
    isValidAgentFlowGuiState
  );
  if (guiState) {
    return normalizeAgentFlowData({
      ...guiState,
      flows: Array.isArray(guiState.flows) ? guiState.flows : [],
      connectors: Array.isArray(guiState.connectors) ? guiState.connectors : [],
    });
  }

  let inFrontmatter = false;
  let title: string | undefined;
  let direction: AgentFlowDirection = 'TB';
  const flows: AgentFlowGroupData[] = [];
  const connectors: AgentFlowConnectorData[] = [];
  const connectorIds = new Set<string>();
  const nodeMap = new Map<string, AgentFlowNodeData>();
  const edges: AgentFlowEdgeData[] = [];
  const comments: string[] = [];
  const flowStack: string[] = [];

  const ensureNode = (
    rawId: string,
    label?: string,
    kind?: AgentFlowNodeKind,
    flowId?: string
  ): string => {
    const id = sanitizeAgentFlowId(rawId);
    if (connectorIds.has(id)) {
      return id;
    }
    const existing = nodeMap.get(id);
    if (existing) {
      if (label) existing.label = sanitizeAgentFlowText(label, existing.label);
      if (kind) existing.kind = kind;
      if (flowId && !existing.flowId) existing.flowId = flowId;
      return id;
    }
    nodeMap.set(id, {
      id,
      label: sanitizeAgentFlowText(label ?? id, id),
      kind: kind ?? 'task',
      ...(flowId ? { flowId } : {}),
    });
    return id;
  };

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (i === 0 && trimmed === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === '---') {
        inFrontmatter = false;
        continue;
      }
      const titleMatch = trimmed.match(/^title\s*:\s*(.+)$/i);
      if (titleMatch) {
        title = unquoteYamlString(titleMatch[1]);
      }
      continue;
    }

    if (!trimmed) continue;
    if (trimmed.startsWith('%%')) {
      const c = trimmed.replace(/^%%+/, '').trim();
      if (c && !c.startsWith('@gui-state:')) {
        comments.push(c);
      }
      continue;
    }

    const headerMatch = trimmed.match(/^agentflow(?:-beta)?(?:\s+(TB|TD|BT|LR|RL))?$/i);
    if (headerMatch) {
      if (headerMatch[1]) {
        const dir = headerMatch[1].toUpperCase();
        if (DIRECTION_SET.has(dir)) {
          direction = dir as AgentFlowDirection;
        }
      }
      continue;
    }

    const dirMatch = trimmed.match(/^direction\s+(TB|TD|BT|LR|RL)$/i);
    if (dirMatch) {
      const dir = dirMatch[1].toUpperCase();
      if (DIRECTION_SET.has(dir)) {
        direction = dir as AgentFlowDirection;
      }
      continue;
    }

    if (/^end$/i.test(trimmed)) {
      if (flowStack.length > 0) {
        flowStack.pop();
      }
      continue;
    }

    const flowMatch = trimmed.match(
      /^flow\s+([a-zA-Z0-9_-]+)(?:\s*\[\s*(?:"([^"]*)"|'([^']*)'|([^\]]*))\s*\])?$/i
    );
    if (flowMatch) {
      const fId = sanitizeAgentFlowId(flowMatch[1], `flow_${flows.length + 1}`);
      const fTitle = (flowMatch[2] ?? flowMatch[3] ?? flowMatch[4] ?? fId).trim();
      flows.push({ id: fId, title: sanitizeAgentFlowText(fTitle, fId) });
      flowStack.push(fId);
      continue;
    }

    const connMatch = trimmed.match(
      /^connector\s+([a-zA-Z0-9_-]+)(?:\s*\[\s*(?:"([^"]*)"|'([^']*)'|([^\]]*))\s*\])?/i
    );
    if (connMatch) {
      const cId = sanitizeAgentFlowId(connMatch[1], `conn_${connectors.length + 1}`);
      const cTitle = (connMatch[2] ?? connMatch[3] ?? connMatch[4] ?? cId).trim();
      connectors.push({ id: cId, title: sanitizeAgentFlowText(cTitle, cId) });
      connectorIds.add(cId);
      continue;
    }

    const edgeMatch = trimmed.match(
      /^(.+?)\s+(--x|-->|-\.-)(?:\|(?:"([^"]*)"|([^|]*))\|)?\s+(.+)$/
    );
    if (edgeMatch) {
      const srcParsed = parseVertexExpr(edgeMatch[1]);
      const op = edgeMatch[2];
      const lbl = (edgeMatch[3] ?? edgeMatch[4] ?? '').trim();
      const tgtParsed = parseVertexExpr(edgeMatch[5]);
      if (srcParsed && tgtParsed) {
        const currentFlow = flowStack[flowStack.length - 1];
        const source = ensureNode(srcParsed.id, srcParsed.label, srcParsed.kind, currentFlow);
        const target = ensureNode(tgtParsed.id, tgtParsed.label, tgtParsed.kind, currentFlow);
        const kind: AgentFlowEdgeKind =
          op === '--x' ? 'failure' : op === '-.-' ? 'reference' : 'sequence';
        edges.push({
          id: `af_edge_${edges.length + 1}`,
          source,
          target,
          kind,
          ...(kind !== 'reference' && lbl ? { label: sanitizeAgentFlowText(lbl, '') } : {}),
        });
      }
      continue;
    }

    const vertexParsed = parseVertexExpr(trimmed);
    if (vertexParsed) {
      const currentFlow = flowStack[flowStack.length - 1];
      ensureNode(vertexParsed.id, vertexParsed.label, vertexParsed.kind, currentFlow);
    }
  }

  return normalizeAgentFlowData({
    diagramType: 'agentflow',
    ...(title ? { title } : {}),
    direction,
    flows,
    connectors,
    nodes: [...nodeMap.values()],
    edges,
    comments,
  });
}
