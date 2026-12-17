import { useEffect, useRef, type KeyboardEvent } from 'react';
import {
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Regex,
  Replace,
  ReplaceAll,
  Sparkles,
  WholeWord,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { SearchOptions } from '../utils/searchReplace';

export interface FindReplaceBarProps {
  isOpen: boolean;
  replaceExpanded: boolean;
  focusTrigger: number;
  query: string;
  replacement: string;
  options: SearchOptions;
  matchCount: number;
  activeIndex: number;
  truncated: boolean;
  error?: string;
  editorMode: 'wysiwyg' | 'split';
  onToggleReplaceExpanded: () => void;
  onChangeQuery: (next: string) => void;
  onChangeReplacement: (next: string) => void;
  onChangeOptions: (next: SearchOptions) => void;
  onPrev: () => void;
  onNext: () => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  onOpenRegexAssistant: () => void;
  onClose: () => void;
}

export default function FindReplaceBar({
  isOpen,
  replaceExpanded,
  focusTrigger,
  query,
  replacement,
  options,
  matchCount,
  activeIndex,
  truncated,
  error,
  editorMode,
  onToggleReplaceExpanded,
  onChangeQuery,
  onChangeReplacement,
  onChangeOptions,
  onPrev,
  onNext,
  onReplace,
  onReplaceAll,
  onOpenRegexAssistant,
  onClose,
}: FindReplaceBarProps) {
  const { t } = useI18n();
  const findInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    requestAnimationFrame(() => {
      if (replaceExpanded && query.length > 0 && replaceInputRef.current) {
        replaceInputRef.current.focus();
        replaceInputRef.current.select();
        return;
      }
      if (findInputRef.current) {
        findInputRef.current.focus();
        findInputRef.current.select();
      }
    });
  }, [isOpen, focusTrigger, replaceExpanded]);

  if (!isOpen) {
    return null;
  }

  const handleFindKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) {
        onPrev();
      } else {
        onNext();
      }
    }
  };

  const handleReplaceKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      onReplace();
    }
  };

  const insertEscapeIntoInput = (
    inputEl: HTMLInputElement | null,
    currentVal: string,
    escapeSeq: '\\t' | '\\n',
    onChangeVal: (next: string) => void
  ): void => {
    const start = inputEl?.selectionStart ?? currentVal.length;
    const end = inputEl?.selectionEnd ?? currentVal.length;
    const nextVal = currentVal.slice(0, start) + escapeSeq + currentVal.slice(end);
    onChangeVal(nextVal);
    if (!options.useRegex && !options.useEscape) {
      onChangeOptions({ ...options, useEscape: true });
    }
    requestAnimationFrame(() => {
      if (!inputEl) {
        return;
      }
      inputEl.focus();
      const cursor = start + escapeSeq.length;
      inputEl.setSelectionRange(cursor, cursor);
    });
  };

  const hasMatches = matchCount > 0 && !error;
  const countLabel =
    !query || error
      ? ''
      : matchCount === 0
        ? t.findReplace.noMatches
        : t.findReplace.matchCount(
            Math.max(1, activeIndex + 1),
            matchCount,
            truncated
          );

  return (
    <div
      className="find-replace-bar"
      role="region"
      aria-label={t.toolbar.findReplaceTitle}
    >
      <div className="find-replace-row">
        <button
          type="button"
          className="find-replace-expand-btn"
          onClick={onToggleReplaceExpanded}
          title={t.findReplace.toggleReplaceTitle}
          aria-label={t.findReplace.toggleReplaceTitle}
          aria-expanded={replaceExpanded}
        >
          {replaceExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>

        <div className={`find-input-wrap ${error ? 'is-invalid' : ''}`}>
          <input
            ref={findInputRef}
            type="text"
            className="find-replace-input"
            value={query}
            onChange={(event) => onChangeQuery(event.target.value)}
            onKeyDown={handleFindKeyDown}
            placeholder={t.findReplace.findPlaceholder}
            aria-label={t.findReplace.findPlaceholder}
          />
          <div className="find-opt-group">
            <button
              type="button"
              className={`find-opt-btn ${options.caseSensitive ? 'is-active' : ''}`}
              aria-pressed={options.caseSensitive}
              onClick={() =>
                onChangeOptions({ ...options, caseSensitive: !options.caseSensitive })
              }
              title={t.findReplace.caseSensitiveTitle}
              aria-label={t.findReplace.caseSensitiveTitle}
            >
              <CaseSensitive size={14} />
            </button>
            <button
              type="button"
              className={`find-opt-btn ${options.wholeWord ? 'is-active' : ''}`}
              aria-pressed={options.wholeWord}
              onClick={() =>
                onChangeOptions({ ...options, wholeWord: !options.wholeWord })
              }
              title={t.findReplace.wholeWordTitle}
              aria-label={t.findReplace.wholeWordTitle}
            >
              <WholeWord size={14} />
            </button>
            <button
              type="button"
              className={`find-opt-btn ${options.useRegex ? 'is-active' : ''}`}
              aria-pressed={options.useRegex}
              onClick={() => {
                const nextUseRegex = !options.useRegex;
                onChangeOptions({
                  ...options,
                  useRegex: nextUseRegex,
                  useEscape: nextUseRegex ? false : options.useEscape,
                });
              }}
              title={t.findReplace.regexTitle}
              aria-label={t.findReplace.regexTitle}
            >
              <Regex size={14} />
            </button>
            <button
              type="button"
              className={`find-opt-btn find-opt-mono ${options.useEscape ? 'is-active' : ''}`}
              aria-pressed={Boolean(options.useEscape)}
              onClick={() => {
                const nextUseEscape = !options.useEscape;
                onChangeOptions({
                  ...options,
                  useEscape: nextUseEscape,
                  useRegex: nextUseEscape ? false : options.useRegex,
                });
              }}
              title={t.findReplace.escapeModeTitle}
              aria-label={t.findReplace.escapeModeTitle}
            >
              {t.findReplace.escapeModeLabel}
            </button>
            <button
              type="button"
              className="find-escape-chip"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() =>
                insertEscapeIntoInput(findInputRef.current, query, '\\t', onChangeQuery)
              }
              title={t.findReplace.insertTabTitle}
              aria-label={`${t.findReplace.findPlaceholder} ${t.findReplace.insertTabTitle}`}
            >
              \t
            </button>
            <button
              type="button"
              className="find-escape-chip"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() =>
                insertEscapeIntoInput(findInputRef.current, query, '\\n', onChangeQuery)
              }
              title={t.findReplace.insertNewlineTitle}
              aria-label={`${t.findReplace.findPlaceholder} ${t.findReplace.insertNewlineTitle}`}
            >
              \n
            </button>
          </div>
        </div>

        {options.useRegex && (
          <div className="find-opt-group">
            <button
              type="button"
              className={`find-opt-btn ${options.multiline ? 'is-active' : ''}`}
              aria-pressed={options.multiline}
              onClick={() =>
                onChangeOptions({ ...options, multiline: !options.multiline })
              }
              title={t.findReplace.multilineTitle}
            >
              {t.findReplace.multilineLabel}
            </button>
            <button
              type="button"
              className={`find-opt-btn ${options.dotAll ? 'is-active' : ''}`}
              aria-pressed={options.dotAll}
              onClick={() =>
                onChangeOptions({ ...options, dotAll: !options.dotAll })
              }
              title={t.findReplace.dotAllTitle}
            >
              {t.findReplace.dotAllLabel}
            </button>
          </div>
        )}

        <button
          type="button"
          className="find-regex-helper-btn"
          onClick={onOpenRegexAssistant}
          title={t.findReplace.regexHelperTitle}
        >
          <Sparkles size={13} />
          <span>{t.findReplace.regexHelperBtn}</span>
        </button>

        <span
          className={`find-match-count ${matchCount === 0 ? 'is-empty' : ''}`}
          aria-live="polite"
        >
          {countLabel}
        </span>

        <button
          type="button"
          className="find-action-btn find-action-icon"
          disabled={!hasMatches}
          onClick={onPrev}
          title={t.findReplace.prevMatchTitle}
          aria-label={t.findReplace.prevMatchTitle}
        >
          <ChevronUp size={15} />
        </button>
        <button
          type="button"
          className="find-action-btn find-action-icon"
          disabled={!hasMatches}
          onClick={onNext}
          title={t.findReplace.nextMatchTitle}
          aria-label={t.findReplace.nextMatchTitle}
        >
          <ChevronDown size={15} />
        </button>
        <button
          type="button"
          className="find-action-btn find-action-icon"
          onClick={onClose}
          title={t.findReplace.closeTitle}
          aria-label={t.findReplace.closeTitle}
        >
          <X size={15} />
        </button>
      </div>

      {replaceExpanded && (
        <div className="find-replace-row">
          <span className="find-replace-expand-spacer" aria-hidden="true" />
          <div className="find-input-wrap">
            <input
              ref={replaceInputRef}
              type="text"
              className="find-replace-input"
              value={replacement}
              onChange={(event) => onChangeReplacement(event.target.value)}
              onKeyDown={handleReplaceKeyDown}
              placeholder={t.findReplace.replacePlaceholder}
              aria-label={t.findReplace.replacePlaceholder}
            />
            <div className="find-opt-group">
              <button
                type="button"
                className="find-escape-chip"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() =>
                  insertEscapeIntoInput(
                    replaceInputRef.current,
                    replacement,
                    '\\t',
                    onChangeReplacement
                  )
                }
                title={t.findReplace.insertTabTitle}
                aria-label={`${t.findReplace.replacePlaceholder} ${t.findReplace.insertTabTitle}`}
              >
                \t
              </button>
              <button
                type="button"
                className="find-escape-chip"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() =>
                  insertEscapeIntoInput(
                    replaceInputRef.current,
                    replacement,
                    '\\n',
                    onChangeReplacement
                  )
                }
                title={t.findReplace.insertNewlineTitle}
                aria-label={`${t.findReplace.replacePlaceholder} ${t.findReplace.insertNewlineTitle}`}
              >
                \n
              </button>
            </div>
          </div>
          <button
            type="button"
            className="find-action-btn"
            disabled={!hasMatches}
            onClick={onReplace}
          >
            <Replace size={13} />
            <span>{t.findReplace.replaceBtn}</span>
          </button>
          <button
            type="button"
            className="find-action-btn"
            disabled={!hasMatches}
            onClick={onReplaceAll}
          >
            <ReplaceAll size={13} />
            <span>{t.findReplace.replaceAllBtn}</span>
          </button>
        </div>
      )}

      {(error || editorMode === 'wysiwyg') && (
        <div className="find-replace-meta">
          {error ? (
            <span className="find-replace-error" role="alert">
              {t.findReplace.regexErrorPrefix} {error}
            </span>
          ) : (
            <span>{t.findReplace.wysiwygScopeHint}</span>
          )}
        </div>
      )}
    </div>
  );
}
