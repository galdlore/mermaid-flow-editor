import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n';
import GuardedInput from './GuardedInput';
import { InspectorCollapsibleSection } from './InspectorCollapsibleSection';
import {
  InspectorBulkControls,
  InspectorCommentsSection,
} from './InspectorCommon';
import { FORBIDDEN_AGENTFLOW_TEXT_CHARS_REGEX } from '../utils/inputSafeguard';
import { allocateUniqueId } from '../utils/mermaidEnvelope';
import {
  AGENTFLOW_DIRECTION_OPTIONS,
  AGENTFLOW_EDGE_KIND_OPTIONS,
  AGENTFLOW_NODE_KIND_OPTIONS,
} from '../utils/agentflowConverter';
import type {
  AgentFlowConnectorData,
  AgentFlowDiagramData,
  AgentFlowDirection,
  AgentFlowEdgeData,
  AgentFlowEdgeKind,
  AgentFlowGroupData,
  AgentFlowNodeData,
  AgentFlowNodeKind,
} from '../types/editor';

export interface AgentFlowInspectorProps {
  agentflowData: AgentFlowDiagramData;
  selectedItemId: string | null;
  onChange: (next: AgentFlowDiagramData) => void;
  onSelectItem: (id: string | null) => void;
}

type AgentFlowSectionKey = 'item' | 'edges' | 'settings' | 'comments';

export default function AgentFlowInspector({
  agentflowData,
  selectedItemId,
  onChange,
  onSelectItem,
}: AgentFlowInspectorProps) {
  const { t } = useI18n();
  const af = t.inspector.agentflow;
  const safeguard = t.inspector.safeguard;

  const selectedNode =
    agentflowData.nodes.find((n) => n.id === selectedItemId) ?? null;
  const selectedFlow =
    agentflowData.flows.find((f) => f.id === selectedItemId) ?? null;
  const selectedConnector =
    agentflowData.connectors.find((c) => c.id === selectedItemId) ?? null;

  const [openSections, setOpenSections] = useState<
    Record<AgentFlowSectionKey, boolean>
  >({
    item: true,
    edges: false,
    settings: false,
    comments: false,
  });

  useEffect(() => {
    if (selectedItemId) {
      setOpenSections((prev) => (prev.item ? prev : { ...prev, item: true }));
    }
  }, [selectedItemId]);

  const toggleSection = (key: AgentFlowSectionKey): void => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllSections = (open: boolean): void => {
    setOpenSections({
      item: open,
      edges: open,
      settings: open,
      comments: open,
    });
  };

  const allExpanded = Object.values(openSections).every(Boolean);

  const allEndpoints = [
    ...agentflowData.connectors.map((c) => ({ id: c.id, label: c.title })),
    ...agentflowData.nodes.map((n) => ({ id: n.id, label: n.label })),
  ];

  const updateNode = (patch: Partial<AgentFlowNodeData>): void => {
    if (!selectedNode) return;
    onChange({
      ...agentflowData,
      nodes: agentflowData.nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, ...patch } : n
      ),
    });
  };

  const updateFlow = (patch: Partial<AgentFlowGroupData>): void => {
    if (!selectedFlow) return;
    onChange({
      ...agentflowData,
      flows: agentflowData.flows.map((f) =>
        f.id === selectedFlow.id ? { ...f, ...patch } : f
      ),
    });
  };

  const updateConnector = (patch: Partial<AgentFlowConnectorData>): void => {
    if (!selectedConnector) return;
    onChange({
      ...agentflowData,
      connectors: agentflowData.connectors.map((c) =>
        c.id === selectedConnector.id ? { ...c, ...patch } : c
      ),
    });
  };

  const handleDeleteSelected = (): void => {
    if (selectedNode) {
      const nextNodes = agentflowData.nodes.filter(
        (n) => n.id !== selectedNode.id
      );
      const nextEdges = agentflowData.edges.filter(
        (e) => e.source !== selectedNode.id && e.target !== selectedNode.id
      );
      onChange({
        ...agentflowData,
        nodes: nextNodes,
        edges: nextEdges,
      });
      onSelectItem(
        nextNodes[0]?.id ??
          agentflowData.connectors[0]?.id ??
          agentflowData.flows[0]?.id ??
          null
      );
    } else if (selectedFlow) {
      const nextFlows = agentflowData.flows.filter(
        (f) => f.id !== selectedFlow.id
      );
      const nextNodes = agentflowData.nodes.map((n) =>
        n.flowId === selectedFlow.id ? { ...n, flowId: undefined } : n
      );
      onChange({
        ...agentflowData,
        flows: nextFlows,
        nodes: nextNodes,
      });
      onSelectItem(
        agentflowData.nodes[0]?.id ??
          agentflowData.connectors[0]?.id ??
          nextFlows[0]?.id ??
          null
      );
    } else if (selectedConnector) {
      const nextConnectors = agentflowData.connectors.filter(
        (c) => c.id !== selectedConnector.id
      );
      const nextEdges = agentflowData.edges.filter(
        (e) =>
          e.source !== selectedConnector.id && e.target !== selectedConnector.id
      );
      onChange({
        ...agentflowData,
        connectors: nextConnectors,
        edges: nextEdges,
      });
      onSelectItem(
        agentflowData.nodes[0]?.id ??
          nextConnectors[0]?.id ??
          agentflowData.flows[0]?.id ??
          null
      );
    }
  };

  const handleAddEdge = (): void => {
    if (allEndpoints.length < 2) return;
    const usedIds = new Set(agentflowData.edges.map((e) => e.id));
    const id = allocateUniqueId(
      `af_edge_${agentflowData.edges.length + 1}`,
      usedIds
    );
    onChange({
      ...agentflowData,
      edges: [
        ...agentflowData.edges,
        {
          id,
          source: allEndpoints[0].id,
          target: allEndpoints[1].id,
          kind: 'sequence',
        },
      ],
    });
  };

  const updateEdge = (id: string, patch: Partial<AgentFlowEdgeData>): void => {
    onChange({
      ...agentflowData,
      edges: agentflowData.edges.map((e) =>
        e.id === id ? { ...e, ...patch } : e
      ),
    });
  };

  return (
    <div className="inspector-panel">
      <InspectorBulkControls allExpanded={allExpanded} onSetAll={setAllSections} />

      <InspectorCollapsibleSection
        title={af.itemSection}
        isOpen={openSections.item}
        onToggle={() => toggleSection('item')}
      >
        {selectedNode ? (
          <>
            <div className="inspector-role-badge">{af.nodeBadge}</div>
            <label className="inspector-field">
              <span>{af.nodeLabelField}</span>
              <GuardedInput
                value={selectedNode.label}
                placeholder={af.nodeLabelPlaceholder}
                forbiddenRegex={FORBIDDEN_AGENTFLOW_TEXT_CHARS_REGEX}
                formatError={safeguard.agentflowTextErrorChars}
                onChangeValue={(label) => updateNode({ label })}
              />
            </label>

            <label className="inspector-field">
              <span>{af.nodeKindField}</span>
              <select
                value={selectedNode.kind}
                onChange={(e) =>
                  updateNode({ kind: e.target.value as AgentFlowNodeKind })
                }
              >
                {AGENTFLOW_NODE_KIND_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    {af.nodeKinds[k]}
                  </option>
                ))}
              </select>
            </label>

            <label className="inspector-field">
              <span>{af.nodeFlowField}</span>
              <select
                value={selectedNode.flowId ?? ''}
                onChange={(e) =>
                  updateNode({ flowId: e.target.value || undefined })
                }
              >
                <option value="">{af.noFlowOption}</option>
                {agentflowData.flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="btn-danger-outline"
              onClick={handleDeleteSelected}
            >
              <Trash2 size={14} />
              <span>{af.deleteNodeBtn}</span>
            </button>
          </>
        ) : selectedFlow ? (
          <>
            <div className="inspector-role-badge">{af.flowBadge}</div>
            <label className="inspector-field">
              <span>{af.flowTitleField}</span>
              <GuardedInput
                value={selectedFlow.title}
                placeholder={af.flowTitlePlaceholder}
                forbiddenRegex={FORBIDDEN_AGENTFLOW_TEXT_CHARS_REGEX}
                formatError={safeguard.agentflowTextErrorChars}
                onChangeValue={(title) => updateFlow({ title })}
              />
            </label>

            <button
              type="button"
              className="btn-danger-outline"
              onClick={handleDeleteSelected}
            >
              <Trash2 size={14} />
              <span>{af.deleteFlowBtn}</span>
            </button>
          </>
        ) : selectedConnector ? (
          <>
            <div className="inspector-role-badge">{af.connectorBadge}</div>
            <label className="inspector-field">
              <span>{af.connectorTitleField}</span>
              <GuardedInput
                value={selectedConnector.title}
                placeholder={af.connectorTitlePlaceholder}
                forbiddenRegex={FORBIDDEN_AGENTFLOW_TEXT_CHARS_REGEX}
                formatError={safeguard.agentflowTextErrorChars}
                onChangeValue={(title) => updateConnector({ title })}
              />
            </label>

            <button
              type="button"
              className="btn-danger-outline"
              onClick={handleDeleteSelected}
            >
              <Trash2 size={14} />
              <span>{af.deleteConnectorBtn}</span>
            </button>
          </>
        ) : (
          <p className="inspector-hint">{af.selectItemPrompt}</p>
        )}
      </InspectorCollapsibleSection>

      <InspectorCollapsibleSection
        title={af.edgesSection}
        isOpen={openSections.edges}
        onToggle={() => toggleSection('edges')}
      >
        <div className="timeline-events-heading-row">
          <span />
          <button
            type="button"
            className="btn-secondary btn-xs"
            disabled={allEndpoints.length < 2}
            onClick={handleAddEdge}
          >
            <Plus size={12} />
            <span>{af.addEdgeBtn}</span>
          </button>
        </div>
        {agentflowData.edges.length === 0 ? (
          <p className="inspector-hint">{af.emptyEdges}</p>
        ) : (
          <div className="timeline-events-editor">
            {agentflowData.edges.map((edge) => (
              <div key={edge.id} className="inspector-list-card">
                <label className="inspector-field">
                  <span>{af.edgeSourceField}</span>
                  <select
                    value={edge.source}
                    onChange={(e) =>
                      updateEdge(edge.id, { source: e.target.value })
                    }
                  >
                    {allEndpoints.map((ep) => (
                      <option key={ep.id} value={ep.id}>
                        {ep.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inspector-field">
                  <span>{af.edgeKindField}</span>
                  <select
                    value={edge.kind}
                    onChange={(e) => {
                      const nextKind = e.target.value as AgentFlowEdgeKind;
                      updateEdge(edge.id, {
                        kind: nextKind,
                        ...(nextKind === 'reference' ? { label: undefined } : {}),
                      });
                    }}
                  >
                    {AGENTFLOW_EDGE_KIND_OPTIONS.map((k) => (
                      <option key={k} value={k}>
                        {af.edgeKinds[k]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inspector-field">
                  <span>{af.edgeTargetField}</span>
                  <select
                    value={edge.target}
                    onChange={(e) =>
                      updateEdge(edge.id, { target: e.target.value })
                    }
                  >
                    {allEndpoints.map((ep) => (
                      <option key={ep.id} value={ep.id}>
                        {ep.label}
                      </option>
                    ))}
                  </select>
                </label>

                {edge.kind !== 'reference' && (
                  <label className="inspector-field">
                    <span>{af.edgeLabelField}</span>
                    <GuardedInput
                      value={edge.label ?? ''}
                      placeholder={af.edgeLabelPlaceholder}
                      forbiddenRegex={FORBIDDEN_AGENTFLOW_TEXT_CHARS_REGEX}
                      formatError={safeguard.agentflowTextErrorChars}
                      onChangeValue={(val) =>
                        updateEdge(edge.id, { label: val || undefined })
                      }
                    />
                  </label>
                )}

                <button
                  type="button"
                  className="btn-icon-subtle is-danger"
                  title={af.deleteEdgeTitle}
                  onClick={() =>
                    onChange({
                      ...agentflowData,
                      edges: agentflowData.edges.filter((e) => e.id !== edge.id),
                    })
                  }
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </InspectorCollapsibleSection>

      <InspectorCollapsibleSection
        title={af.settingsSection}
        isOpen={openSections.settings}
        onToggle={() => toggleSection('settings')}
      >
        <label className="inspector-field">
          <span>{af.directionField}</span>
          <select
            value={agentflowData.direction}
            onChange={(e) =>
              onChange({
                ...agentflowData,
                direction: e.target.value as AgentFlowDirection,
              })
            }
          >
            {AGENTFLOW_DIRECTION_OPTIONS.map((dir) => (
              <option key={dir} value={dir}>
                {af.directions[dir]}
              </option>
            ))}
          </select>
        </label>

        <label className="inspector-field">
          <span>{af.titleField}</span>
          <GuardedInput
            value={agentflowData.title ?? ''}
            placeholder={af.titlePlaceholder}
            forbiddenRegex={FORBIDDEN_AGENTFLOW_TEXT_CHARS_REGEX}
            formatError={safeguard.agentflowTextErrorChars}
            onChangeValue={(val) =>
              onChange({ ...agentflowData, title: val || undefined })
            }
          />
        </label>
      </InspectorCollapsibleSection>

      <InspectorCommentsSection
        title={af.commentsSection}
        fieldLabel={af.commentsField}
        placeholder={af.commentsPlaceholder}
        comments={agentflowData.comments}
        isOpen={openSections.comments}
        onToggle={() => toggleSection('comments')}
        onChangeComments={(comments) =>
          onChange({ ...agentflowData, comments })
        }
      />
    </div>
  );
}
