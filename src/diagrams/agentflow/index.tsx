import '../../styles/diagrams/systems-data.css';
import AgentFlowCanvas from '../../components/AgentFlowCanvas';
import AgentFlowInspector from '../../components/AgentFlowInspector';
import {
  createDefaultAgentFlowData,
  generateAgentFlowCode,
  parseAgentFlowCodeToGuiData,
} from '../../utils/agentflowConverter';
import { defineDiagramHandler } from '../types';

export default defineDiagramHandler<'agentflow'>({
  id: 'agentflow',
  storeKey: 'agentflow',
  getSubtitle: (t) => t.modal.subtitleAgentFlow,
  createDefault: createDefaultAgentFlowData,
  parse: parseAgentFlowCodeToGuiData,
  generate: generateAgentFlowCode,
  isEmpty: (data) =>
    data.nodes.length === 0 &&
    data.flows.length === 0 &&
    data.connectors.length === 0,
  getInitialSelection: (data) => ({
    nodeId:
      data.nodes[0]?.id ??
      data.connectors[0]?.id ??
      data.flows[0]?.id ??
      null,
    edgeId: null,
  }),
  renderCanvas: ({ data, selectedNodeId, onChange, onSelectNode }) => (
    <AgentFlowCanvas
      agentflowData={data}
      selectedItemId={selectedNodeId}
      onChange={onChange}
      onSelectItem={onSelectNode}
    />
  ),
  renderInspector: ({ data, selectedNodeId, onChange, onSelectNode }) => (
    <AgentFlowInspector
      agentflowData={data}
      selectedItemId={selectedNodeId}
      onChange={onChange}
      onSelectItem={onSelectNode}
    />
  ),
});
