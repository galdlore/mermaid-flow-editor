import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n';
import GuardedInput from './GuardedInput';
import { InspectorCollapsibleSection } from './InspectorCollapsibleSection';
import {
  InspectorBulkControls,
  InspectorCommentsSection,
} from './InspectorCommon';
import {
  FORBIDDEN_USECASE_STEREOTYPE_CHARS_REGEX,
  FORBIDDEN_USECASE_TEXT_CHARS_REGEX,
} from '../utils/inputSafeguard';
import { allocateUniqueId } from '../utils/mermaidEnvelope';
import {
  USECASE_DIRECTION_OPTIONS,
  USECASE_RELATION_OPTIONS,
} from '../utils/usecaseConverter';
import type {
  UseCaseActorData,
  UseCaseBoundaryData,
  UseCaseDiagramData,
  UseCaseDirection,
  UseCaseItemData,
  UseCaseNoteData,
  UseCaseRelationData,
  UseCaseRelationType,
} from '../types/editor';

export interface UseCaseInspectorProps {
  usecaseData: UseCaseDiagramData;
  selectedItemId: string | null;
  onChange: (next: UseCaseDiagramData) => void;
  onSelectItem: (id: string | null) => void;
}

type UseCaseSectionKey = 'item' | 'relations' | 'notes' | 'settings' | 'comments';

export default function UseCaseInspector({
  usecaseData,
  selectedItemId,
  onChange,
  onSelectItem,
}: UseCaseInspectorProps) {
  const { t } = useI18n();
  const ucT = t.inspector.usecase;
  const safeguard = t.inspector.safeguard;

  const selectedActor =
    usecaseData.actors.find((a) => a.id === selectedItemId) ?? null;
  const selectedUseCase =
    usecaseData.useCases.find((u) => u.id === selectedItemId) ?? null;
  const selectedBoundary =
    usecaseData.boundaries.find((b) => b.id === selectedItemId) ?? null;

  const [openSections, setOpenSections] = useState<
    Record<UseCaseSectionKey, boolean>
  >({
    item: true,
    relations: false,
    notes: false,
    settings: false,
    comments: false,
  });

  useEffect(() => {
    if (selectedItemId) {
      setOpenSections((prev) => (prev.item ? prev : { ...prev, item: true }));
    }
  }, [selectedItemId]);

  const toggleSection = (key: UseCaseSectionKey): void => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAllSections = (open: boolean): void => {
    setOpenSections({
      item: open,
      relations: open,
      notes: open,
      settings: open,
      comments: open,
    });
  };

  const allExpanded = Object.values(openSections).every(Boolean);

  const allEndpoints = [
    ...usecaseData.actors.map((a) => ({ id: a.id, label: a.label })),
    ...usecaseData.useCases.map((u) => ({ id: u.id, label: u.label })),
  ];

  const updateActor = (patch: Partial<UseCaseActorData>): void => {
    if (!selectedActor) return;
    onChange({
      ...usecaseData,
      actors: usecaseData.actors.map((a) =>
        a.id === selectedActor.id ? { ...a, ...patch } : a
      ),
    });
  };

  const updateUseCase = (patch: Partial<UseCaseItemData>): void => {
    if (!selectedUseCase) return;
    onChange({
      ...usecaseData,
      useCases: usecaseData.useCases.map((u) =>
        u.id === selectedUseCase.id ? { ...u, ...patch } : u
      ),
    });
  };

  const updateBoundary = (patch: Partial<UseCaseBoundaryData>): void => {
    if (!selectedBoundary) return;
    onChange({
      ...usecaseData,
      boundaries: usecaseData.boundaries.map((b) =>
        b.id === selectedBoundary.id ? { ...b, ...patch } : b
      ),
    });
  };

  const handleDeleteSelected = (): void => {
    if (selectedActor) {
      const nextActors = usecaseData.actors.filter(
        (a) => a.id !== selectedActor.id
      );
      const nextRelations = usecaseData.relations.filter(
        (r) =>
          r.sourceId !== selectedActor.id && r.targetId !== selectedActor.id
      );
      const nextNotes = usecaseData.notes.filter(
        (n) => n.targetId !== selectedActor.id
      );
      onChange({
        ...usecaseData,
        actors: nextActors,
        relations: nextRelations,
        notes: nextNotes,
      });
      onSelectItem(
        nextActors[0]?.id ??
          usecaseData.useCases[0]?.id ??
          usecaseData.boundaries[0]?.id ??
          null
      );
    } else if (selectedUseCase) {
      const nextUseCases = usecaseData.useCases.filter(
        (u) => u.id !== selectedUseCase.id
      );
      const nextRelations = usecaseData.relations.filter(
        (r) =>
          r.sourceId !== selectedUseCase.id && r.targetId !== selectedUseCase.id
      );
      const nextNotes = usecaseData.notes.filter(
        (n) => n.targetId !== selectedUseCase.id
      );
      onChange({
        ...usecaseData,
        useCases: nextUseCases,
        relations: nextRelations,
        notes: nextNotes,
      });
      onSelectItem(
        nextUseCases[0]?.id ??
          usecaseData.actors[0]?.id ??
          usecaseData.boundaries[0]?.id ??
          null
      );
    } else if (selectedBoundary) {
      const nextBoundaries = usecaseData.boundaries.filter(
        (b) => b.id !== selectedBoundary.id
      );
      const nextUseCases = usecaseData.useCases.map((u) =>
        u.boundaryId === selectedBoundary.id
          ? { ...u, boundaryId: undefined }
          : u
      );
      onChange({
        ...usecaseData,
        boundaries: nextBoundaries,
        useCases: nextUseCases,
      });
      onSelectItem(
        usecaseData.useCases[0]?.id ??
          usecaseData.actors[0]?.id ??
          nextBoundaries[0]?.id ??
          null
      );
    }
  };

  const handleAddRelation = (): void => {
    if (allEndpoints.length < 2) return;
    const usedIds = new Set(usecaseData.relations.map((r) => r.id));
    const id = allocateUniqueId(
      `ucrel_${usecaseData.relations.length + 1}`,
      usedIds
    );
    onChange({
      ...usecaseData,
      relations: [
        ...usecaseData.relations,
        {
          id,
          sourceId: allEndpoints[0].id,
          targetId: allEndpoints[1].id,
          type: 'association',
        },
      ],
    });
  };

  const updateRelation = (
    id: string,
    patch: Partial<UseCaseRelationData>
  ): void => {
    onChange({
      ...usecaseData,
      relations: usecaseData.relations.map((r) =>
        r.id === id ? { ...r, ...patch } : r
      ),
    });
  };

  const handleAddNote = (): void => {
    if (allEndpoints.length === 0) return;
    const usedIds = new Set(usecaseData.notes.map((n) => n.id));
    const id = allocateUniqueId(
      `ucnote_${usecaseData.notes.length + 1}`,
      usedIds
    );
    onChange({
      ...usecaseData,
      notes: [
        ...usecaseData.notes,
        {
          id,
          targetId: allEndpoints[0].id,
          text: ucT.defaultNoteText,
        },
      ],
    });
  };

  const updateNote = (id: string, patch: Partial<UseCaseNoteData>): void => {
    onChange({
      ...usecaseData,
      notes: usecaseData.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
    });
  };

  return (
    <div className="inspector-panel">
      <InspectorBulkControls allExpanded={allExpanded} onSetAll={setAllSections} />

      <InspectorCollapsibleSection
        title={ucT.itemSection}
        isOpen={openSections.item}
        onToggle={() => toggleSection('item')}
      >
        {selectedActor ? (
          <>
            <div className="inspector-role-badge">{ucT.actorBadge}</div>
            <label className="inspector-field">
              <span>{ucT.actorLabelField}</span>
              <GuardedInput
                value={selectedActor.label}
                placeholder={ucT.actorLabelPlaceholder}
                forbiddenRegex={FORBIDDEN_USECASE_TEXT_CHARS_REGEX}
                formatError={safeguard.usecaseTextErrorChars}
                onChangeValue={(label) => updateActor({ label })}
              />
            </label>

            <label className="inspector-field">
              <span>{ucT.stereotypeField}</span>
              <GuardedInput
                value={selectedActor.stereotype ?? ''}
                placeholder={ucT.stereotypePlaceholder}
                forbiddenRegex={FORBIDDEN_USECASE_STEREOTYPE_CHARS_REGEX}
                formatError={safeguard.usecaseStereotypeErrorChars}
                onChangeValue={(val) =>
                  updateActor({ stereotype: val || undefined })
                }
              />
            </label>

            <button
              type="button"
              className="btn-danger-outline"
              onClick={handleDeleteSelected}
            >
              <Trash2 size={14} />
              <span>{ucT.deleteActorBtn}</span>
            </button>
          </>
        ) : selectedUseCase ? (
          <>
            <div className="inspector-role-badge">{ucT.useCaseBadge}</div>
            <label className="inspector-field">
              <span>{ucT.useCaseLabelField}</span>
              <GuardedInput
                value={selectedUseCase.label}
                placeholder={ucT.useCaseLabelPlaceholder}
                forbiddenRegex={FORBIDDEN_USECASE_TEXT_CHARS_REGEX}
                formatError={safeguard.usecaseTextErrorChars}
                onChangeValue={(label) => updateUseCase({ label })}
              />
            </label>

            <label className="inspector-field">
              <span>{ucT.useCaseBoundaryField}</span>
              <select
                value={selectedUseCase.boundaryId ?? ''}
                onChange={(e) =>
                  updateUseCase({ boundaryId: e.target.value || undefined })
                }
              >
                <option value="">{ucT.noBoundaryOption}</option>
                {usecaseData.boundaries.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="inspector-field">
              <span>{ucT.stereotypeField}</span>
              <GuardedInput
                value={selectedUseCase.stereotype ?? ''}
                placeholder={ucT.stereotypePlaceholder}
                forbiddenRegex={FORBIDDEN_USECASE_STEREOTYPE_CHARS_REGEX}
                formatError={safeguard.usecaseStereotypeErrorChars}
                onChangeValue={(val) =>
                  updateUseCase({ stereotype: val || undefined })
                }
              />
            </label>

            <button
              type="button"
              className="btn-danger-outline"
              onClick={handleDeleteSelected}
            >
              <Trash2 size={14} />
              <span>{ucT.deleteUseCaseBtn}</span>
            </button>
          </>
        ) : selectedBoundary ? (
          <>
            <div className="inspector-role-badge">{ucT.boundaryBadge}</div>
            <label className="inspector-field">
              <span>{ucT.boundaryLabelField}</span>
              <GuardedInput
                value={selectedBoundary.label}
                placeholder={ucT.boundaryLabelPlaceholder}
                forbiddenRegex={FORBIDDEN_USECASE_TEXT_CHARS_REGEX}
                formatError={safeguard.usecaseTextErrorChars}
                onChangeValue={(label) => updateBoundary({ label })}
              />
            </label>

            <button
              type="button"
              className="btn-danger-outline"
              onClick={handleDeleteSelected}
            >
              <Trash2 size={14} />
              <span>{ucT.deleteBoundaryBtn}</span>
            </button>
          </>
        ) : (
          <p className="inspector-hint">{ucT.selectItemPrompt}</p>
        )}
      </InspectorCollapsibleSection>

      <InspectorCollapsibleSection
        title={ucT.relationsSection}
        isOpen={openSections.relations}
        onToggle={() => toggleSection('relations')}
      >
        <div className="timeline-events-heading-row">
          <span />
          <button
            type="button"
            className="btn-secondary btn-xs"
            disabled={allEndpoints.length < 2}
            onClick={handleAddRelation}
          >
            <Plus size={12} />
            <span>{ucT.addRelationBtn}</span>
          </button>
        </div>
        {usecaseData.relations.length === 0 ? (
          <p className="inspector-hint">{ucT.emptyRelations}</p>
        ) : (
          <div className="timeline-events-editor">
            {usecaseData.relations.map((rel) => {
              const supportsLabel =
                rel.type === 'association' || rel.type === 'directed';
              return (
                <div key={rel.id} className="inspector-list-card">
                  <label className="inspector-field">
                    <span>{ucT.relationSourceField}</span>
                    <select
                      value={rel.sourceId}
                      onChange={(e) =>
                        updateRelation(rel.id, { sourceId: e.target.value })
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
                    <span>{ucT.relationTypeField}</span>
                    <select
                      value={rel.type}
                      onChange={(e) => {
                        const nextType = e.target.value as UseCaseRelationType;
                        updateRelation(rel.id, {
                          type: nextType,
                          ...(nextType !== 'association' &&
                          nextType !== 'directed'
                            ? { label: undefined }
                            : {}),
                        });
                      }}
                    >
                      {USECASE_RELATION_OPTIONS.map((rt) => (
                        <option key={rt} value={rt}>
                          {ucT.relationTypes[rt]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="inspector-field">
                    <span>{ucT.relationTargetField}</span>
                    <select
                      value={rel.targetId}
                      onChange={(e) =>
                        updateRelation(rel.id, { targetId: e.target.value })
                      }
                    >
                      {allEndpoints.map((ep) => (
                        <option key={ep.id} value={ep.id}>
                          {ep.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {supportsLabel && (
                    <label className="inspector-field">
                      <span>{ucT.relationLabelField}</span>
                      <GuardedInput
                        value={rel.label ?? ''}
                        placeholder={ucT.relationLabelPlaceholder}
                        forbiddenRegex={FORBIDDEN_USECASE_TEXT_CHARS_REGEX}
                        formatError={safeguard.usecaseTextErrorChars}
                        onChangeValue={(val) =>
                          updateRelation(rel.id, { label: val || undefined })
                        }
                      />
                    </label>
                  )}

                  <button
                    type="button"
                    className="btn-icon-subtle is-danger"
                    title={ucT.deleteRelationTitle}
                    onClick={() =>
                      onChange({
                        ...usecaseData,
                        relations: usecaseData.relations.filter(
                          (r) => r.id !== rel.id
                        ),
                      })
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </InspectorCollapsibleSection>

      <InspectorCollapsibleSection
        title={ucT.notesSection}
        isOpen={openSections.notes}
        onToggle={() => toggleSection('notes')}
      >
        <div className="timeline-events-heading-row">
          <span />
          <button
            type="button"
            className="btn-secondary btn-xs"
            disabled={allEndpoints.length === 0}
            onClick={handleAddNote}
          >
            <Plus size={12} />
            <span>{ucT.addNoteBtn}</span>
          </button>
        </div>
        {usecaseData.notes.length === 0 ? (
          <p className="inspector-hint">{ucT.emptyNotes}</p>
        ) : (
          <div className="timeline-events-editor">
            {usecaseData.notes.map((note) => (
              <div key={note.id} className="inspector-list-card">
                <label className="inspector-field">
                  <span>{ucT.noteTargetField}</span>
                  <select
                    value={note.targetId}
                    onChange={(e) =>
                      updateNote(note.id, { targetId: e.target.value })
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
                  <span>{ucT.noteTextField}</span>
                  <GuardedInput
                    value={note.text}
                    placeholder={ucT.noteTextPlaceholder}
                    forbiddenRegex={FORBIDDEN_USECASE_TEXT_CHARS_REGEX}
                    formatError={safeguard.usecaseTextErrorChars}
                    onChangeValue={(text) => updateNote(note.id, { text })}
                  />
                </label>

                <button
                  type="button"
                  className="btn-icon-subtle is-danger"
                  title={ucT.deleteNoteTitle}
                  onClick={() =>
                    onChange({
                      ...usecaseData,
                      notes: usecaseData.notes.filter((n) => n.id !== note.id),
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
        title={ucT.settingsSection}
        isOpen={openSections.settings}
        onToggle={() => toggleSection('settings')}
      >
        <label className="inspector-field">
          <span>{ucT.directionField}</span>
          <select
            value={usecaseData.direction}
            onChange={(e) =>
              onChange({
                ...usecaseData,
                direction: e.target.value as UseCaseDirection,
              })
            }
          >
            {USECASE_DIRECTION_OPTIONS.map((dir) => (
              <option key={dir} value={dir}>
                {ucT.directions[dir]}
              </option>
            ))}
          </select>
        </label>

        <label className="inspector-field">
          <span>{ucT.titleField}</span>
          <GuardedInput
            value={usecaseData.title ?? ''}
            placeholder={ucT.titlePlaceholder}
            forbiddenRegex={FORBIDDEN_USECASE_TEXT_CHARS_REGEX}
            formatError={safeguard.usecaseTextErrorChars}
            onChangeValue={(val) =>
              onChange({ ...usecaseData, title: val || undefined })
            }
          />
        </label>
      </InspectorCollapsibleSection>

      <InspectorCommentsSection
        title={ucT.commentsSection}
        fieldLabel={ucT.commentsField}
        placeholder={ucT.commentsPlaceholder}
        comments={usecaseData.comments}
        isOpen={openSections.comments}
        onToggle={() => toggleSection('comments')}
        onChangeComments={(comments) =>
          onChange({ ...usecaseData, comments })
        }
      />
    </div>
  );
}
