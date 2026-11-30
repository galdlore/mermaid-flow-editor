import { Box, GitBranch, MessageSquare, Plus, User } from 'lucide-react';
import { useI18n } from '../i18n';
import { allocateUniqueId } from '../utils/mermaidEnvelope';
import type { UseCaseDiagramData } from '../types/editor';

export interface UseCaseCanvasProps {
  usecaseData: UseCaseDiagramData;
  selectedItemId: string | null;
  onChange: (next: UseCaseDiagramData) => void;
  onSelectItem: (id: string | null) => void;
}

export default function UseCaseCanvas({
  usecaseData,
  selectedItemId,
  onChange,
  onSelectItem,
}: UseCaseCanvasProps) {
  const { t } = useI18n();
  const ucT = t.inspector.usecase;

  const endpoints = [
    ...usecaseData.actors.map((a) => ({ id: a.id, label: a.label })),
    ...usecaseData.useCases.map((u) => ({ id: u.id, label: u.label })),
  ];
  const labelById = new Map(endpoints.map((ep) => [ep.id, ep.label]));

  const usedAllIds = (): Set<string> =>
    new Set([
      ...usecaseData.actors.map((a) => a.id),
      ...usecaseData.boundaries.map((b) => b.id),
      ...usecaseData.useCases.map((u) => u.id),
    ]);

  const handleAddActor = (): void => {
    const id = allocateUniqueId(
      `actor_${usecaseData.actors.length + 1}`,
      usedAllIds()
    );
    const num = usecaseData.actors.length + 1;
    onChange({
      ...usecaseData,
      actors: [
        ...usecaseData.actors,
        { id, label: ucT.defaultActorLabel(num) },
      ],
    });
    onSelectItem(id);
  };

  const handleAddUseCase = (): void => {
    const id = allocateUniqueId(
      `uc_${usecaseData.useCases.length + 1}`,
      usedAllIds()
    );
    const num = usecaseData.useCases.length + 1;
    const activeBoundary =
      usecaseData.boundaries.find((b) => b.id === selectedItemId)?.id ??
      usecaseData.useCases.find((u) => u.id === selectedItemId)?.boundaryId ??
      usecaseData.boundaries[0]?.id;

    onChange({
      ...usecaseData,
      useCases: [
        ...usecaseData.useCases,
        {
          id,
          label: ucT.defaultUseCaseLabel(num),
          ...(activeBoundary ? { boundaryId: activeBoundary } : {}),
        },
      ],
    });
    onSelectItem(id);
  };

  const handleAddBoundary = (): void => {
    const id = allocateUniqueId(
      `boundary_${usecaseData.boundaries.length + 1}`,
      usedAllIds()
    );
    const num = usecaseData.boundaries.length + 1;
    onChange({
      ...usecaseData,
      boundaries: [
        ...usecaseData.boundaries,
        { id, label: ucT.defaultBoundaryLabel(num) },
      ],
    });
    onSelectItem(id);
  };

  const handleAddRelation = (): void => {
    if (endpoints.length < 2) return;
    const usedIds = new Set(usecaseData.relations.map((r) => r.id));
    const id = allocateUniqueId(
      `ucrel_${usecaseData.relations.length + 1}`,
      usedIds
    );
    const sourceId =
      selectedItemId && labelById.has(selectedItemId)
        ? selectedItemId
        : endpoints[0].id;
    const target = endpoints.find((ep) => ep.id !== sourceId) ?? endpoints[1];
    onChange({
      ...usecaseData,
      relations: [
        ...usecaseData.relations,
        {
          id,
          sourceId,
          targetId: target.id,
          type: 'association',
        },
      ],
    });
  };

  const handleAddNote = (): void => {
    if (endpoints.length === 0) return;
    const usedIds = new Set(usecaseData.notes.map((n) => n.id));
    const id = allocateUniqueId(
      `ucnote_${usecaseData.notes.length + 1}`,
      usedIds
    );
    const targetId =
      selectedItemId && labelById.has(selectedItemId)
        ? selectedItemId
        : endpoints[0].id;
    onChange({
      ...usecaseData,
      notes: [
        ...usecaseData.notes,
        { id, targetId, text: ucT.defaultNoteText },
      ],
    });
  };

  const standaloneUseCases = usecaseData.useCases.filter(
    (u) =>
      !u.boundaryId || !usecaseData.boundaries.some((b) => b.id === u.boundaryId)
  );

  const hasAnyItem =
    usecaseData.actors.length > 0 ||
    usecaseData.boundaries.length > 0 ||
    usecaseData.useCases.length > 0;

  return (
    <div className="usecase-canvas">
      <div className="systems-toolbar">
        <button
          type="button"
          className="btn-primary btn-xs"
          onClick={handleAddUseCase}
        >
          <Plus size={13} />
          <span>{ucT.addUseCaseBtn}</span>
        </button>
        <button
          type="button"
          className="btn-secondary btn-xs"
          onClick={handleAddActor}
        >
          <User size={13} />
          <span>{ucT.addActorBtn}</span>
        </button>
        <button
          type="button"
          className="btn-secondary btn-xs"
          onClick={handleAddBoundary}
        >
          <Box size={13} />
          <span>{ucT.addBoundaryBtn}</span>
        </button>
        <button
          type="button"
          className="btn-secondary btn-xs"
          disabled={endpoints.length < 2}
          onClick={handleAddRelation}
        >
          <GitBranch size={13} />
          <span>{ucT.addRelationBtn}</span>
        </button>
        <button
          type="button"
          className="btn-secondary btn-xs"
          disabled={endpoints.length === 0}
          onClick={handleAddNote}
        >
          <MessageSquare size={13} />
          <span>{ucT.addNoteBtn}</span>
        </button>
      </div>

      <div className="systems-canvas-scroll">
        {usecaseData.title && (
          <div className="systems-title-banner">{usecaseData.title}</div>
        )}

        {!hasAnyItem ? (
          <div className="systems-empty-state">{ucT.emptyItems}</div>
        ) : (
          <>
            {usecaseData.actors.length > 0 && (
              <>
                <div className="systems-section-heading">{ucT.actorsHeading}</div>
                <div className="requirement-grid">
                  {usecaseData.actors.map((actor) => (
                    <button
                      key={actor.id}
                      type="button"
                      className={`requirement-card is-element ${
                        selectedItemId === actor.id ? 'is-selected' : ''
                      }`}
                      onClick={() => onSelectItem(actor.id)}
                    >
                      <div className="requirement-card-head">
                        <span className="requirement-kind-tag">
                          {ucT.actorBadge}
                        </span>
                        {actor.stereotype && (
                          <span className="agentflow-kind-pill" data-kind="action">
                            &lt;&lt;{actor.stereotype}&gt;&gt;
                          </span>
                        )}
                      </div>
                      <div className="requirement-card-name">{actor.label}</div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {usecaseData.boundaries.map((boundary) => {
              const members = usecaseData.useCases.filter(
                (u) => u.boundaryId === boundary.id
              );
              return (
                <div
                  key={boundary.id}
                  className={`usecase-boundary-box ${
                    selectedItemId === boundary.id ? 'is-selected' : ''
                  }`}
                >
                  <button
                    type="button"
                    className="agentflow-flow-header"
                    onClick={() => onSelectItem(boundary.id)}
                  >
                    <span className="agentflow-kind-pill" data-kind="flow">
                      {ucT.boundaryBadge}
                    </span>
                    <span className="agentflow-flow-title">
                      {boundary.label}
                    </span>
                  </button>
                  {members.length === 0 ? (
                    <div className="agentflow-empty-group">
                      {ucT.emptyBoundary}
                    </div>
                  ) : (
                    <div className="requirement-grid">
                      {members.map((uc) => (
                        <button
                          key={uc.id}
                          type="button"
                          className={`requirement-card usecase-oval-card ${
                            selectedItemId === uc.id ? 'is-selected' : ''
                          }`}
                          onClick={() => onSelectItem(uc.id)}
                        >
                          <div className="requirement-card-head">
                            <span className="requirement-kind-tag">
                              {ucT.useCaseBadge}
                            </span>
                            {uc.stereotype && (
                              <span
                                className="agentflow-kind-pill"
                                data-kind="task"
                              >
                                &lt;&lt;{uc.stereotype}&gt;&gt;
                              </span>
                            )}
                          </div>
                          <div className="requirement-card-name">
                            {uc.label}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {standaloneUseCases.length > 0 && (
              <>
                <div className="systems-section-heading">
                  {ucT.standaloneUseCasesHeading}
                </div>
                <div className="requirement-grid">
                  {standaloneUseCases.map((uc) => (
                    <button
                      key={uc.id}
                      type="button"
                      className={`requirement-card usecase-oval-card ${
                        selectedItemId === uc.id ? 'is-selected' : ''
                      }`}
                      onClick={() => onSelectItem(uc.id)}
                    >
                      <div className="requirement-card-head">
                        <span className="requirement-kind-tag">
                          {ucT.useCaseBadge}
                        </span>
                        {uc.stereotype && (
                          <span className="agentflow-kind-pill" data-kind="task">
                            &lt;&lt;{uc.stereotype}&gt;&gt;
                          </span>
                        )}
                      </div>
                      <div className="requirement-card-name">{uc.label}</div>
                    </button>
                  ))}
                </div>
              </>
            )}

            {usecaseData.relations.length > 0 && (
              <>
                <div className="systems-section-heading">
                  {ucT.relationsSection}
                </div>
                <div className="requirement-relations-bar">
                  {usecaseData.relations.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      className="requirement-rel-chip"
                      onClick={() => onSelectItem(rel.sourceId)}
                    >
                      {labelById.get(rel.sourceId) ?? rel.sourceId} — [
                      {rel.type}
                      {rel.label ? `: ${rel.label}` : ''}] →{' '}
                      {labelById.get(rel.targetId) ?? rel.targetId}
                    </button>
                  ))}
                </div>
              </>
            )}

            {usecaseData.notes.length > 0 && (
              <>
                <div className="systems-section-heading">{ucT.notesSection}</div>
                <div className="requirement-relations-bar">
                  {usecaseData.notes.map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      className="requirement-rel-chip"
                      onClick={() => onSelectItem(note.targetId)}
                    >
                      {labelById.get(note.targetId) ?? note.targetId}:{' '}
                      {note.text}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
