import {
  forwardRef, lazy, Suspense, useCallback, useDeferredValue, useEffect,
  useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent,
} from 'react';
import { flushSync } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  FileText,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { WysiwygEditorHandle } from './WysiwygEditor';
import { computeTabIndentEdit, type TabSizeOption } from '../utils/markdownTabIndent';
import { computeListContinueEdit } from '../utils/markdownListContinue';
import {
  computeBlockPrefixToggleEdit,
  computeClearFormattingEdit,
} from '../utils/markdownClearFormatting';
import {
  detectMarkdownTableAtCursor,
  formatMarkdownTable,
  insertMarkdownTableColAfter,
  insertMarkdownTableRowAfter,
  moveMarkdownTableCell,
  setMarkdownTableColumnAlignment,
  type MarkdownTableContext,
  type MarkdownTableEditResult,
} from '../utils/markdownTableHelper';
import { buildMarkdownLink, formatMarkdownLinkDestination } from '../utils/markdownLinks';
import { extractMermaidBlocks } from '../utils/markdownMermaidBlocks';
import { extractCleanPreviewHtml } from '../utils/htmlExport';
import { normalizeCodeLanguage, type HeadingLevel } from '../utils/codeLanguages';
import {
  buildMarkdownImage,
  insertFootnoteInMarkdown,
} from '../utils/markdownFootnotes';
import {
  extractMarkdownHeadings,
  type ExtendedMarkdownInsertKind,
  type MarkdownHeadingItem,
} from '../utils/markdownOutline';
import {
  DEFAULT_SEARCH_OPTIONS,
  findTextMatches,
  replaceAllMatches,
  replaceSingleMatch,
  type SearchOptions,
} from '../utils/searchReplace';
import {
  collectPreviewSourceAnchors,
  interpolateScrollPosition,
} from '../utils/splitScrollSync';
import FindReplaceBar from './FindReplaceBar';
import OutlinePanel from './OutlinePanel';
import type { WysiwygSearchSummary } from './wysiwyg/searchPlugin';

const WysiwygEditor = lazy(() => import('./WysiwygEditor'));
const loadMarkdownPreviewPane = () => import('./MarkdownPreviewPane');
const MarkdownPreviewPane = lazy(loadMarkdownPreviewPane);
const SCROLL_SYNC_STORAGE_KEY = 'mermaid_editor_split_scroll_sync';

function waitForRenderFlush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function buildMarkdownTable(
  rows: number,
  cols: number,
  getColHeader: (index: number) => string,
  bodyCell: string
): string {
  const safeRows = Math.max(1, Math.min(20, rows));
  const safeCols = Math.max(1, Math.min(12, cols));
  const headers = Array.from({ length: safeCols }, (_, index) => getColHeader(index + 1));
  const dividers = Array.from({ length: safeCols }, () => '---');
  const bodyRow = Array.from({ length: safeCols }, () => bodyCell);
  const lines = [
    `| ${headers.join(' | ')} |`,
    `| ${dividers.join(' | ')} |`,
    ...Array.from({ length: safeRows }, () => `| ${bodyRow.join(' | ')} |`),
  ];
  return `\n${lines.join('\n')}\n`;
}

export interface MarkdownEditorHandle {
  applyHeading: (level: HeadingLevel) => void;
  applyBold: () => void;
  applyItalic: () => void;
  applyStrike: () => void;
  applyInlineCode: () => void;
  clearFormatting: () => void;
  applyLink: () => void;
  insertImage: (src: string, alt: string) => void;
  applyBulletList: () => void;
  applyOrderedList: () => void;
  applyTaskList: () => void;
  applyQuote: () => void;
  applyCodeBlock: (language?: string) => void;
  insertFootnote: (label: string, noteText: string) => void;
  insertLineBreak: () => void;
  insertHorizontalRule: () => void;
  insertTable: (rows: number, cols: number) => void;
  insertMermaidBlock: (code: string) => void;
  insertLink: (label: string, href: string, isPreEncodedUrl?: boolean) => void;
  getSelectedText: () => string;
  insertAtCursor: (text: string) => void;
  wrapSelection: (prefix: string, suffix: string, placeholder: string) => void;
  insertLinePrefix: (prefix: string) => void;
  insertExtendedSyntax: (kind: ExtendedMarkdownInsertKind) => void;
  activateEditMode: () => void;
  getExportablePreviewHtml: () => string;
  getExportablePreviewHtmlAsync: () => Promise<string>;
  preparePreviewForPrint: () => Promise<void>;
  releaseExportPreview: () => void;
}

export interface MarkdownEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onEditMermaid: (blockIndex: number, code: string) => void;
  onOpenNewMermaid?: () => void;
  onOpenImageInsert?: () => void;
  onOpenFootnoteInsert?: () => void;
  onOpenMarkdownLink?: (href: string) => void;
  isDocumentLink?: (href: string) => boolean;
  editorMode: 'wysiwyg' | 'split';
  onChangeEditorMode: (nextMode: 'wysiwyg' | 'split') => void;
  tabSize: TabSizeOption;
  activeTabTitle?: string;
  tabCount?: number;
  isDirty?: boolean;
  onOpenTabSwitcher?: () => void;
  outlineOpen?: boolean;
  onCloseOutline?: () => void;
  findReplaceOpen?: boolean;
  replaceExpanded?: boolean;
  findFocusTrigger?: number;
  searchQuery?: string;
  replaceText?: string;
  searchOptions?: SearchOptions;
  onToggleReplaceExpanded?: () => void;
  onChangeSearchQuery?: (next: string) => void;
  onChangeReplaceText?: (next: string) => void;
  onChangeSearchOptions?: (next: SearchOptions) => void;
  onOpenRegexAssistant?: () => void;
  onCloseFindReplace?: () => void;
  onStatusMessage?: (message: string | null) => void;
}

const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(
  function MarkdownEditor(
    {
      value,
      onChange,
      onEditMermaid,
      onOpenNewMermaid,
      onOpenImageInsert,
      onOpenFootnoteInsert,
      onOpenMarkdownLink,
      isDocumentLink,
      editorMode,
      onChangeEditorMode,
      tabSize,
      activeTabTitle,
      tabCount = 1,
      isDirty = false,
      onOpenTabSwitcher,
      outlineOpen = false,
      onCloseOutline,
      findReplaceOpen = false,
      replaceExpanded = false,
      findFocusTrigger = 0,
      searchQuery = '',
      replaceText = '',
      searchOptions = DEFAULT_SEARCH_OPTIONS,
      onToggleReplaceExpanded,
      onChangeSearchQuery,
      onChangeReplaceText,
      onChangeSearchOptions,
      onOpenRegexAssistant,
      onCloseFindReplace,
      onStatusMessage,
    },
    ref
  ) {
    const { t } = useI18n();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const wysiwygRef = useRef<WysiwygEditorHandle>(null);
    const previewBodyRef = useRef<HTMLDivElement>(null);
    const previewScrollRef = useRef<HTMLDivElement>(null);
    const [scrollSyncEnabled, setScrollSyncEnabled] = useState<boolean>(() => {
      try {
        return typeof localStorage !== 'undefined'
          ? localStorage.getItem(SCROLL_SYNC_STORAGE_KEY) !== 'false'
          : true;
      } catch {
        return true;
      }
    });
    const scrollSyncLeaderRef = useRef<{
      side: 'left' | 'right' | null;
      until: number;
    }>({ side: null, until: 0 });
    const lastProgrammaticScrollRef = useRef<{
      left: number | null;
      right: number | null;
    }>({ left: null, right: null });
    const [mobilePane, setMobilePane] = useState<'wysiwyg' | 'edit' | 'preview'>(() =>
      editorMode === 'wysiwyg' ? 'wysiwyg' : 'edit'
    );
    const [forcePreviewForExport, setForcePreviewForExport] = useState(false);
    const [splitActiveIndex, setSplitActiveIndex] = useState(0);
    const [splitTableCtx, setSplitTableCtx] = useState<MarkdownTableContext | null>(null);
    const [wysiwygSearchSummary, setWysiwygSearchSummary] = useState<WysiwygSearchSummary>({
      count: 0,
      activeIndex: -1,
      truncated: false,
    });
    const prevEditorModeRef = useRef(editorMode);
    const pendingMermaidCountRef = useRef(0);
    const pendingWaitersRef = useRef<Array<() => void>>([]);

    const handleMermaidPendingChange = useCallback((delta: 1 | -1): void => {
      pendingMermaidCountRef.current = Math.max(0, pendingMermaidCountRef.current + delta);
      if (pendingMermaidCountRef.current === 0 && pendingWaitersRef.current.length > 0) {
        const waiters = pendingWaitersRef.current.splice(0);
        for (const resolve of waiters) {
          resolve();
        }
      }
    }, []);

    const waitForPendingMermaid = useCallback((timeoutMs = 2000): Promise<void> => {
      if (pendingMermaidCountRef.current === 0) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        let settled = false;
        const finish = (): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, timeoutMs);
        pendingWaitersRef.current.push(finish);
      });
    }, []);

    useEffect(() => {
      if (typeof window === 'undefined') {
        return;
      }
      const handleBeforePrint = (): void => {
        void loadMarkdownPreviewPane();
        flushSync(() => {
          setForcePreviewForExport(true);
        });
      };
      const handleAfterPrint = (): void => {
        setForcePreviewForExport(false);
      };
      window.addEventListener('beforeprint', handleBeforePrint);
      window.addEventListener('afterprint', handleAfterPrint);
      return () => {
        window.removeEventListener('beforeprint', handleBeforePrint);
        window.removeEventListener('afterprint', handleAfterPrint);
      };
    }, []);

    useEffect(() => {
      if (prevEditorModeRef.current === editorMode) {
        return;
      }
      prevEditorModeRef.current = editorMode;
      if (editorMode === 'wysiwyg') {
        setMobilePane('wysiwyg');
      } else {
        setMobilePane((prev) => (prev === 'wysiwyg' ? 'edit' : prev));
      }
    }, [editorMode]);

    const mermaidBlocks = useMemo(() => extractMermaidBlocks(value), [value]);
    const mermaidBlocksRef = useRef(mermaidBlocks);
    mermaidBlocksRef.current = mermaidBlocks;

    const deferredPreviewValue = useDeferredValue(value);
    const shouldMountTextarea = editorMode === 'split' || mobilePane === 'edit';
    const shouldMountPreview =
      editorMode === 'split' || mobilePane === 'preview' || forcePreviewForExport;
    const previewMarkdownValue = forcePreviewForExport ? value : deferredPreviewValue;

    const ensurePreviewMountedAndRendered = useCallback(async (): Promise<boolean> => {
      await loadMarkdownPreviewPane();
      const needsTemporaryMount =
        !shouldMountPreview || deferredPreviewValue !== value || !previewBodyRef.current;
      if (needsTemporaryMount) {
        flushSync(() => {
          setForcePreviewForExport(true);
        });
      }
      const deadline = Date.now() + 500;
      while (!previewBodyRef.current && Date.now() < deadline) {
        await waitForRenderFlush();
      }
      await waitForRenderFlush();
      await waitForPendingMermaid(2000);
      await waitForRenderFlush();
      return needsTemporaryMount;
    }, [
      shouldMountPreview,
      deferredPreviewValue,
      value,
      waitForPendingMermaid,
    ]);

    const isWysiwygActive = (): boolean => {
      if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 768px)')?.matches) {
        return mobilePane === 'wysiwyg';
      }
      return editorMode === 'wysiwyg';
    };

    const wysiwygActive = isWysiwygActive();

    const splitSearchResult = useMemo(() => {
      if (!findReplaceOpen || wysiwygActive) {
        return { valid: true, matches: [], truncated: false, flags: '' };
      }
      return findTextMatches(value, searchQuery, searchOptions);
    }, [findReplaceOpen, wysiwygActive, value, searchQuery, searchOptions]);

    const normalizedSplitActiveIndex = useMemo(() => {
      if (splitSearchResult.matches.length === 0) {
        return -1;
      }
      return Math.min(Math.max(0, splitActiveIndex), splitSearchResult.matches.length - 1);
    }, [splitSearchResult.matches.length, splitActiveIndex]);

    useEffect(() => {
      if (!wysiwygActive) {
        return;
      }
      if (!findReplaceOpen) {
        wysiwygRef.current?.syncSearch('', searchOptions);
        setWysiwygSearchSummary({ count: 0, activeIndex: -1, truncated: false });
        return;
      }
      const summary = wysiwygRef.current?.syncSearch(searchQuery, searchOptions);
      if (summary) {
        setWysiwygSearchSummary(summary);
      }
    }, [findReplaceOpen, wysiwygActive, searchQuery, searchOptions]);

    const jumpToSplitMatch = useCallback(
      (index: number, matches = splitSearchResult.matches): void => {
        if (matches.length === 0) {
          return;
        }
        const wrapped = ((index % matches.length) + matches.length) % matches.length;
        setSplitActiveIndex(wrapped);
        const match = matches[wrapped];
        const textarea = textareaRef.current;
        if (!textarea || !match) {
          return;
        }
        textarea.setSelectionRange(match.start, match.end);
        const beforeMatch = value.slice(0, match.start);
        const lineNumber = beforeMatch.split('\n').length - 1;
        const computedLineHeight =
          typeof window !== 'undefined'
            ? Number.parseFloat(window.getComputedStyle(textarea).lineHeight || '23')
            : 23;
        const lineHeight = Number.isFinite(computedLineHeight) ? computedLineHeight : 23;
        const targetScrollTop = Math.max(
          0,
          lineNumber * lineHeight - textarea.clientHeight / 2
        );
        textarea.scrollTop = targetScrollTop;
      },
      [splitSearchResult.matches, value]
    );

    const handleSearchPrev = useCallback((): void => {
      if (wysiwygActive) {
        const total = wysiwygSearchSummary.count;
        if (total <= 0) return;
        const nextIdx =
          (((wysiwygSearchSummary.activeIndex < 0 ? 0 : wysiwygSearchSummary.activeIndex - 1) %
            total) +
            total) %
          total;
        const summary = wysiwygRef.current?.jumpToSearchMatch(nextIdx);
        if (summary) setWysiwygSearchSummary(summary);
        return;
      }
      jumpToSplitMatch(normalizedSplitActiveIndex - 1);
    }, [
      wysiwygActive,
      wysiwygSearchSummary.count,
      wysiwygSearchSummary.activeIndex,
      jumpToSplitMatch,
      normalizedSplitActiveIndex,
    ]);

    const handleSearchNext = useCallback((): void => {
      if (wysiwygActive) {
        const total = wysiwygSearchSummary.count;
        if (total <= 0) return;
        const nextIdx = (wysiwygSearchSummary.activeIndex + 1) % total;
        const summary = wysiwygRef.current?.jumpToSearchMatch(nextIdx);
        if (summary) setWysiwygSearchSummary(summary);
        return;
      }
      jumpToSplitMatch(normalizedSplitActiveIndex + 1);
    }, [
      wysiwygActive,
      wysiwygSearchSummary.count,
      wysiwygSearchSummary.activeIndex,
      jumpToSplitMatch,
      normalizedSplitActiveIndex,
    ]);

    const handleReplaceCurrent = useCallback((): void => {
      if (wysiwygActive) {
        const replaced = wysiwygRef.current?.replaceSearchMatch(replaceText);
        if (replaced) {
          onStatusMessage?.(t.findReplace.replaceDoneStatus(1));
        }
        return;
      }
      const matches = splitSearchResult.matches;
      if (matches.length === 0 || normalizedSplitActiveIndex < 0) {
        return;
      }
      const targetMatch = matches[normalizedSplitActiveIndex];
      const { nextText, insertedStart, insertedEnd } = replaceSingleMatch(
        value,
        targetMatch,
        replaceText,
        searchOptions.useRegex
      );
      onChange(nextText);
      onStatusMessage?.(t.findReplace.replaceDoneStatus(1));
      requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (textarea) {
          textarea.setSelectionRange(insertedStart, insertedEnd);
        }
      });
    }, [
      wysiwygActive,
      replaceText,
      splitSearchResult.matches,
      normalizedSplitActiveIndex,
      value,
      searchOptions.useRegex,
      onChange,
      onStatusMessage,
      t.findReplace,
    ]);

    const handleReplaceAll = useCallback((): void => {
      if (wysiwygActive) {
        const count = wysiwygRef.current?.replaceAllSearchMatches(replaceText) ?? 0;
        if (count > 0) {
          onStatusMessage?.(t.findReplace.replaceDoneStatus(count));
        }
        return;
      }
      const res = replaceAllMatches(value, searchQuery, replaceText, searchOptions);
      if (res.count > 0) {
        onChange(res.nextText);
        setSplitActiveIndex(0);
        setSplitTableCtx(detectMarkdownTableAtCursor(res.nextText, 0));
        onStatusMessage?.(t.findReplace.replaceDoneStatus(res.count));
      }
    }, [
      wysiwygActive,
      replaceText,
      value,
      searchQuery,
      searchOptions,
      onChange,
      onStatusMessage,
      t.findReplace,
    ]);

    const handleCloseFindBar = useCallback((): void => {
      onCloseFindReplace?.();
      requestAnimationFrame(() => {
        if (wysiwygActive) {
          wysiwygRef.current?.focus();
        } else {
          textareaRef.current?.focus();
        }
      });
    }, [onCloseFindReplace, wysiwygActive]);

    const syncSplitTableContext = useCallback(
      (nextText = value, nextPos?: number): void => {
        const textarea = textareaRef.current;
        if (!textarea || isWysiwygActive()) {
          setSplitTableCtx(null);
          return;
        }
        const pos = typeof nextPos === 'number' ? nextPos : textarea.selectionStart;
        setSplitTableCtx(detectMarkdownTableAtCursor(nextText, pos));
      },
      [value]
    );

    const applyEdit = (nextValue: string, selectionStart: number, selectionEnd: number): void => {
      onChange(nextValue);
      setSplitTableCtx(detectMarkdownTableAtCursor(nextValue, selectionStart));
      requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.focus();
        textarea.setSelectionRange(selectionStart, selectionEnd);
      });
    };

    const insertAtTextareaCursor = (text: string): void => {
      const textarea = textareaRef.current;
      if (!textarea) {
        onChange(value + text);
        return;
      }
      const { selectionStart: start, selectionEnd: end } = textarea;
      const nextCursor = start + text.length;
      applyEdit(value.slice(0, start) + text + value.slice(end), nextCursor, nextCursor);
    };

    const wrapTextareaSelection = (prefix: string, suffix: string, placeholder: string): void => {
      const textarea = textareaRef.current;
      if (!textarea) {
        onChange(`${value}${prefix}${placeholder}${suffix}`);
        return;
      }
      const { selectionStart: start, selectionEnd: end } = textarea;
      const selected = value.slice(start, end);
      if (
        start >= prefix.length &&
        value.slice(start - prefix.length, start) === prefix &&
        value.slice(end, end + suffix.length) === suffix
      ) {
        const unwrapped =
          value.slice(0, start - prefix.length) +
          selected +
          value.slice(end + suffix.length);
        const nextStart = start - prefix.length;
        applyEdit(unwrapped, nextStart, nextStart + selected.length);
        return;
      }
      if (
        selected.length >= prefix.length + suffix.length &&
        selected.startsWith(prefix) &&
        selected.endsWith(suffix)
      ) {
        const innerSelected = selected.slice(prefix.length, selected.length - suffix.length);
        const unwrapped = value.slice(0, start) + innerSelected + value.slice(end);
        applyEdit(unwrapped, start, start + innerSelected.length);
        return;
      }
      const inner = selected || placeholder;
      const innerStart = start + prefix.length;
      applyEdit(
        value.slice(0, start) + `${prefix}${inner}${suffix}` + value.slice(end),
        innerStart,
        innerStart + inner.length
      );
    };

    const applyTextareaLink = (): void => {
      const textarea = textareaRef.current;
      if (!textarea) {
        wrapTextareaSelection('[', '](https://example.com)', t.toolbar.linkPlaceholder);
        return;
      }
      const { selectionStart: start, selectionEnd: end } = textarea;
      const selected = value.slice(start, end).trim();
      if (/^https?:\/\//i.test(selected)) {
        const label = t.toolbar.linkPlaceholder;
        const snippet = `[${label}](${selected})`;
        applyEdit(
          value.slice(0, start) + snippet + value.slice(end),
          start + 1,
          start + 1 + label.length
        );
        return;
      }
      wrapTextareaSelection('[', '](https://example.com)', t.toolbar.linkPlaceholder);
    };

    const insertTextareaLinePrefix = (prefix: string): void => {
      const textarea = textareaRef.current;
      if (!textarea) {
        onChange(`${value}\n${prefix}`);
        return;
      }
      const start = textarea.selectionStart;
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const nextCursor = start + prefix.length;
      applyEdit(value.slice(0, lineStart) + prefix + value.slice(lineStart), nextCursor, nextCursor);
    };

    const toggleTextareaBlockPrefix = (prefix: string): void => {
      const textarea = textareaRef.current;
      if (!textarea) {
        onChange(`${value}\n${prefix}`);
        return;
      }
      const result = computeBlockPrefixToggleEdit(
        value,
        textarea.selectionStart,
        textarea.selectionEnd,
        prefix
      );
      applyEdit(result.nextValue, result.nextStart, result.nextEnd);
    };

    const clearTextareaFormatting = (): void => {
      const textarea = textareaRef.current;
      if (!textarea) {
        const result = computeClearFormattingEdit(value, 0, value.length);
        onChange(result.nextValue);
        return;
      }
      const result = computeClearFormattingEdit(
        value,
        textarea.selectionStart,
        textarea.selectionEnd
      );
      applyEdit(result.nextValue, result.nextStart, result.nextEnd);
    };

    const insertTextareaLineBreak = (): void => {
      const textarea = textareaRef.current;
      const cursorPos = textarea ? textarea.selectionStart : value.length;
      const inTable = Boolean(detectMarkdownTableAtCursor(value, cursorPos));
      insertAtTextareaCursor(inTable ? '<br>' : '<br>\n');
    };

    const insertTextareaBlockSnippet = (blockContent: string): void => {
      const textarea = textareaRef.current;
      const start = textarea ? textarea.selectionStart : value.length;
      const end = textarea ? textarea.selectionEnd : value.length;
      const before = value.slice(0, start);
      const after = value.slice(end);
      const prefix =
        before.length === 0 || before.endsWith('\n\n')
          ? ''
          : before.endsWith('\n')
            ? '\n'
            : '\n\n';
      const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
      const inserted = `${prefix}${blockContent}${suffix}`;
      if (!textarea) {
        onChange(before + inserted + after);
        return;
      }
      const nextCursor = start + inserted.length;
      applyEdit(before + inserted + after, nextCursor, nextCursor);
    };

    const insertTextareaHorizontalRule = (): void => {
      insertTextareaBlockSnippet('---');
    };

    const insertExtendedSyntaxImpl = (kind: ExtendedMarkdownInsertKind): void => {
      const inlineSpecs: Partial<
        Record<ExtendedMarkdownInsertKind, [string, string, string]>
      > = {
        inlineMath: ['$', '$', 'E = mc^2'],
        highlight: ['==', '==', t.toolbar.extHighlightPlaceholder],
        superscript: ['^', '^', '2'],
        subscript: ['~', '~', '2'],
      };
      const inlineSpec = inlineSpecs[kind];
      if (inlineSpec) {
        const [prefix, suffix, placeholder] = inlineSpec;
        if (isWysiwygActive()) {
          const selected = wysiwygRef.current?.getSelectedText() || placeholder;
          wysiwygRef.current?.insertText(`${prefix}${selected}${suffix}`);
          return;
        }
        wrapTextareaSelection(prefix, suffix, placeholder);
        return;
      }

      const alertMap: Partial<Record<ExtendedMarkdownInsertKind, string>> = {
        alertNote: 'NOTE',
        alertTip: 'TIP',
        alertImportant: 'IMPORTANT',
        alertWarning: 'WARNING',
        alertCaution: 'CAUTION',
      };
      const alertType = alertMap[kind];
      let blockSnippet = '';
      if (alertType) {
        blockSnippet = `> [!${alertType}]\n> ${t.toolbar.extAlertPlaceholder}`;
      } else if (kind === 'blockMath') {
        blockSnippet = '$$\nE = mc^2\n$$';
      } else if (kind === 'details') {
        blockSnippet = `<details>\n<summary>${t.toolbar.extDetailsSummary}</summary>\n\n${t.toolbar.extDetailsBody}\n\n</details>`;
      } else if (kind === 'toc') {
        blockSnippet = '[TOC]';
      }

      if (!blockSnippet) {
        return;
      }
      if (isWysiwygActive()) {
        wysiwygRef.current?.insertExtendedBlock(
          kind,
          t.toolbar.extAlertPlaceholder,
          t.toolbar.extDetailsSummary,
          t.toolbar.extDetailsBody
        );
        return;
      }
      insertTextareaBlockSnippet(blockSnippet);
    };

    const runModeAction = (
      wysiwygFn: (handle: WysiwygEditorHandle | null) => void,
      textareaFn: () => void
    ): void => {
      if (isWysiwygActive()) {
        wysiwygFn(wysiwygRef.current);
        return;
      }
      textareaFn();
    };

    useImperativeHandle(
      ref,
      () => ({
        applyHeading: (level) =>
          runModeAction(
            (w) => w?.applyHeading(level),
            () => toggleTextareaBlockPrefix(`${'#'.repeat(level)} `)
          ),
        applyBold: () =>
          runModeAction(
            (w) => w?.applyBold(),
            () => wrapTextareaSelection('**', '**', t.toolbar.boldPlaceholder)
          ),
        applyItalic: () =>
          runModeAction(
            (w) => w?.applyItalic(),
            () => wrapTextareaSelection('*', '*', t.toolbar.italicPlaceholder)
          ),
        applyStrike: () =>
          runModeAction(
            (w) => w?.applyStrike(),
            () => wrapTextareaSelection('~~', '~~', t.toolbar.strikePlaceholder)
          ),
        applyInlineCode: () =>
          runModeAction(
            (w) => w?.applyInlineCode(),
            () => wrapTextareaSelection('`', '`', t.toolbar.inlineCodePlaceholder)
          ),
        clearFormatting: () =>
          runModeAction(
            (w) => w?.clearFormatting(),
            () => clearTextareaFormatting()
          ),
        applyLink: () =>
          runModeAction(
            (w) => w?.applyLink(t.toolbar.linkPlaceholder),
            () => applyTextareaLink()
          ),
        insertImage: (src, alt) =>
          runModeAction(
            (w) => w?.insertImage(src, alt),
            () => insertAtTextareaCursor(buildMarkdownImage(src, alt))
          ),
        applyBulletList: () =>
          runModeAction(
            (w) => w?.applyBulletList(),
            () => toggleTextareaBlockPrefix('- ')
          ),
        applyOrderedList: () =>
          runModeAction(
            (w) => w?.applyOrderedList(),
            () => toggleTextareaBlockPrefix('1. ')
          ),
        applyTaskList: () =>
          runModeAction(
            (w) => w?.applyTaskList(),
            () => toggleTextareaBlockPrefix('- [ ] ')
          ),
        applyQuote: () =>
          runModeAction(
            (w) => w?.applyQuote(),
            () => insertTextareaLinePrefix('> ')
          ),
        applyCodeBlock: (language) =>
          runModeAction(
            (w) => w?.applyCodeBlock(language),
            () => {
              const lang = normalizeCodeLanguage(language ?? '');
              if (!lang) {
                insertAtTextareaCursor(t.toolbar.codeBlockSnippet);
                return;
              }
              const body = t.toolbar.codeBlockSnippet.replace(/^\n```\n|\n```\n$/g, '');
              insertAtTextareaCursor(`\n\`\`\`${lang}\n${body}\n\`\`\`\n`);
            }
          ),
        insertFootnote: (label, noteText) =>
          runModeAction(
            (w) => w?.insertFootnote(label, noteText),
            () => {
              const textarea = textareaRef.current;
              const start = textarea ? textarea.selectionStart : value.length;
              const end = textarea ? textarea.selectionEnd : value.length;
              const res = insertFootnoteInMarkdown(
                value,
                start,
                end,
                label,
                noteText || t.toolbar.footnoteDefaultText
              );
              if (!textarea) {
                onChange(res.nextValue);
                return;
              }
              applyEdit(res.nextValue, res.nextCursor, res.nextCursor);
            }
          ),
        insertLineBreak: () =>
          runModeAction(
            (w) => w?.insertLineBreak(),
            () => insertTextareaLineBreak()
          ),
        insertHorizontalRule: () =>
          runModeAction(
            (w) => w?.insertHorizontalRule(),
            () => insertTextareaHorizontalRule()
          ),
        insertTable: (rows, cols) =>
          runModeAction(
            (w) => w?.insertTable(rows, cols),
            () =>
              insertAtTextareaCursor(
                buildMarkdownTable(rows, cols, t.toolbar.tableColHeader, t.toolbar.tableBodyCell)
              )
          ),
        insertMermaidBlock: (code) =>
          runModeAction(
            (w) => w?.insertMermaidBlock(code),
            () => insertAtTextareaCursor(`\n\`\`\`mermaid\n${code}\n\`\`\`\n`)
          ),
        insertLink: (label, href, isPreEncodedUrl) =>
          runModeAction(
            (w) => w?.insertLink(label, formatMarkdownLinkDestination(href, isPreEncodedUrl)),
            () => insertAtTextareaCursor(buildMarkdownLink(label, href, isPreEncodedUrl))
          ),
        getSelectedText() {
          if (isWysiwygActive()) {
            return wysiwygRef.current?.getSelectedText() ?? '';
          }
          const textarea = textareaRef.current;
          if (!textarea || textarea.selectionStart === textarea.selectionEnd) {
            return '';
          }
          return value.slice(textarea.selectionStart, textarea.selectionEnd).trim();
        },
        insertAtCursor: (text) =>
          runModeAction(
            (w) => w?.insertText(text),
            () => insertAtTextareaCursor(text)
          ),
        wrapSelection: wrapTextareaSelection,
        insertLinePrefix: insertTextareaLinePrefix,
        insertExtendedSyntax: insertExtendedSyntaxImpl,
        activateEditMode() {
          const isWysiwyg = editorMode === 'wysiwyg';
          setMobilePane(isWysiwyg ? 'wysiwyg' : 'edit');
          requestAnimationFrame(() => {
            if (isWysiwyg) {
              wysiwygRef.current?.focus();
            } else {
              textareaRef.current?.focus();
            }
          });
        },
        getExportablePreviewHtml: () => extractCleanPreviewHtml(previewBodyRef.current),
        async getExportablePreviewHtmlAsync() {
          const mountedTemporarily = await ensurePreviewMountedAndRendered();
          const html = extractCleanPreviewHtml(previewBodyRef.current);
          if (mountedTemporarily) {
            flushSync(() => {
              setForcePreviewForExport(false);
            });
          }
          return html;
        },
        async preparePreviewForPrint() {
          await ensurePreviewMountedAndRendered();
        },
        releaseExportPreview() {
          setForcePreviewForExport(false);
        },
      }),
      [value, onChange, editorMode, mobilePane, ensurePreviewMountedAndRendered, t]
    );

    const resolveBlockIndex = useCallback(
      (startLine: number | undefined, codeText: string): number => {
        const blocks = mermaidBlocksRef.current;
        if (typeof startLine === 'number') {
          const byLine = blocks.find(
            (block) => startLine >= block.startLine && startLine <= block.endLine
          );
          if (byLine) {
            return byLine.index;
          }
        }
        const normalized = codeText.replace(/\r\n/g, '\n').trimEnd();
        const byCode = blocks.find(
          (block) => block.code.replace(/\r\n/g, '\n').trimEnd() === normalized
        );
        return byCode ? byCode.index : 0;
      },
      []
    );

    const runSplitTableAction = (
      action: (text: string, ctx: MarkdownTableContext) => MarkdownTableEditResult
    ): void => {
      const textarea = textareaRef.current;
      const cursorPos = textarea ? textarea.selectionStart : 0;
      const currentCtx = detectMarkdownTableAtCursor(value, cursorPos);
      if (!currentCtx) {
        return;
      }
      const result = action(value, currentCtx);
      applyEdit(result.nextValue, result.nextStart, result.nextEnd);
    };

    const handleTextareaKeyDown = (
      event: KeyboardEvent<HTMLTextAreaElement>
    ): void => {
      if (event.nativeEvent.isComposing) {
        return;
      }

      const target = event.currentTarget;
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'b' && !event.shiftKey) {
          event.preventDefault();
          wrapTextareaSelection('**', '**', t.toolbar.boldPlaceholder);
          return;
        }
        if (key === 'i' && !event.shiftKey) {
          event.preventDefault();
          wrapTextareaSelection('*', '*', t.toolbar.italicPlaceholder);
          return;
        }
        if (key === 'e' && !event.shiftKey) {
          event.preventDefault();
          wrapTextareaSelection('`', '`', t.toolbar.inlineCodePlaceholder);
          return;
        }
        if (key === 'k' && !event.shiftKey) {
          event.preventDefault();
          applyTextareaLink();
          return;
        }
        if (key === 'x' && event.shiftKey) {
          event.preventDefault();
          wrapTextareaSelection('~~', '~~', t.toolbar.strikePlaceholder);
          return;
        }
        if (
          !event.shiftKey &&
          (event.key === '\\' || event.code === 'Backslash')
        ) {
          event.preventDefault();
          clearTextareaFormatting();
          return;
        }
        return;
      }

      if (event.altKey) {
        return;
      }

      if (event.key === 'Tab') {
        event.preventDefault();
        if (target.selectionStart === target.selectionEnd) {
          const tableCtx = detectMarkdownTableAtCursor(value, target.selectionStart);
          if (tableCtx) {
            const moved = moveMarkdownTableCell(value, tableCtx, event.shiftKey ? -1 : 1);
            if (moved) {
              if (moved.nextValue !== value) {
                applyEdit(moved.nextValue, moved.nextStart, moved.nextEnd);
              } else {
                target.setSelectionRange(moved.nextStart, moved.nextEnd);
                setSplitTableCtx(detectMarkdownTableAtCursor(value, moved.nextStart));
              }
              return;
            }
          }
        }
        const result = computeTabIndentEdit(
          value,
          target.selectionStart,
          target.selectionEnd,
          tabSize,
          event.shiftKey
        );
        applyEdit(result.nextValue, result.nextStart, result.nextEnd);
        return;
      }

      if (
        event.key === 'Enter' &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        event.preventDefault();
        insertTextareaLineBreak();
        return;
      }

      if (event.key === 'Enter' && !event.shiftKey) {
        const result = computeListContinueEdit(
          value,
          target.selectionStart,
          target.selectionEnd
        );
        if (result) {
          event.preventDefault();
          applyEdit(result.nextValue, result.nextStart, result.nextEnd);
        }
      }
    };

    const outlineHeadings = useMemo(
      () => (outlineOpen ? extractMarkdownHeadings(value) : []),
      [outlineOpen, value]
    );

    const handleToggleScrollSync = useCallback((): void => {
      setScrollSyncEnabled((prev) => {
        const next = !prev;
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(SCROLL_SYNC_STORAGE_KEY, next ? 'true' : 'false');
          }
        } catch {
          // ストレージ書き込み不可時は状態のみ切り替える
        }
        return next;
      });
    }, []);

    const handlePaneUserInteract = useCallback((side: 'left' | 'right'): void => {
      scrollSyncLeaderRef.current = { side, until: Date.now() + 180 };
      lastProgrammaticScrollRef.current[side] = null;
    }, []);

    const syncSplitScroll = useCallback(
      (source: 'left' | 'right'): void => {
        if (!scrollSyncEnabled || editorMode !== 'split') {
          return;
        }
        const textarea = textareaRef.current;
        const previewScroll = previewScrollRef.current;
        if (!textarea || !previewScroll) {
          return;
        }

        const currentScrollTop =
          source === 'left' ? textarea.scrollTop : previewScroll.scrollTop;
        const recordedProgrammatic = lastProgrammaticScrollRef.current[source];
        if (
          recordedProgrammatic !== null &&
          Math.abs(currentScrollTop - recordedProgrammatic) <= 2
        ) {
          lastProgrammaticScrollRef.current[source] = null;
          return;
        }

        const now = Date.now();
        const other: 'left' | 'right' = source === 'left' ? 'right' : 'left';
        if (
          scrollSyncLeaderRef.current.side === other &&
          now < scrollSyncLeaderRef.current.until
        ) {
          return;
        }

        scrollSyncLeaderRef.current = { side: source, until: now + 180 };
        const anchors = collectPreviewSourceAnchors(
          textarea,
          previewScroll,
          previewMarkdownValue,
          tabSize
        );
        if (anchors.length <= 1) {
          return;
        }

        const nextScrollTop = interpolateScrollPosition(
          currentScrollTop,
          anchors,
          source === 'left' ? 'leftToRight' : 'rightToLeft'
        );
        const targetEl = source === 'left' ? previewScroll : textarea;
        if (Math.abs(targetEl.scrollTop - nextScrollTop) > 0.5) {
          lastProgrammaticScrollRef.current[other] = nextScrollTop;
          targetEl.scrollTop = nextScrollTop;
        }
      },
      [editorMode, previewMarkdownValue, scrollSyncEnabled, tabSize]
    );

    const handleJumpToHeading = useCallback(
      (item: MarkdownHeadingItem, index: number): void => {
        if (isWysiwygActive()) {
          wysiwygRef.current?.scrollToHeading(index);
          return;
        }
        scrollSyncLeaderRef.current = { side: 'left', until: Date.now() + 200 };
        lastProgrammaticScrollRef.current = { left: null, right: null };
        const textarea = textareaRef.current;
        if (textarea) {
          const lineEndOffset = value.indexOf('\n', item.charOffset);
          const endPos = lineEndOffset === -1 ? value.length : lineEndOffset;
          textarea.focus();
          textarea.setSelectionRange(item.charOffset, endPos);
          const computedLineHeight =
            typeof window !== 'undefined'
              ? Number.parseFloat(window.getComputedStyle(textarea).lineHeight || '23')
              : 23;
          const lineHeight = Number.isFinite(computedLineHeight) ? computedLineHeight : 23;
          textarea.scrollTop = Math.max(0, item.lineIndex * lineHeight - 24);
        }
        if (previewBodyRef.current) {
          const headingEls = Array.from(
            previewBodyRef.current.querySelectorAll('h1, h2, h3, h4, h5, h6')
          );
          const targetEl =
            headingEls.find((el) => el.id === item.id) ?? headingEls[index];
          targetEl?.scrollIntoView?.({ block: 'start' });
        }
      },
      [editorMode, mobilePane, value]
    );

    const mobilePaneButtons: Array<{
      id: 'wysiwyg' | 'edit' | 'preview';
      label: string;
      mode?: 'wysiwyg' | 'split';
    }> = [
      { id: 'wysiwyg', label: t.editor.mobileWysiwygLabel, mode: 'wysiwyg' },
      { id: 'edit', label: t.editor.mobileEditLabel, mode: 'split' },
      { id: 'preview', label: t.editor.mobilePreviewLabel },
    ];

    return (
      <div className="editor-workspace-root">
        <div className="mobile-editor-tabs" role="tablist">
          {onOpenTabSwitcher && (
            <button
              type="button"
              className="mobile-tab-switcher-btn"
              onClick={onOpenTabSwitcher}
              title={activeTabTitle ?? t.tabs.switcherAria}
              aria-label={t.tabs.switcherAria}
            >
              <FileText size={14} className="mobile-tab-switcher-icon" />
              <span className="mobile-tab-switcher-title">
                {activeTabTitle ?? t.app.untitledFileName}
              </span>
              {isDirty && <span className="doc-tab-dirty-dot" aria-hidden="true" />}
              {tabCount > 1 && <span className="tab-count-badge">{tabCount}</span>}
              <ChevronDown size={13} className="mobile-tab-switcher-chevron" />
            </button>
          )}
          <div className="mobile-pane-switch-group">
            {mobilePaneButtons.map((pane) => (
              <button
                key={pane.id}
                type="button"
                role="tab"
                aria-selected={mobilePane === pane.id}
                className={`mobile-editor-tab-btn ${mobilePane === pane.id ? 'is-active' : ''}`}
                onClick={() => {
                  setMobilePane(pane.id);
                  if (pane.mode) {
                    onChangeEditorMode(pane.mode);
                  }
                }}
              >
                {pane.label}
              </button>
            ))}
          </div>
        </div>
        <FindReplaceBar
          isOpen={findReplaceOpen}
          replaceExpanded={replaceExpanded}
          focusTrigger={findFocusTrigger}
          query={searchQuery}
          replacement={replaceText}
          options={searchOptions}
          matchCount={
            wysiwygActive ? wysiwygSearchSummary.count : splitSearchResult.matches.length
          }
          activeIndex={
            wysiwygActive ? wysiwygSearchSummary.activeIndex : normalizedSplitActiveIndex
          }
          truncated={
            wysiwygActive ? wysiwygSearchSummary.truncated : splitSearchResult.truncated
          }
          error={wysiwygActive ? wysiwygSearchSummary.error : splitSearchResult.error}
          editorMode={wysiwygActive ? 'wysiwyg' : 'split'}
          onToggleReplaceExpanded={() => onToggleReplaceExpanded?.()}
          onChangeQuery={(next) => {
            setSplitActiveIndex(0);
            onChangeSearchQuery?.(next);
          }}
          onChangeReplacement={(next) => onChangeReplaceText?.(next)}
          onChangeOptions={(next) => {
            setSplitActiveIndex(0);
            onChangeSearchOptions?.(next);
          }}
          onPrev={handleSearchPrev}
          onNext={handleSearchNext}
          onReplace={handleReplaceCurrent}
          onReplaceAll={handleReplaceAll}
          onOpenRegexAssistant={() => onOpenRegexAssistant?.()}
          onClose={handleCloseFindBar}
        />
        <div className="editor-workspace-body">
          {outlineOpen && (
            <OutlinePanel
              headings={outlineHeadings}
              onSelectHeading={handleJumpToHeading}
              onInsertToc={() => insertExtendedSyntaxImpl('toc')}
              onClose={() => onCloseOutline?.()}
            />
          )}
          <div
            className="editor-split-pane"
            data-editor-mode={editorMode}
            data-mobile-active={mobilePane}
          >
          {(editorMode === 'wysiwyg' || mobilePane === 'wysiwyg') && (
            <Suspense
              fallback={
                <section className="editor-pane-wysiwyg">
                  <div className="pane-header">
                    <span>{t.editor.wysiwygPaneHeader}</span>
                  </div>
                  <div className="wysiwyg-editor-scroll" />
                </section>
              }
            >
              <WysiwygEditor
                ref={wysiwygRef}
                value={value}
                onChange={onChange}
                onEditMermaid={onEditMermaid}
                onOpenNewMermaid={onOpenNewMermaid}
                onOpenImageInsert={onOpenImageInsert}
                onOpenFootnoteInsert={onOpenFootnoteInsert}
                onOpenMarkdownLink={onOpenMarkdownLink}
                onSearchSummaryChange={setWysiwygSearchSummary}
                tabSize={tabSize}
              />
            </Suspense>
          )}
          {shouldMountTextarea && (
            <section className="editor-pane-left">
              <div className="pane-header">
                <span>{t.editor.editorPaneHeader}</span>
                {splitTableCtx ? (
                  <div className="split-table-actions">
                    <button
                      type="button"
                      className={`wysiwyg-table-btn ${
                        splitTableCtx.alignments[splitTableCtx.colIndex] === 'left'
                          ? 'is-active'
                          : ''
                      }`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() =>
                        runSplitTableAction((text, ctx) =>
                          setMarkdownTableColumnAlignment(text, ctx, 'left')
                        )
                      }
                      title={t.editor.splitTableAlignLeftTitle}
                      aria-label={t.editor.splitTableAlignLeftTitle}
                    >
                      <AlignLeft size={13} />
                    </button>
                    <button
                      type="button"
                      className={`wysiwyg-table-btn ${
                        splitTableCtx.alignments[splitTableCtx.colIndex] === 'center'
                          ? 'is-active'
                          : ''
                      }`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() =>
                        runSplitTableAction((text, ctx) =>
                          setMarkdownTableColumnAlignment(text, ctx, 'center')
                        )
                      }
                      title={t.editor.splitTableAlignCenterTitle}
                      aria-label={t.editor.splitTableAlignCenterTitle}
                    >
                      <AlignCenter size={13} />
                    </button>
                    <button
                      type="button"
                      className={`wysiwyg-table-btn ${
                        splitTableCtx.alignments[splitTableCtx.colIndex] === 'right'
                          ? 'is-active'
                          : ''
                      }`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() =>
                        runSplitTableAction((text, ctx) =>
                          setMarkdownTableColumnAlignment(text, ctx, 'right')
                        )
                      }
                      title={t.editor.splitTableAlignRightTitle}
                      aria-label={t.editor.splitTableAlignRightTitle}
                    >
                      <AlignRight size={13} />
                    </button>
                    <button
                      type="button"
                      className="wysiwyg-table-btn"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() =>
                        runSplitTableAction((text, ctx) =>
                          insertMarkdownTableRowAfter(text, ctx)
                        )
                      }
                    >
                      {t.editor.splitTableAddRowLabel}
                    </button>
                    <button
                      type="button"
                      className="wysiwyg-table-btn"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() =>
                        runSplitTableAction((text, ctx) =>
                          insertMarkdownTableColAfter(text, ctx)
                        )
                      }
                    >
                      {t.editor.splitTableAddColLabel}
                    </button>
                    <button
                      type="button"
                      className="wysiwyg-table-btn"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() =>
                        runSplitTableAction((text, ctx) => formatMarkdownTable(text, ctx))
                      }
                    >
                      {t.editor.splitTableFormatLabel}
                    </button>
                  </div>
                ) : (
                  <span className="split-shortcut-hint">{t.editor.splitShortcutHint}</span>
                )}
              </div>
              <textarea
                ref={textareaRef}
                className="markdown-textarea"
                style={{ tabSize }}
                value={value}
                onChange={(event) => {
                  const next = event.target.value;
                  onChange(next);
                  syncSplitTableContext(next, event.target.selectionStart);
                }}
                onSelect={(event) =>
                  syncSplitTableContext(value, event.currentTarget.selectionStart)
                }
                onClick={(event) =>
                  syncSplitTableContext(value, event.currentTarget.selectionStart)
                }
                onKeyUp={(event) =>
                  syncSplitTableContext(value, event.currentTarget.selectionStart)
                }
                onFocus={(event) =>
                  syncSplitTableContext(value, event.currentTarget.selectionStart)
                }
                onKeyDown={handleTextareaKeyDown}
                onScroll={() => syncSplitScroll('left')}
                onWheel={() => handlePaneUserInteract('left')}
                onPointerDown={() => handlePaneUserInteract('left')}
                onTouchStart={() => handlePaneUserInteract('left')}
                placeholder={t.editor.editorPlaceholder}
                spellCheck={false}
              />
            </section>
          )}

          {shouldMountPreview && (
            <Suspense
              fallback={
                <section className="editor-pane-right">
                  <div className="pane-header">{t.editor.previewPaneHeader}</div>
                  <div className="markdown-preview-scroll" />
                </section>
              }
            >
              <MarkdownPreviewPane
                value={previewMarkdownValue}
                previewBodyRef={previewBodyRef}
                previewScrollRef={previewScrollRef}
                onPreviewScroll={() => syncSplitScroll('right')}
                onPreviewUserInteract={() => handlePaneUserInteract('right')}
                scrollSyncEnabled={scrollSyncEnabled}
                onToggleScrollSync={handleToggleScrollSync}
                resolveBlockIndex={resolveBlockIndex}
                onEditMermaid={onEditMermaid}
                onOpenMarkdownLink={onOpenMarkdownLink}
                isDocumentLink={isDocumentLink}
                onRenderPendingChange={handleMermaidPendingChange}
              />
            </Suspense>
          )}
          </div>
        </div>
      </div>
    );
  }
);

export default MarkdownEditor;
