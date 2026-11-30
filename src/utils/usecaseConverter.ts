import type { Language } from '../locales/types.ts';
import type {
  UseCaseActorData,
  UseCaseBoundaryData,
  UseCaseDiagramData,
  UseCaseDirection,
  UseCaseItemData,
  UseCaseNoteData,
  UseCaseRelationData,
  UseCaseRelationType,
} from '../types/editor.ts';
import {
  allocateUniqueId,
  extractGuiStateJson,
  formatGuiStateLine,
  sanitizeSingleLineComment,
  sanitizeYamlSingleQuoted,
  unquoteYamlString,
} from './mermaidEnvelope.ts';

export const USECASE_DIRECTION_OPTIONS: ReadonlyArray<UseCaseDirection> = [
  'LR',
  'TB',
  'TD',
  'BT',
  'RL',
];

export const USECASE_RELATION_OPTIONS: ReadonlyArray<UseCaseRelationType> = [
  'association',
  'directed',
  'include',
  'extend',
  'generalization',
];

const DIRECTION_SET = new Set<string>(USECASE_DIRECTION_OPTIONS);
const RELATION_SET = new Set<string>(USECASE_RELATION_OPTIONS);

const RESERVED_USECASE_IDS = new Set([
  'usecase',
  'usecase-beta',
  'actor',
  'systemboundary',
  'end',
  'direction',
  'td',
  'tb',
  'bt',
  'lr',
  'rl',
  'note',
  'for',
  'json',
  'classdef',
  'class',
  'style',
  'include',
  'extend',
  'true',
  'false',
]);

export function sanitizeUseCaseId(raw: string, fallback = 'uc_item'): string {
  const ascii = raw
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+/, '');
  let base = ascii || fallback;
  if (!/^[a-zA-Z]/.test(base)) {
    base = `uc_${base}`;
  }
  if (RESERVED_USECASE_IDS.has(base.toLowerCase())) {
    base = `uc_${base}`;
  }
  return base;
}

function sanitizeUseCaseText(raw: string, fallback: string): string {
  const cleaned = raw.replace(/["\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

function sanitizeUseCaseStereotype(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[<>\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || undefined;
}

export function createDefaultUseCaseData(
  lang: Language = 'ja'
): UseCaseDiagramData {
  if (lang === 'en') {
    return {
      diagramType: 'usecase',
      direction: 'LR',
      actors: [
        { id: 'customer', label: 'Customer' },
        { id: 'admin', label: 'Administrator', stereotype: 'staff' },
      ],
      boundaries: [{ id: 'shopApp', label: 'Online Store' }],
      useCases: [
        { id: 'ucBrowse', label: 'Browse Catalog', boundaryId: 'shopApp' },
        { id: 'ucCheckout', label: 'Checkout Order', boundaryId: 'shopApp' },
        { id: 'ucAuth', label: 'Verify Payment', boundaryId: 'shopApp', stereotype: 'security' },
        { id: 'ucRefund', label: 'Issue Refund', boundaryId: 'shopApp' },
      ],
      relations: [
        { id: 'ucrel_1', sourceId: 'customer', targetId: 'ucBrowse', type: 'association' },
        { id: 'ucrel_2', sourceId: 'customer', targetId: 'ucCheckout', type: 'directed', label: 'submits' },
        { id: 'ucrel_3', sourceId: 'ucCheckout', targetId: 'ucAuth', type: 'include' },
        { id: 'ucrel_4', sourceId: 'ucRefund', targetId: 'ucCheckout', type: 'extend' },
        { id: 'ucrel_5', sourceId: 'admin', targetId: 'ucRefund', type: 'association' },
      ],
      notes: [
        { id: 'ucnote_1', targetId: 'ucCheckout', text: 'Requires active session' },
      ],
    };
  }

  return {
    diagramType: 'usecase',
    direction: 'LR',
    actors: [
      { id: 'customer', label: '利用者' },
      { id: 'admin', label: '管理者', stereotype: 'staff' },
    ],
    boundaries: [{ id: 'shopApp', label: 'オンラインストア' }],
    useCases: [
      { id: 'ucBrowse', label: '商品を閲覧する', boundaryId: 'shopApp' },
      { id: 'ucCheckout', label: '注文を確定する', boundaryId: 'shopApp' },
      { id: 'ucAuth', label: '決済を検証する', boundaryId: 'shopApp', stereotype: 'security' },
      { id: 'ucRefund', label: '返金を承認する', boundaryId: 'shopApp' },
    ],
    relations: [
      { id: 'ucrel_1', sourceId: 'customer', targetId: 'ucBrowse', type: 'association' },
      { id: 'ucrel_2', sourceId: 'customer', targetId: 'ucCheckout', type: 'directed', label: '注文' },
      { id: 'ucrel_3', sourceId: 'ucCheckout', targetId: 'ucAuth', type: 'include' },
      { id: 'ucrel_4', sourceId: 'ucRefund', targetId: 'ucCheckout', type: 'extend' },
      { id: 'ucrel_5', sourceId: 'admin', targetId: 'ucRefund', type: 'association' },
    ],
    notes: [
      { id: 'ucnote_1', targetId: 'ucCheckout', text: 'ログイン済みセッションが必要' },
    ],
  };
}

function normalizeUseCaseData(raw: UseCaseDiagramData): UseCaseDiagramData {
  const direction: UseCaseDirection = DIRECTION_SET.has(raw.direction)
    ? raw.direction
    : 'LR';

  const usedIds = new Set<string>();
  const entityIdMap = new Map<string, string>();
  const boundaryIdMap = new Map<string, string>();

  const actors: UseCaseActorData[] = [];
  for (let i = 0; i < raw.actors.length; i++) {
    const a = raw.actors[i];
    const id = allocateUniqueId(sanitizeUseCaseId(a.id, `actor_${i + 1}`), usedIds);
    entityIdMap.set(a.id, id);
    const stereotype = sanitizeUseCaseStereotype(a.stereotype);
    actors.push({
      id,
      label: sanitizeUseCaseText(a.label, `Actor ${i + 1}`),
      ...(stereotype ? { stereotype } : {}),
    });
  }

  const boundaries: UseCaseBoundaryData[] = [];
  for (let i = 0; i < raw.boundaries.length; i++) {
    const b = raw.boundaries[i];
    const id = allocateUniqueId(sanitizeUseCaseId(b.id, `boundary_${i + 1}`), usedIds);
    boundaryIdMap.set(b.id, id);
    boundaries.push({
      id,
      label: sanitizeUseCaseText(b.label, `System ${i + 1}`),
    });
  }

  const validBoundaryIds = new Set(boundaries.map((b) => b.id));
  const useCases: UseCaseItemData[] = [];
  for (let i = 0; i < raw.useCases.length; i++) {
    const uc = raw.useCases[i];
    const id = allocateUniqueId(sanitizeUseCaseId(uc.id, `uc_${i + 1}`), usedIds);
    entityIdMap.set(uc.id, id);
    const mappedBoundary = uc.boundaryId
      ? boundaryIdMap.get(uc.boundaryId) ?? uc.boundaryId
      : undefined;
    const boundaryId =
      mappedBoundary && validBoundaryIds.has(mappedBoundary) ? mappedBoundary : undefined;
    const stereotype = sanitizeUseCaseStereotype(uc.stereotype);
    useCases.push({
      id,
      label: sanitizeUseCaseText(uc.label, `Use Case ${i + 1}`),
      ...(boundaryId ? { boundaryId } : {}),
      ...(stereotype ? { stereotype } : {}),
    });
  }

  const usedRelIds = new Set<string>();
  const relations: UseCaseRelationData[] = [];
  for (let i = 0; i < raw.relations.length; i++) {
    const rel = raw.relations[i];
    const sourceId = entityIdMap.get(rel.sourceId);
    const targetId = entityIdMap.get(rel.targetId);
    if (!sourceId || !targetId) {
      continue;
    }
    const type: UseCaseRelationType = RELATION_SET.has(rel.type)
      ? rel.type
      : 'association';
    const supportsLabel = type === 'association' || type === 'directed';
    const label =
      supportsLabel && rel.label ? sanitizeUseCaseText(rel.label, '') : '';
    const id = allocateUniqueId(
      sanitizeUseCaseId(rel.id || `ucrel_${i + 1}`, `ucrel_${i + 1}`),
      usedRelIds
    );
    relations.push({
      id,
      sourceId,
      targetId,
      type,
      ...(label ? { label } : {}),
    });
  }

  const usedNoteIds = new Set<string>();
  const notes: UseCaseNoteData[] = [];
  for (let i = 0; i < (raw.notes ?? []).length; i++) {
    const note = raw.notes[i];
    const targetId = entityIdMap.get(note.targetId);
    if (!targetId) continue;
    const text = sanitizeUseCaseText(note.text, '');
    if (!text) continue;
    const id = allocateUniqueId(
      sanitizeUseCaseId(note.id || `ucnote_${i + 1}`, `ucnote_${i + 1}`),
      usedNoteIds
    );
    notes.push({ id, targetId, text });
  }

  const comments = (raw.comments ?? [])
    .map((c) => sanitizeSingleLineComment(c))
    .filter(Boolean);
  const title = raw.title ? raw.title.replace(/[\r\n]+/g, ' ').trim() : undefined;

  return {
    diagramType: 'usecase',
    ...(title ? { title } : {}),
    direction,
    actors,
    boundaries,
    useCases,
    relations,
    notes,
    ...(comments.length > 0 ? { comments } : {}),
  };
}

export function generateUseCaseCode(rawData: UseCaseDiagramData): string {
  const data = normalizeUseCaseData(rawData);
  const lines: string[] = [];

  if (data.title) {
    lines.push('---');
    lines.push(`title: '${sanitizeYamlSingleQuoted(data.title)}'`);
    lines.push('---');
  }

  lines.push('usecase-beta');
  lines.push(`  direction ${data.direction}`);

  for (const comment of data.comments ?? []) {
    lines.push(`  %% ${comment}`);
  }

  for (const actor of data.actors) {
    const st = actor.stereotype ? ` <<${actor.stereotype}>>` : '';
    lines.push(`  actor ${actor.id}("${actor.label}")${st}`);
  }

  const useCasesByBoundary = new Map<string, UseCaseItemData[]>();
  const standaloneUseCases: UseCaseItemData[] = [];
  for (const uc of data.useCases) {
    if (uc.boundaryId) {
      const list = useCasesByBoundary.get(uc.boundaryId) ?? [];
      list.push(uc);
      useCasesByBoundary.set(uc.boundaryId, list);
    } else {
      standaloneUseCases.push(uc);
    }
  }

  for (const boundary of data.boundaries) {
    const members = useCasesByBoundary.get(boundary.id) ?? [];
    lines.push(`  systemBoundary ${boundary.id}("${boundary.label}")`);
    for (const uc of members) {
      const st = uc.stereotype ? ` <<${uc.stereotype}>>` : '';
      lines.push(`    ${uc.id}("${uc.label}")${st}`);
    }
    lines.push('  end');
  }

  for (const uc of standaloneUseCases) {
    const st = uc.stereotype ? ` <<${uc.stereotype}>>` : '';
    lines.push(`  ${uc.id}("${uc.label}")${st}`);
  }

  for (const rel of data.relations) {
    switch (rel.type) {
      case 'include':
        lines.push(`  ${rel.sourceId} ..>:include ${rel.targetId}`);
        break;
      case 'extend':
        lines.push(`  ${rel.sourceId} ..>:extend ${rel.targetId}`);
        break;
      case 'generalization':
        lines.push(`  ${rel.sourceId} --|> ${rel.targetId}`);
        break;
      case 'directed':
        lines.push(
          rel.label
            ? `  ${rel.sourceId} -- "${rel.label}" --> ${rel.targetId}`
            : `  ${rel.sourceId} --> ${rel.targetId}`
        );
        break;
      case 'association':
      default:
        lines.push(
          rel.label
            ? `  ${rel.sourceId} -- "${rel.label}" -- ${rel.targetId}`
            : `  ${rel.sourceId} -- ${rel.targetId}`
        );
        break;
    }
  }

  for (const note of data.notes) {
    lines.push(`  note for ${note.targetId} "${note.text}"`);
  }

  lines.push(formatGuiStateLine(data));
  return lines.join('\n');
}

function isValidUseCaseGuiState(val: unknown): val is UseCaseDiagramData {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    return false;
  }
  const rec = val as Record<string, unknown>;
  return (
    rec.diagramType === 'usecase' &&
    Array.isArray(rec.actors) &&
    Array.isArray(rec.useCases)
  );
}

function parseEntitySpec(
  raw: string
): { id: string; label?: string; stereotype?: string } | null {
  let rest = raw.trim();
  if (!rest) return null;

  // Strip optional :::class1,class2
  rest = rest.replace(/\s*:::[a-zA-Z0-9_,\s-]+$/, '').trim();

  let stereotype: string | undefined;
  const stMatch = rest.match(/<<([^>]+)>>\s*$/);
  if (stMatch) {
    stereotype = sanitizeUseCaseStereotype(stMatch[1]);
    rest = rest.slice(0, stMatch.index).trim();
  }

  // Strip optional metadata @{ ... }
  rest = rest.replace(/@\{[^}]*\}\s*$/, '').trim();

  const parenMatch = rest.match(/^([a-zA-Z0-9_]+)\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)$/);
  if (parenMatch) {
    const id = parenMatch[1];
    const label = (parenMatch[2] ?? parenMatch[3] ?? parenMatch[4] ?? id).trim();
    return { id, label, ...(stereotype ? { stereotype } : {}) };
  }

  const bracketMatch = rest.match(/^([a-zA-Z0-9_]+)\[\s*(?:"([^"]*)"|'([^']*)'|([^\]]*))\s*\]$/);
  if (bracketMatch) {
    const id = bracketMatch[1];
    const label = (bracketMatch[2] ?? bracketMatch[3] ?? bracketMatch[4] ?? id).trim();
    return { id, label, ...(stereotype ? { stereotype } : {}) };
  }

  const bareMatch = rest.match(/^([a-zA-Z_][a-zA-Z0-9_]*)$/);
  if (bareMatch) {
    return { id: bareMatch[1], ...(stereotype ? { stereotype } : {}) };
  }

  return null;
}

export function parseUseCaseCodeToGuiData(code: string): UseCaseDiagramData {
  const lines = code.split(/\r?\n/);
  const guiState = extractGuiStateJson<UseCaseDiagramData>(
    lines,
    isValidUseCaseGuiState
  );
  if (guiState) {
    return normalizeUseCaseData({
      ...guiState,
      boundaries: Array.isArray(guiState.boundaries) ? guiState.boundaries : [],
      relations: Array.isArray(guiState.relations) ? guiState.relations : [],
      notes: Array.isArray(guiState.notes) ? guiState.notes : [],
    });
  }

  let inFrontmatter = false;
  let title: string | undefined;
  let direction: UseCaseDirection = 'LR';
  const actorMap = new Map<string, UseCaseActorData>();
  const boundaries: UseCaseBoundaryData[] = [];
  const useCaseMap = new Map<string, UseCaseItemData>();
  const relations: UseCaseRelationData[] = [];
  const notes: UseCaseNoteData[] = [];
  const comments: string[] = [];
  let activeBoundaryId: string | undefined;

  const ensureEntity = (
    spec: { id: string; label?: string; stereotype?: string },
    asActor: boolean,
    boundaryId?: string
  ): string => {
    const id = sanitizeUseCaseId(spec.id);
    if (actorMap.has(id)) {
      const existing = actorMap.get(id)!;
      if (spec.label) existing.label = sanitizeUseCaseText(spec.label, existing.label);
      if (spec.stereotype) existing.stereotype = spec.stereotype;
      return id;
    }
    if (useCaseMap.has(id)) {
      const existing = useCaseMap.get(id)!;
      if (spec.label) existing.label = sanitizeUseCaseText(spec.label, existing.label);
      if (spec.stereotype) existing.stereotype = spec.stereotype;
      if (boundaryId && !existing.boundaryId) existing.boundaryId = boundaryId;
      return id;
    }
    if (asActor) {
      actorMap.set(id, {
        id,
        label: sanitizeUseCaseText(spec.label ?? id, id),
        ...(spec.stereotype ? { stereotype: spec.stereotype } : {}),
      });
    } else {
      useCaseMap.set(id, {
        id,
        label: sanitizeUseCaseText(spec.label ?? id, id),
        ...(boundaryId ? { boundaryId } : {}),
        ...(spec.stereotype ? { stereotype: spec.stereotype } : {}),
      });
    }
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

    if (/^usecase-beta\b/i.test(trimmed)) continue;

    const dirMatch = trimmed.match(/^direction\s+(LR|TB|TD|BT|RL)$/i);
    if (dirMatch) {
      const dir = dirMatch[1].toUpperCase();
      if (DIRECTION_SET.has(dir)) {
        direction = dir as UseCaseDirection;
      }
      continue;
    }

    if (/^end$/i.test(trimmed)) {
      activeBoundaryId = undefined;
      continue;
    }

    const boundaryMatch = trimmed.match(/^systemBoundary\s+(.+)$/i);
    if (boundaryMatch) {
      const spec = parseEntitySpec(boundaryMatch[1]);
      if (spec) {
        const bId = sanitizeUseCaseId(spec.id, `boundary_${boundaries.length + 1}`);
        boundaries.push({
          id: bId,
          label: sanitizeUseCaseText(spec.label ?? bId, bId),
        });
        activeBoundaryId = bId;
      }
      continue;
    }

    const noteMatch = trimmed.match(
      /^note\s+for\s+([a-zA-Z0-9_]+)\s+(?:"([^"]*)"|'([^']*)'|(.+))$/i
    );
    if (noteMatch) {
      const targetId = sanitizeUseCaseId(noteMatch[1]);
      const text = sanitizeUseCaseText(noteMatch[2] ?? noteMatch[3] ?? noteMatch[4] ?? '', '');
      if (text) {
        notes.push({
          id: `ucnote_${notes.length + 1}`,
          targetId,
          text,
        });
      }
      continue;
    }

    if (/^(?:classDef|class|style)\b/i.test(trimmed)) continue;

    // Semantic relations: ..>:include or ..>:extend
    const semMatch = trimmed.match(/^(.+?)\s+\.\.>\s*:\s*(include|extend)\s+(.+)$/i);
    if (semMatch) {
      const leftRaw = semMatch[1].trim();
      const leftAsActor = /^actor\s+/i.test(leftRaw);
      const srcSpec = parseEntitySpec(leftRaw.replace(/^actor\s+/i, ''));
      const tgtSpec = parseEntitySpec(semMatch[3]);
      if (srcSpec && tgtSpec) {
        const sourceId = ensureEntity(srcSpec, leftAsActor, activeBoundaryId);
        const targetId = ensureEntity(tgtSpec, false, activeBoundaryId);
        relations.push({
          id: `ucrel_${relations.length + 1}`,
          sourceId,
          targetId,
          type: semMatch[2].toLowerCase() as UseCaseRelationType,
        });
      }
      continue;
    }

    // Generalization: --|>
    const genMatch = trimmed.match(/^(.+?)\s+--\|>\s+(.+)$/);
    if (genMatch) {
      const leftRaw = genMatch[1].trim();
      const leftAsActor = /^actor\s+/i.test(leftRaw);
      const srcSpec = parseEntitySpec(leftRaw.replace(/^actor\s+/i, ''));
      const tgtSpec = parseEntitySpec(genMatch[2]);
      if (srcSpec && tgtSpec) {
        const sourceId = ensureEntity(srcSpec, leftAsActor, activeBoundaryId);
        const targetId = ensureEntity(tgtSpec, leftAsActor, activeBoundaryId);
        relations.push({
          id: `ucrel_${relations.length + 1}`,
          sourceId,
          targetId,
          type: 'generalization',
        });
      }
      continue;
    }

    // Labeled solid association or directed: A -- "label" --> B / A -- "label" -- B
    const labeledRelMatch = trimmed.match(
      /^(.+?)\s+--\s+(?:"([^"]*)"|'([^']*)')\s+(--+>?)\s+(.+)$/
    );
    if (labeledRelMatch) {
      const leftRaw = labeledRelMatch[1].trim();
      const leftAsActor = /^actor\s+/i.test(leftRaw);
      const srcSpec = parseEntitySpec(leftRaw.replace(/^actor\s+/i, ''));
      const tgtSpec = parseEntitySpec(labeledRelMatch[5]);
      if (srcSpec && tgtSpec) {
        const sourceId = ensureEntity(srcSpec, leftAsActor, activeBoundaryId);
        const targetId = ensureEntity(tgtSpec, false, activeBoundaryId);
        const lbl = sanitizeUseCaseText(labeledRelMatch[2] ?? labeledRelMatch[3] ?? '', '');
        const op = labeledRelMatch[4];
        relations.push({
          id: `ucrel_${relations.length + 1}`,
          sourceId,
          targetId,
          type: op.includes('>') ? 'directed' : 'association',
          ...(lbl ? { label: lbl } : {}),
        });
      }
      continue;
    }

    // Unlabeled solid relations: A --> B, A <-- B, A -- B
    const simpleRelMatch = trimmed.match(/^(.+?)\s+(--+>|<-+|--+)\s+(.+)$/);
    if (simpleRelMatch) {
      const leftRaw = simpleRelMatch[1].trim();
      const leftAsActor = /^actor\s+/i.test(leftRaw);
      const srcSpec = parseEntitySpec(leftRaw.replace(/^actor\s+/i, ''));
      const op = simpleRelMatch[2];
      const tgtSpec = parseEntitySpec(simpleRelMatch[3]);
      if (srcSpec && tgtSpec) {
        const leftId = ensureEntity(srcSpec, leftAsActor, activeBoundaryId);
        const rightId = ensureEntity(tgtSpec, false, activeBoundaryId);
        const isBackward = op.startsWith('<');
        relations.push({
          id: `ucrel_${relations.length + 1}`,
          sourceId: isBackward ? rightId : leftId,
          targetId: isBackward ? leftId : rightId,
          type: op.includes('>') || op.includes('<') ? 'directed' : 'association',
        });
      }
      continue;
    }

    // Standalone actor declaration(s): actor a1("User"), a2("Admin")
    const actorDeclMatch = trimmed.match(/^actor\s+(.+)$/i);
    if (actorDeclMatch) {
      const parts = actorDeclMatch[1].split(',').map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        const spec = parseEntitySpec(part);
        if (spec) {
          ensureEntity(spec, true);
        }
      }
      continue;
    }

    // Standalone use case declaration
    const entitySpec = parseEntitySpec(trimmed);
    if (entitySpec) {
      ensureEntity(entitySpec, false, activeBoundaryId);
    }
  }

  return normalizeUseCaseData({
    diagramType: 'usecase',
    ...(title ? { title } : {}),
    direction,
    actors: [...actorMap.values()],
    boundaries,
    useCases: [...useCaseMap.values()],
    relations,
    notes,
    comments,
  });
}
