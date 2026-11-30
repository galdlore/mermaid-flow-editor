export type AgentFlowDirection = 'TB' | 'TD' | 'BT' | 'LR' | 'RL';

export type AgentFlowNodeKind =
  | 'task'
  | 'tool'
  | 'input'
  | 'decision'
  | 'refdoc'
  | 'action';

export type AgentFlowEdgeKind = 'sequence' | 'failure' | 'reference';

export interface AgentFlowGroupData {
  id: string;
  title: string;
}

export interface AgentFlowConnectorData {
  id: string;
  title: string;
}

export interface AgentFlowNodeData {
  id: string;
  label: string;
  kind: AgentFlowNodeKind;
  flowId?: string;
}

export interface AgentFlowEdgeData {
  id: string;
  source: string;
  target: string;
  kind: AgentFlowEdgeKind;
  label?: string;
}

export interface AgentFlowDiagramData {
  diagramType: 'agentflow';
  title?: string;
  direction: AgentFlowDirection;
  flows: AgentFlowGroupData[];
  connectors: AgentFlowConnectorData[];
  nodes: AgentFlowNodeData[];
  edges: AgentFlowEdgeData[];
  comments?: string[];
}
