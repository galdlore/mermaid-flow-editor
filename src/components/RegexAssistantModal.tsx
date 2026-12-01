import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Sparkles, X } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  compileBlock,
  compileBlocks,
  getBlockLabels,
  getBlockValuePlaceholders,
  isAnchorBlock,
  needValueInput,
} from '../utils/regex/builder';
import {
  DEFAULT_EXACT_COUNT,
  DEFAULT_RANGE_MAX,
  DEFAULT_RANGE_MIN,
  EXPLAIN_INDENT_PX,
  MAX_CAPTURE_GROUPS_PREVIEW,
  MAX_EXPLAIN_DEPTH,
  TEST_DEBOUNCE_MS,
} from '../utils/regex/constants';
import { explainRegex } from '../utils/regex/explainer';
import { getPresets } from '../utils/regex/presets';
import { runRegexSafe } from '../utils/regex/tester';
import type {
  BlockKind,
  BuilderBlock,
  PresetDefinition,
  QuantifierKind,
  TestEvaluation,
} from '../utils/regex/types';
import { expandRegexReplacement, type SearchOptions } from '../utils/searchReplace';

export interface RegexAssistantModalProps {
  isOpen: boolean;
  initialPattern: string;
  initialReplacement: string;
  initialOptions: SearchOptions;
  documentText: string;
  onApply: (payload: {
    pattern: string;
    replacement: string;
    options: SearchOptions;
  }) => void;
  onClose: () => void;
}

const BLOCK_KIND_ORDER: readonly BlockKind[] = [
  'literal',
  'anchor_start',
  'anchor_end',
  'word_boundary',
  'non_word_boundary',
  'digit',
  'alnum',
  'alnum_hyphen',
  'alpha',
  'whitespace',
  'any',
  'hiragana',
  'katakana',
  'custom_class',
  'or_choices',
  'capture_group',
  'lookahead_pos',
  'lookahead_neg',
  'lookbehind_pos',
  'lookbehind_neg',
  'raw',
];

const QUANTIFIER_OPTIONS_JA: readonly [QuantifierKind, string][] = [
  ['1', '1回のみ'],
  ['0+', '0回以上 (*)'],
  ['1+', '1回以上 (+)'],
  ['0-1', '0回または1回 (?)'],
  ['exact', '固定回数 ({n})'],
  ['range', '範囲 ({n,m})'],
];

const QUANTIFIER_OPTIONS_EN: readonly [QuantifierKind, string][] = [
  ['1', 'Exactly 1'],
  ['0+', '0 or more (*)'],
  ['1+', '1 or more (+)'],
  ['0-1', '0 or 1 (?)'],
  ['exact', 'Exact ({n})'],
  ['range', 'Range ({n,m})'],
];

const MAX_HIGHLIGHT_DISPLAY_CHARS = 30000;

export default function RegexAssistantModal({
  isOpen,
  initialPattern,
  initialReplacement,
  initialOptions,
  documentText,
  onApply,
  onClose,
}: RegexAssistantModalProps) {
  const { lang, t } = useI18n();
  const blockLabels = useMemo(() => getBlockLabels(lang), [lang]);
  const blockPlaceholders = useMemo(() => getBlockValuePlaceholders(lang), [lang]);
  const presets = useMemo(() => getPresets(lang), [lang]);
  const quantifierOptions = lang === 'en' ? QUANTIFIER_OPTIONS_EN : QUANTIFIER_OPTIONS_JA;

  const blockSeqRef = useRef(0);
  const nextBlockId = (): string => {
    blockSeqRef.current += 1;
    return `rb_${blockSeqRef.current}`;
  };

  const [pattern, setPattern] = useState(initialPattern);
  const [replacement, setReplacement] = useState(initialReplacement);
  const [flagI, setFlagI] = useState(!initialOptions.caseSensitive);
  const [flagM, setFlagM] = useState(initialOptions.multiline);
  const [flagS, setFlagS] = useState(initialOptions.dotAll);
  const [activeTab, setActiveTab] = useState<'builder' | 'explainer'>(() =>
    initialPattern.trim() ? 'explainer' : 'builder'
  );
  const [blocks, setBlocks] = useState<BuilderBlock[]>([]);
  const [selectedKind, setSelectedKind] = useState<BlockKind>('literal');
  const [sourceMode, setSourceMode] = useState<'document' | 'sample'>('document');
  const [sampleText, setSampleText] = useState(presets[0]?.sampleText ?? '');
  const [matchCasesText, setMatchCasesText] = useState('');
  const [excludeCasesText, setExcludeCasesText] = useState('');
  const [copied, setCopied] = useState(false);
  const [evaluation, setEvaluation] = useState<TestEvaluation>({
    valid: true,
    matches: [],
    matchCaseResults: [],
    excludeCaseResults: [],
  });

  const prevOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = isOpen && !prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (justOpened) {
      setPattern(initialPattern);
      setReplacement(initialReplacement);
      setFlagI(!initialOptions.caseSensitive);
      setFlagM(initialOptions.multiline);
      setFlagS(initialOptions.dotAll);
      setActiveTab(initialPattern.trim() ? 'explainer' : 'builder');
      setSourceMode('document');
      setCopied(false);
    }
  }, [isOpen, initialPattern, initialReplacement, initialOptions]);

  const effectiveFlags = useMemo(() => {
    let f = 'g';
    if (flagI) f += 'i';
    if (flagM) f += 'm';
    if (flagS) f += 's';
    return f;
  }, [flagI, flagM, flagS]);

  const explainResult = useMemo(
    () => (isOpen ? explainRegex(pattern, effectiveFlags, lang) : null),
    [isOpen, pattern, effectiveFlags, lang]
  );

  const testSourceText = sourceMode === 'document' ? documentText : sampleText;
  const matchCases = useMemo(
    () => matchCasesText.split(/\r?\n/).filter((line) => line.length > 0),
    [matchCasesText]
  );
  const excludeCases = useMemo(
    () => excludeCasesText.split(/\r?\n/).filter((line) => line.length > 0),
    [excludeCasesText]
  );

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void runRegexSafe(
        pattern,
        effectiveFlags,
        testSourceText,
        matchCases,
        excludeCases
      ).then((res) => {
        if (!cancelled && !res.cancelled) {
          setEvaluation(res);
        }
      });
    }, TEST_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, pattern, effectiveFlags, testSourceText, matchCases, excludeCases]);

  const highlightedNodes = useMemo((): ReactNode => {
    if (!isOpen) {
      return null;
    }
    const visibleText =
      testSourceText.length > MAX_HIGHLIGHT_DISPLAY_CHARS
        ? testSourceText.slice(0, MAX_HIGHLIGHT_DISPLAY_CHARS)
        : testSourceText;

    if (!evaluation.valid || evaluation.matches.length === 0) {
      return visibleText || t.findReplace.noMatchesPreview;
    }

    const parts: ReactNode[] = [];
    let cursor = 0;
    evaluation.matches.forEach((m, idx) => {
      if (m.index >= visibleText.length) {
        return;
      }
      const end = Math.min(m.index + m.length, visibleText.length);
      if (m.index > cursor) {
        parts.push(visibleText.slice(cursor, m.index));
      }
      if (end > m.index) {
        parts.push(
          <mark key={`${m.index}-${idx}`} className="regex-preview-mark">
            {visibleText.slice(m.index, end)}
          </mark>
        );
      }
      cursor = Math.max(cursor, end);
    });
    if (cursor < visibleText.length) {
      parts.push(visibleText.slice(cursor));
    }
    return parts;
  }, [isOpen, evaluation, testSourceText, t.findReplace.noMatchesPreview]);

  const replacePreviews = useMemo(() => {
    if (!isOpen || !replacement || !evaluation.valid || evaluation.matches.length === 0) {
      return [];
    }
    return evaluation.matches.slice(0, 20).map((m) => ({
      before: m.text,
      after: expandRegexReplacement(
        replacement,
        {
          start: m.index,
          end: m.index + m.length,
          text: m.text,
          groups: m.groups,
          namedGroups: m.namedGroups,
        },
        testSourceText
      ),
    }));
  }, [isOpen, evaluation, replacement, testSourceText]);

  if (!isOpen) {
    return null;
  }

  const syncFromBlocks = (nextBlocks: BuilderBlock[]): void => {
    setBlocks(nextBlocks);
    setPattern(compileBlocks(nextBlocks));
  };

  const handleSelectPreset = (preset: PresetDefinition): void => {
    const nextBlocks = preset.blocks.map((b) => ({ ...b, id: nextBlockId() }));
    setBlocks(nextBlocks);
    setPattern(compileBlocks(nextBlocks));
    setFlagI(preset.flags.includes('i'));
    setFlagM(preset.flags.includes('m'));
    setFlagS(preset.flags.includes('s'));
    setSampleText(preset.sampleText);
    setMatchCasesText(preset.matchCases.join('\n'));
    setExcludeCasesText(preset.excludeCases.join('\n'));
    setSourceMode('sample');
    setActiveTab('builder');
  };

  const handleAddBlock = (): void => {
    const newBlock: BuilderBlock = {
      id: nextBlockId(),
      kind: selectedKind,
      value: '',
      quantifier: '1',
    };
    syncFromBlocks([...blocks, newBlock]);
  };

  const handleMoveBlock = (fromIdx: number, toIdx: number): void => {
    if (toIdx < 0 || toIdx >= blocks.length) {
      return;
    }
    const next = [...blocks];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    syncFromBlocks(next);
  };

  const handleUpdateBlock = (index: number, patch: Partial<BuilderBlock>): void => {
    const next = blocks.map((b, idx) => (idx === index ? { ...b, ...patch } : b));
    syncFromBlocks(next);
  };

  const handleRemoveBlock = (index: number): void => {
    syncFromBlocks(blocks.filter((_, idx) => idx !== index));
  };

  const handleCopyPattern = async (): Promise<void> => {
    if (!pattern) return;
    try {
      await navigator.clipboard?.writeText(pattern);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // クリップボード権限がない環境は無視する
    }
  };

  const handleApply = (): void => {
    onApply({
      pattern,
      replacement,
      options: {
        ...initialOptions,
        useRegex: true,
        caseSensitive: !flagI,
        multiline: flagM,
        dotAll: flagS,
      },
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.findReplace.modalTitle}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="regex-modal">
        <div className="modal-header">
          <div className="modal-title-group">
            <h2>{t.findReplace.modalTitle}</h2>
            <span className="modal-subtitle">{t.findReplace.modalSubtitle}</span>
          </div>
          <div className="modal-header-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>
              <X size={14} />
              <span>{t.findReplace.cancelBtn}</span>
            </button>
            <button type="button" className="btn-primary" onClick={handleApply}>
              <Sparkles size={14} />
              <span>{t.findReplace.applyToSearchBtn}</span>
            </button>
          </div>
        </div>

        <div className="regex-modal-top">
          <div className="regex-pattern-grid">
            <div className="regex-field-box">
              <label className="regex-field-label" htmlFor="regex-assistant-pattern">
                {t.findReplace.patternLabel}
              </label>
              <div className="regex-input-row">
                <input
                  id="regex-assistant-pattern"
                  type="text"
                  className="regex-mono-input"
                  value={pattern}
                  onChange={(event) => setPattern(event.target.value)}
                  placeholder={t.findReplace.patternPlaceholder}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleCopyPattern()}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  <span>
                    {copied ? t.findReplace.copiedBtn : t.findReplace.copyPatternBtn}
                  </span>
                </button>
              </div>
            </div>

            <div className="regex-field-box">
              <label className="regex-field-label" htmlFor="regex-assistant-replacement">
                {t.findReplace.replacementLabel}
              </label>
              <input
                id="regex-assistant-replacement"
                type="text"
                className="regex-mono-input"
                value={replacement}
                onChange={(event) => setReplacement(event.target.value)}
                placeholder={t.findReplace.replacementPlaceholder}
              />
            </div>
          </div>

          <div className="regex-flags-row">
            <span className="regex-field-label">{t.findReplace.flagsLabel}</span>
            <label className="regex-flag-label">
              <input
                type="checkbox"
                checked={flagI}
                onChange={(event) => setFlagI(event.target.checked)}
              />
              <span>{t.findReplace.flagIgnoreCase}</span>
            </label>
            <label className="regex-flag-label">
              <input
                type="checkbox"
                checked={flagM}
                onChange={(event) => setFlagM(event.target.checked)}
              />
              <span>{t.findReplace.flagMultiline}</span>
            </label>
            <label className="regex-flag-label">
              <input
                type="checkbox"
                checked={flagS}
                onChange={(event) => setFlagS(event.target.checked)}
              />
              <span>{t.findReplace.flagDotAll}</span>
            </label>
          </div>
        </div>

        <div className="regex-modal-body">
          <div className="regex-col-left">
            <div className="regex-tabs-bar" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'builder'}
                className={`regex-tab-btn ${activeTab === 'builder' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('builder')}
              >
                {t.findReplace.tabBuilder}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'explainer'}
                className={`regex-tab-btn ${activeTab === 'explainer' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('explainer')}
              >
                {t.findReplace.tabExplainer}
              </button>
            </div>

            {activeTab === 'builder' ? (
              <div className="regex-tab-panel">
                <div className="regex-section-box">
                  <div className="regex-section-heading">{t.findReplace.presetsLabel}</div>
                  <div className="regex-presets-wrap">
                    {presets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className="regex-preset-btn"
                        title={preset.description}
                        onClick={() => handleSelectPreset(preset)}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="regex-block-list">
                  {blocks.length === 0 ? (
                    <p className="regex-hint-text">{t.findReplace.emptyBlocksHint}</p>
                  ) : (
                    blocks.map((block, index) => (
                      <div key={block.id} className="regex-block-card">
                        <div className="regex-block-head">
                          <div className="regex-block-title">
                            <span>
                              {index + 1}. {blockLabels[block.kind]}
                            </span>
                            <code className="regex-code-badge">
                              {compileBlock(block) || (lang === 'en' ? '(empty)' : '(空)')}
                            </code>
                          </div>
                          <div className="regex-block-actions">
                            <button
                              type="button"
                              className="regex-mini-btn"
                              disabled={index === 0}
                              onClick={() => handleMoveBlock(index, index - 1)}
                            >
                              {t.findReplace.moveUpBtn}
                            </button>
                            <button
                              type="button"
                              className="regex-mini-btn"
                              disabled={index === blocks.length - 1}
                              onClick={() => handleMoveBlock(index, index + 1)}
                            >
                              {t.findReplace.moveDownBtn}
                            </button>
                            <button
                              type="button"
                              className="regex-mini-btn"
                              onClick={() => handleRemoveBlock(index)}
                            >
                              {t.findReplace.removeBtn}
                            </button>
                          </div>
                        </div>

                        {needValueInput(block.kind) && (
                          <div className="regex-block-controls">
                            <input
                              type="text"
                              value={block.value}
                              placeholder={blockPlaceholders[block.kind] ?? ''}
                              onChange={(event) =>
                                handleUpdateBlock(index, { value: event.target.value })
                              }
                            />
                            {block.kind === 'custom_class' && (
                              <label className="regex-flag-label">
                                <input
                                  type="checkbox"
                                  checked={Boolean(block.negate)}
                                  onChange={(event) =>
                                    handleUpdateBlock(index, { negate: event.target.checked })
                                  }
                                />
                                <span>{t.findReplace.negateClassLabel}</span>
                              </label>
                            )}
                            {block.kind === 'capture_group' && (
                              <input
                                type="text"
                                value={block.groupName ?? ''}
                                placeholder={t.findReplace.groupNamePlaceholder}
                                onChange={(event) =>
                                  handleUpdateBlock(index, { groupName: event.target.value })
                                }
                              />
                            )}
                          </div>
                        )}

                        {!isAnchorBlock(block.kind) && (
                          <div className="regex-block-controls">
                            <span className="regex-field-label">
                              {t.findReplace.quantifierLabel}
                            </span>
                            <select
                              value={block.quantifier}
                              onChange={(event) => {
                                const q = event.target.value as QuantifierKind;
                                const patch: Partial<BuilderBlock> = { quantifier: q };
                                if (q === 'exact' && block.min === undefined) {
                                  patch.min = DEFAULT_EXACT_COUNT;
                                }
                                if (q === 'range') {
                                  if (block.min === undefined) patch.min = DEFAULT_RANGE_MIN;
                                  if (block.max === undefined) patch.max = DEFAULT_RANGE_MAX;
                                }
                                handleUpdateBlock(index, patch);
                              }}
                            >
                              {quantifierOptions.map(([val, label]) => (
                                <option key={val} value={val}>
                                  {label}
                                </option>
                              ))}
                            </select>

                            {(block.quantifier === 'exact' || block.quantifier === 'range') && (
                              <input
                                type="number"
                                min={0}
                                value={block.min ?? DEFAULT_RANGE_MIN}
                                onChange={(event) =>
                                  handleUpdateBlock(index, {
                                    min: Number(event.target.value),
                                  })
                                }
                              />
                            )}
                            {block.quantifier === 'range' && (
                              <input
                                type="number"
                                min={0}
                                placeholder="∞"
                                value={block.max !== undefined ? block.max : ''}
                                onChange={(event) =>
                                  handleUpdateBlock(index, {
                                    max:
                                      event.target.value === ''
                                        ? undefined
                                        : Number(event.target.value),
                                  })
                                }
                              />
                            )}
                            {block.quantifier !== '1' && block.quantifier !== 'exact' && (
                              <label className="regex-flag-label">
                                <input
                                  type="checkbox"
                                  checked={Boolean(block.lazy)}
                                  onChange={(event) =>
                                    handleUpdateBlock(index, { lazy: event.target.checked })
                                  }
                                />
                                <span>{t.findReplace.lazyLabel}</span>
                              </label>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="regex-add-bar">
                  <select
                    aria-label={t.findReplace.addBlockBtn}
                    value={selectedKind}
                    onChange={(event) => setSelectedKind(event.target.value as BlockKind)}
                  >
                    {BLOCK_KIND_ORDER.map((kind) => (
                      <option key={kind} value={kind}>
                        {blockLabels[kind]}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn-secondary" onClick={handleAddBlock}>
                    {t.findReplace.addBlockBtn}
                  </button>
                  {blocks.length > 0 && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => syncFromBlocks([])}
                    >
                      {t.findReplace.clearBlocksBtn}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="regex-tab-panel">
                {explainResult && !explainResult.valid && (
                  <div className="regex-error-banner" role="alert">
                    {explainResult.error}
                  </div>
                )}

                <div className="regex-section-box">
                  <div className="regex-section-heading">
                    {t.findReplace.explainSummaryHeading}
                  </div>
                  <div className="regex-summary-card">{explainResult?.summary}</div>
                </div>

                <div className="regex-section-box">
                  <div className="regex-section-heading">
                    {t.findReplace.explainNodesHeading}
                  </div>
                  {explainResult && explainResult.nodes.length > 0 ? (
                    explainResult.nodes.map((node, idx) => (
                      <div
                        key={`${idx}-${node.raw}`}
                        className="regex-explain-node"
                        style={{
                          marginLeft: `${Math.min(node.depth, MAX_EXPLAIN_DEPTH) * EXPLAIN_INDENT_PX}px`,
                        }}
                      >
                        <div className="regex-explain-node-head">
                          <code className="regex-code-badge">{node.raw}</code>
                          <strong>{node.label}</strong>
                        </div>
                        <div className="regex-explain-node-detail">{node.detail}</div>
                      </div>
                    ))
                  ) : (
                    <p className="regex-hint-text">{t.findReplace.noNodesHint}</p>
                  )}
                </div>

                <div className="regex-section-box">
                  <div className="regex-section-heading">
                    {t.findReplace.explainPitfallsHeading}
                  </div>
                  {explainResult && explainResult.pitfalls.length > 0 ? (
                    explainResult.pitfalls.map((pf, idx) => (
                      <div key={idx} className={`regex-pitfall-item ${pf.severity}`}>
                        <div className="regex-pitfall-title">{pf.title}</div>
                        <div>{pf.message}</div>
                      </div>
                    ))
                  ) : (
                    <p className="regex-hint-text">{t.findReplace.noPitfallsHint}</p>
                  )}
                </div>

                {explainResult && explainResult.flavorNotes.length > 0 && (
                  <div className="regex-section-box">
                    <div className="regex-section-heading">
                      {t.findReplace.explainNotesHeading}
                    </div>
                    {explainResult.flavorNotes.map((note, idx) => (
                      <p key={idx} className="regex-hint-text">
                        {note}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="regex-col-right">
            <div className="regex-preview-header">
              <span className="regex-section-heading">{t.findReplace.previewHeading}</span>
              <div className="regex-source-toggle">
                <button
                  type="button"
                  className={sourceMode === 'document' ? 'is-active' : ''}
                  onClick={() => setSourceMode('document')}
                >
                  {t.findReplace.sourceDocumentBtn}
                </button>
                <button
                  type="button"
                  className={sourceMode === 'sample' ? 'is-active' : ''}
                  onClick={() => setSourceMode('sample')}
                >
                  {t.findReplace.sourceSampleBtn}
                </button>
              </div>
            </div>

            {sourceMode === 'sample' && (
              <textarea
                className="regex-sample-textarea"
                value={sampleText}
                onChange={(event) => setSampleText(event.target.value)}
                placeholder={t.findReplace.samplePlaceholder}
              />
            )}

            {evaluation.timedOut && (
              <div className="regex-error-banner" role="alert">
                {t.findReplace.timedOutLabel}
              </div>
            )}
            {!evaluation.valid && evaluation.error && (
              <div className="regex-error-banner" role="alert">
                {evaluation.error}
              </div>
            )}

            <div className="regex-preview-header">
              <span className="regex-hint-text">
                {t.findReplace.matchesCountLabel(
                  evaluation.matches.length,
                  Boolean(evaluation.truncated)
                )}
              </span>
            </div>

            <div className="regex-preview-surface">{highlightedNodes}</div>

            {evaluation.matches.some((m) => m.groups.length > 0) && (
              <div className="regex-section-box">
                <div className="regex-section-heading">
                  {t.findReplace.captureGroupsLabel}
                </div>
                {evaluation.matches
                  .slice(0, MAX_CAPTURE_GROUPS_PREVIEW)
                  .map((m, idx) => (
                    <div key={idx} className="regex-case-row">
                      <span>#{idx + 1}</span>
                      <span>
                        {m.groups.map((g, gi) => `$${gi + 1}="${g}"`).join(' ')}
                      </span>
                    </div>
                  ))}
              </div>
            )}

            {replacePreviews.length > 0 && (
              <div className="regex-section-box">
                <div className="regex-section-heading">
                  {t.findReplace.replacePreviewHeading}
                </div>
                <div className="regex-replace-diff-list">
                  {replacePreviews.map((row, idx) => (
                    <div key={idx} className="regex-replace-diff-row">
                      <span className="regex-diff-before">{row.before}</span>
                      <span>→</span>
                      <span className="regex-diff-after">{row.after}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="regex-section-box">
              <div className="regex-section-heading">{t.findReplace.testCasesHeading}</div>
              <div className="regex-cases-grid">
                <div>
                  <div className="regex-field-label">{t.findReplace.matchCasesLabel}</div>
                  <textarea
                    className="regex-cases-textarea"
                    value={matchCasesText}
                    onChange={(event) => setMatchCasesText(event.target.value)}
                  />
                  {evaluation.matchCaseResults.length > 0 && (
                    <div className="regex-case-results">
                      {evaluation.matchCaseResults.map((res, idx) => (
                        <div key={idx} className="regex-case-row">
                          <span>{res.input}</span>
                          <span
                            className={`regex-case-badge ${res.passed ? 'pass' : 'fail'}`}
                          >
                            {res.passed ? t.findReplace.passLabel : t.findReplace.failLabel}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <div className="regex-field-label">{t.findReplace.excludeCasesLabel}</div>
                  <textarea
                    className="regex-cases-textarea"
                    value={excludeCasesText}
                    onChange={(event) => setExcludeCasesText(event.target.value)}
                  />
                  {evaluation.excludeCaseResults.length > 0 && (
                    <div className="regex-case-results">
                      {evaluation.excludeCaseResults.map((res, idx) => (
                        <div key={idx} className="regex-case-row">
                          <span>{res.input}</span>
                          <span
                            className={`regex-case-badge ${res.passed ? 'pass' : 'fail'}`}
                          >
                            {res.passed ? t.findReplace.passLabel : t.findReplace.failLabel}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
