import '../../styles/diagrams/systems-data.css';
import UseCaseCanvas from '../../components/UseCaseCanvas';
import UseCaseInspector from '../../components/UseCaseInspector';
import {
  createDefaultUseCaseData,
  generateUseCaseCode,
  parseUseCaseCodeToGuiData,
} from '../../utils/usecaseConverter';
import { defineDiagramHandler } from '../types';

export default defineDiagramHandler<'usecase'>({
  id: 'usecase',
  storeKey: 'usecase',
  getSubtitle: (t) => t.modal.subtitleUseCase,
  createDefault: createDefaultUseCaseData,
  parse: parseUseCaseCodeToGuiData,
  generate: generateUseCaseCode,
  isEmpty: (data) =>
    data.actors.length === 0 &&
    data.useCases.length === 0 &&
    data.boundaries.length === 0,
  getInitialSelection: (data) => ({
    nodeId:
      data.useCases[0]?.id ??
      data.actors[0]?.id ??
      data.boundaries[0]?.id ??
      null,
    edgeId: null,
  }),
  renderCanvas: ({ data, selectedNodeId, onChange, onSelectNode }) => (
    <UseCaseCanvas
      usecaseData={data}
      selectedItemId={selectedNodeId}
      onChange={onChange}
      onSelectItem={onSelectNode}
    />
  ),
  renderInspector: ({ data, selectedNodeId, onChange, onSelectNode }) => (
    <UseCaseInspector
      usecaseData={data}
      selectedItemId={selectedNodeId}
      onChange={onChange}
      onSelectItem={onSelectNode}
    />
  ),
});
