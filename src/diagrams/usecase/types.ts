export type UseCaseDirection = 'LR' | 'TB' | 'TD' | 'BT' | 'RL';

export type UseCaseRelationType =
  | 'association'
  | 'directed'
  | 'include'
  | 'extend'
  | 'generalization';

export interface UseCaseActorData {
  id: string;
  label: string;
  stereotype?: string;
}

export interface UseCaseBoundaryData {
  id: string;
  label: string;
}

export interface UseCaseItemData {
  id: string;
  label: string;
  boundaryId?: string;
  stereotype?: string;
}

export interface UseCaseRelationData {
  id: string;
  sourceId: string;
  targetId: string;
  type: UseCaseRelationType;
  label?: string;
}

export interface UseCaseNoteData {
  id: string;
  targetId: string;
  text: string;
}

export interface UseCaseDiagramData {
  diagramType: 'usecase';
  title?: string;
  direction: UseCaseDirection;
  actors: UseCaseActorData[];
  boundaries: UseCaseBoundaryData[];
  useCases: UseCaseItemData[];
  relations: UseCaseRelationData[];
  notes: UseCaseNoteData[];
  comments?: string[];
}
