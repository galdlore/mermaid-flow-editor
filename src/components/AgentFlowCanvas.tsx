import { GitBranch, Link2, Plus, Workflow } from 'lucide-react';
import { useI18n } from '../i18n';
import { allocateUniqueId } from '../utils/mermaidEnvelope';
import type { AgentFlowDiagramData } from '../types/editor';

export interface AgentFlowCanvasProps {
  agentflowData: AgentFlowDiagramData;
  selectedItemId: string | null;
  onChange: (next: AgentFlowDiagramData) => void;
  onSelectItem: (id: string | null) => void;
}

export default function AgentFlowCanvas({
  agentflowData,
  selectedItemId,
  onChange,
  onSelectItem,
}: AgentFlowCanvasProps) {
  const { t } = useI18n();
  const af = t.inspector.agentflow;

  const endpoints = [
    ...agentflowData.connectors.map((c) => ({ id: c.id, label: c.title })),
    ...agentflowData.nodes.map((n) => ({ id: n.id, label: n.label })),
  ];
  const labelById = new Map(endpoints.map((ep) => [ep.id, ep.label]));

  const usedNodeAndConnIds = (): Set<string> =>
    new Set([
      ...agentflowData.flows.map((f) => f.id),
      ...agentflowData.connectors.map((c) => c.id),
      ...agentflowData.nodes.map((n) => n.id),
    ]);

  const handleAddNode = (): void => {
    const id = allocateUniqueId(
      `step_${agentflowData.nodes.length + 1}`,
      usedNodeAndConnIds()
    );
    const num = agentflowData.nodes.length + 1;
    const activeFlow =
      agentflowData.flows.find((f) => f.id === selectedItemId)?.id ??
      agentflowData.nodes.find((n) => n.id === selectedItemId)?.flowId;

    onChange({
      ...agentflowData,
      nodes: [
        ...agentflowData.nodes,
        {
          id,
          label: af.defaultNodeLabel(num),
          kind: 'task',
          ...(activeFlow ? { flowId: activeFlow } : {}),
        },
      ],
    });
    onSelectItem(id);
  };

  const handleAddFlow = (): void => {
    const id = allocateUniqueId(
      `flow_${agentflowData.flows.length + 1}`,
      usedNodeAndConnIds()
    );
    const num = agentflowData.flows.length + 1;
    onChange({
      ...agentflowData,
      flows: [
        ...agentflowData.flows,
        {
          id,
          title: af.defaultFlowTitle(num),
        },
      ],
    });
    onSelectItem(id);
  };

  const handleAddConnector = (): void => {
    const id = allocateUniqueId(
      `conn_${agentflowData.connectors.length + 1}`,
      usedNodeAndConnIds()
    );
    const num = agentflowData.connectors.length + 1;
    onChange({
      ...agentflowData,
      connectors: [
        ...agentflowData.connectors,
        {
          id,
          title: af.defaultConnectorTitle(num),
        },
      ],
    });
    onSelectItem(id);
  };

  const handleAddEdge = (): void => {
    if (endpoints.length < 2) return;
    const usedEdgeIds = new Set(agentflowData.edges.map((e) => e.id));
    const id = allocateUniqueId(
      `af_edge_${agentflowData.edges.length + 1}`,
      usedEdgeIds
    );
    const source =
      selectedItemId && labelById.has(selectedItemId)
        ? selectedItemId
        : endpoints[0].id;
    const target = endpoints.find((ep) => ep.id !== source) ?? endpoints[1];
    onChange({
      ...agentflowData,
      edges: [
        ...agentflowData.edges,
        {
          id,
          source,
          target: target.id,
          kind: 'sequence',
        },
      ],
    });
  };

  const standaloneNodes = agentflowData.nodes.filter(
    (n) => !n.flowId || !agentflowData.flows.some((f) => f.id === n.flowId)
  );

  const hasAnyItem =
    agentflowData.nodes.length > 0 ||
    agentflowData.flows.length > 0 ||
    agentflowData.connectors.length > 0;

  return (
    <div className="agentflow-canvas">
      <div className="systems-toolbar">
        <button
          type="button"
          className="btn-primary btn-xs"
          onClick={handleAddNode}
        >
          <Plus size={13} />
          <span>{af.addNodeBtn}</span>
        </button>
        <button
          type="button"
          className="btn-secondary btn-xs"
          onClick={handleAddFlow}
        >
          <Workflow size={13} />
          <span>{af.addFlowBtn}</span>
        </button>
        <button
          type="button"
          className="btn-secondary btn-xs"
          onClick={handleAddConnector}
        >
          <Link2 size={13} />
          <span>{af.addConnectorBtn}</span>
        </button>
        <button
          type="button"
          className="btn-secondary btn-xs"
          disabled={endpoints.length < 2}
          onClick={handleAddEdge}
        >
          <GitBranch size={13} />
          <span>{af.addEdgeBtn}</span>
        </button>
      </div>

      <div className="systems-canvas-scroll">
        {agentflowData.title && (
          <div className="systems-title-banner">{agentflowData.title}</div>
        )}

        {!hasAnyItem ? (
          <div className="systems-empty-state">{af.emptyItems}</div>
        ) : (
          <>
            {agentflowData.connectors.length > 0 && (
              <>
                <div className="systems-section-heading">
                  {af.connectorsHeading}
                </div>
                <div className="requirement-grid">
                  {agentflowData.connectors.map((conn) => (
                    <button
                      key={conn.id}
                      type="button"
                      className={`requirement-card is-element ${
                        selectedItemId === conn.id ? 'is-selected' : ''
                      }`}
                      onClick={() => onSelectItem(conn.id)}
                    >
                      <div className="requirement-card-head">
                        <span className="agentflow-kind-pill" data-kind="connector">
                          {af.connectorBadge}
                        </span>
                        <span className="requirement-kind-tag">{conn.id}</span>
                      </div>
                      <div className="requirement-card-name">{conn.title}</div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {agentflowData.flows.map((flow) => {
              const members = agentflowData.nodes.filter(
                (n) => n.flowId === flow.id
              );
              return (
                <div
                  key={flow.id}
                  className={`agentflow-flow-group ${
                    selectedItemId === flow.id ? 'is-selected' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="agentflow-flow-header"
                    onClick={() => onSelectItem(flow.id)}
                  >
                    <span className="agentflow-kind-pill" data-kind="flow">
                      {af.flowBadge}
                    </span>
                    <span className="agentflow-flow-title">{flow.title}</span>
                  </button>
                  {members.length === 0 ? (
                    <div className="agentflow-empty-group">
                      {af.emptyFlowGroup}
                    </div>
                  ) : (
                    <div className="requirement-grid">
                      {members.map((node) => (
                        <button
                          key={node.id}
                          type="button"
                          className={`requirement-card ${
                            selectedItemId === node.id ? 'is-selected' : ''
                          }`}
                          onClick={() => onSelectItem(node.id)}
                        >
                          <div className="requirement-card-head">
                            <span
                              className="agentflow-kind-pill"
                              data-kind={node.kind}
                            >
                              {af.nodeKinds[node.kind]}
                            </span>
                            <span className="requirement-kind-tag">
                              {node.id}
                            </span>
                          </div>
                          <div className="requirement-card-name">
                            {node.label}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {standaloneNodes.length > 0 && (
              <>
                <div className="systems-section-heading">
                  {af.standaloneNodesHeading}
                </div>
                <div className="requirement-grid">
                  {standaloneNodes.map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      className={`requirement-card ${
                        selectedItemId === node.id ? 'is-selected' : ''
                      }`}
                      onClick={() => onSelectItem(node.id)}
                    >
                      <div className="requirement-card-head">
                        <span
                          className="agentflow-kind-pill"
                          data-kind={node.kind}
                        >
                          {af.nodeKinds[node.kind]}
                        </span>
                        <span className="requirement-kind-tag">{node.id}</span>
                      </div>
                      <div className="requirement-card-name">{node.label}</div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {agentflowData.edges.length > 0 && (
              <>
                <div className="systems-section-heading">{af.edgesSection}</div>
                <div className="requirement-relations-bar">
                  {agentflowData.edges.map((edge) => {
                    const arrowSymbol =
                      edge.kind === 'failure'
                        ? '--x'
                        : edge.kind === 'reference'
                          ? '-.-'
                          : '-->';
                    return (
                      <button
                        key={edge.id}
                        type="button"
                        className="requirement-rel-chip"
                        onClick={() => onSelectItem(edge.source)}
                      >
                        {labelById.get(edge.source) ?? edge.source}{' '}
                        {arrowSymbol}
                        {edge.label ? ` "${edge.label}"` : ''}{' '}
                        {labelById.get(edge.target) ?? edge.target}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
