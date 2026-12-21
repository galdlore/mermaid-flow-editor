import {
  forwardRef, lazy, Suspense, useCallback, useDeferredValue, useEffect,
  useImperativeHandle, useMemo, useRef, useState,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { flushSync } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BoxSelect,
  ChevronDown,
  Copy,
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
import {
  deleteRectangularSelection,
  extractRectangularText,
  getCharDisplayWidth,
  getLineVisualColumn,
  getRectangularSelectionMetrics,
  normalizeRectSelection,
  offsetToRectCell,
  replaceRectangularSelection,
  resolveLineCharSpan,
  type RectCell,
  type RectangularSelection,
} from '../utils/rectangularSelection';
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
  rectSelectionMode?: boolean;
  onChangeRectSelectionMode?: (next: boolean) => void;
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
      rectSelectionMode,
      onChangeRectSelectionMode,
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
    const [internalRectMode, setInternalRectMode] = useState(false);
    const isRectModeControlled = typeof rectSelectionMode === 'boolean';
    const effectiveRectMode = isRectModeControlled
      ? Boolean(rectSelectionMode)
      : internalRectMode;
    const setEffectiveRectMode = useCallback(
      (next: boolean): void => {
        if (!isRectModeControlled) {
          setInternalRectMode(next);
        }
        onChangeRectSelectionMode?.(next);
      },
      [isRectModeControlled, onChangeRectSelectionMode]
    );
    const [rectSelection, setRectSelection] = useState<RectangularSelection | null>(null);
    const rectSelectionRef = useRef<RectangularSelection | null>(null);
    rectSelectionRef.current = rectSelection;
    const [rectScroll, setRectScroll] = useState<{ top: number; left: number }>({
      top: 0,
      left: 0,
    });
    const ownRectMutationRef = useRef(false);
    const measureCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const rectDragCleanupRef = useRef<(() => void) | null>(null);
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
        setRectSelection(null);
      } else {
        setMobilePane((prev) => (prev === 'wysiwyg' ? 'edit' : prev));
      }
    }, [editorMode]);

    useEffect(() => {
      if (ownRectMutationRef.current) {
        ownRectMutationRef.current = false;
        return;
      }
      setRectSelection(null);
    }, [value]);

    useEffect(() => {
      return () => {
        rectDragCleanupRef.current?.();
      };
    }, []);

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
        searchOptions.useRegex,
        Boolean(searchOptions.useEscape)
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
      searchOptions.useEscape,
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
          wysiwygRef.current?.applyExtendedInline(
            kind as 'inlineMath' | 'highlight' | 'superscript' | 'subscript',
            placeholder
          );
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

    const copyTextToClipboard = useCallback((text: string): void => {
      const fallbackCopy = (): void => {
        if (typeof document === 'undefined') {
          return;
        }
        try {
          const prevActive = document.activeElement as HTMLElement | null;
          const helper = document.createElement('textarea');
          helper.value = text;
          helper.setAttribute('readonly', '');
          helper.style.position = 'fixed';
          helper.style.left = '-9999px';
          document.body.appendChild(helper);
          helper.select();
          document.execCommand?.('copy');
          document.body.removeChild(helper);
          prevActive?.focus?.();
        } catch {
          // クリップボード操作不可時は無視する
        }
      };

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.clipboard?.writeText === 'function'
      ) {
        void navigator.clipboard.writeText(text).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
    }, []);

    const applyRectEdit = useCallback(
      (nextValue: string, nextSelection: RectangularSelection): void => {
        ownRectMutationRef.current = true;
        setRectSelection(nextSelection);
        setSplitTableCtx(null);
        onChange(nextValue);
      },
      [onChange]
    );

    const handleCopyRectSelection = useCallback((): void => {
      const activeRect = rectSelectionRef.current;
      if (!activeRect) {
        return;
      }
      const text = extractRectangularText(value, activeRect, tabSize);
      const metrics = getRectangularSelectionMetrics(activeRect);
      copyTextToClipboard(text);
      onStatusMessage?.(t.editor.rectCopiedStatus(metrics.rows));
      textareaRef.current?.focus();
    }, [copyTextToClipboard, onStatusMessage, t.editor, tabSize, value]);

    const hitTestTextareaRectCell = useCallback(
      (textarea: HTMLTextAreaElement, clientX: number, clientY: number): RectCell => {
        const rawLines = value.split('\n');
        const lines = rawLines.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
        const rect = textarea.getBoundingClientRect();
        const style =
          typeof window !== 'undefined' ? window.getComputedStyle(textarea) : null;
        const paddingTop = Number.parseFloat(style?.paddingTop || '16') || 16;
        const paddingLeft = Number.parseFloat(style?.paddingLeft || '16') || 16;
        const fontSize = Number.parseFloat(style?.fontSize || '14') || 14;
        const parsedLineHeight = Number.parseFloat(style?.lineHeight || '');
        const lineHeight =
          Number.isFinite(parsedLineHeight) && parsedLineHeight > 0
            ? parsedLineHeight
            : fontSize * 1.65;

        const relY = clientY - rect.top - paddingTop + textarea.scrollTop;
        const line = Math.max(
          0,
          Math.min(lines.length - 1, Math.floor(relY / lineHeight))
        );
        const relX = Math.max(0, clientX - rect.left - paddingLeft + textarea.scrollLeft);
        const lineText = lines[line] ?? '';

        let ctx: CanvasRenderingContext2D | null = null;
        if (typeof document !== 'undefined') {
          if (!measureCanvasRef.current) {
            measureCanvasRef.current = document.createElement('canvas');
          }
          try {
            ctx = measureCanvasRef.current.getContext('2d');
          } catch {
            ctx = null;
          }
        }
        if (ctx && style) {
          ctx.font =
            style.font || `${fontSize}px ${style.fontFamily || 'monospace'}`;
        }

        const fallbackCharWidth = fontSize * 0.6;
        const spaceWidth = ctx ? Math.max(1, ctx.measureText(' ').width) : fallbackCharWidth;
        const measureExpandedWidth = (expanded: string, colCount: number): number =>
          ctx ? ctx.measureText(expanded).width : colCount * fallbackCharWidth;

        let col = 0;
        let idx = 0;
        let expanded = '';
        let prevWidth = 0;

        while (idx < lineText.length) {
          const cp = lineText.codePointAt(idx);
          if (cp === undefined) {
            break;
          }
          const step = cp > 0xffff ? 2 : 1;
          const w = getCharDisplayWidth(cp, col, tabSize);
          expanded += cp === 9 ? ' '.repeat(w) : lineText.slice(idx, idx + step);
          const nextWidth = measureExpandedWidth(expanded, col + w);
          const midWidth = (prevWidth + nextWidth) / 2;
          if (relX <= midWidth) {
            return { line, col };
          }
          if (relX <= nextWidth) {
            return { line, col: col + w };
          }
          prevWidth = nextWidth;
          col += w;
          idx += step;
        }

        const extraCols = Math.max(0, Math.round((relX - prevWidth) / spaceWidth));
        return { line, col: col + extraCols };
      },
      [tabSize, value]
    );

    const handleTextareaMouseDown = (
      event: ReactMouseEvent<HTMLTextAreaElement>
    ): void => {
      const wantsRect =
        (effectiveRectMode &&
          event.button === 0 &&
          !event.ctrlKey &&
          !event.metaKey) ||
        (event.altKey && event.button === 0);

      if (!wantsRect) {
        if (event.button === 0 && rectSelectionRef.current) {
          setRectSelection(null);
        }
        return;
      }

      event.preventDefault();
      rectDragCleanupRef.current?.();

      const textarea = event.currentTarget;
      textarea.focus();
      const anchor = hitTestTextareaRectCell(textarea, event.clientX, event.clientY);
      setRectScroll({ top: textarea.scrollTop, left: textarea.scrollLeft });
      setRectSelection({ anchor, focus: anchor });

      const handleMouseMove = (moveEvent: MouseEvent): void => {
        const focus = hitTestTextareaRectCell(
          textarea,
          moveEvent.clientX,
          moveEvent.clientY
        );
        setRectScroll({ top: textarea.scrollTop, left: textarea.scrollLeft });
        setRectSelection({ anchor, focus });
      };

      const cleanup = (): void => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', cleanup);
        if (rectDragCleanupRef.current === cleanup) {
          rectDragCleanupRef.current = null;
        }
      };

      rectDragCleanupRef.current = cleanup;
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', cleanup);
    };

    const handleTextareaClipboardCopy = (
      event: ReactClipboardEvent<HTMLTextAreaElement>
    ): void => {
      const activeRect = rectSelectionRef.current;
      if (!activeRect) {
        return;
      }
      event.preventDefault();
      const text = extractRectangularText(value, activeRect, tabSize);
      event.clipboardData?.setData('text/plain', text);
      copyTextToClipboard(text);
      const metrics = getRectangularSelectionMetrics(activeRect);
      onStatusMessage?.(t.editor.rectCopiedStatus(metrics.rows));
    };

    const handleTextareaClipboardCut = (
      event: ReactClipboardEvent<HTMLTextAreaElement>
    ): void => {
      const activeRect = rectSelectionRef.current;
      if (!activeRect) {
        return;
      }
      event.preventDefault();
      const text = extractRectangularText(value, activeRect, tabSize);
      event.clipboardData?.setData('text/plain', text);
      copyTextToClipboard(text);
      const metrics = getRectangularSelectionMetrics(activeRect);
      const result = deleteRectangularSelection(
        value,
        activeRect,
        tabSize,
        'selection'
      );
      applyRectEdit(result.nextValue, result.nextSelection);
      onStatusMessage?.(t.editor.rectCutStatus(metrics.rows));
    };

    const handleTextareaClipboardPaste = (
      event: ReactClipboardEvent<HTMLTextAreaElement>
    ): void => {
      const activeRect = rectSelectionRef.current;
      if (!activeRect) {
        return;
      }
      const pasted = event.clipboardData?.getData('text/plain');
      if (typeof pasted !== 'string') {
        return;
      }
      event.preventDefault();
      const result = replaceRectangularSelection(value, activeRect, pasted, tabSize);
      applyRectEdit(result.nextValue, result.nextSelection);
    };

    const handleTextareaKeyDown = (
      event: KeyboardEvent<HTMLTextAreaElement>
    ): void => {
      if (event.nativeEvent.isComposing) {
        return;
      }

      const target = event.currentTarget;
      const isMod = event.ctrlKey || event.metaKey;

      const isRectArrow =
        (event.key === 'ArrowUp' ||
          event.key === 'ArrowDown' ||
          event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight') &&
        !isMod &&
        ((event.altKey && event.shiftKey) ||
          (effectiveRectMode && event.shiftKey && !event.altKey));

      if (isRectArrow) {
        event.preventDefault();
        const lineCount = value.split('\n').length;
        const base: RectangularSelection = rectSelectionRef.current ?? {
          anchor: offsetToRectCell(value, target.selectionStart, tabSize),
          focus: offsetToRectCell(value, target.selectionStart, tabSize),
        };
        const deltaLine =
          event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
        const deltaCol =
          event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
        const nextFocus: RectCell = {
          line: Math.max(0, Math.min(lineCount - 1, base.focus.line + deltaLine)),
          col: Math.max(0, base.focus.col + deltaCol),
        };
        setRectScroll({ top: target.scrollTop, left: target.scrollLeft });
        setRectSelection({ anchor: base.anchor, focus: nextFocus });
        return;
      }

      const activeRect = rectSelectionRef.current;
      if (activeRect) {
        const lowerKey = event.key.toLowerCase();
        if (isMod && !event.altKey && !event.shiftKey && lowerKey === 'c') {
          event.preventDefault();
          handleCopyRectSelection();
          return;
        }
        if (isMod && !event.altKey && !event.shiftKey && lowerKey === 'x') {
          event.preventDefault();
          const text = extractRectangularText(value, activeRect, tabSize);
          const metrics = getRectangularSelectionMetrics(activeRect);
          copyTextToClipboard(text);
          const result = deleteRectangularSelection(
            value,
            activeRect,
            tabSize,
            'selection'
          );
          applyRectEdit(result.nextValue, result.nextSelection);
          onStatusMessage?.(t.editor.rectCutStatus(metrics.rows));
          return;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          setRectSelection(null);
          return;
        }
        if (!isMod && !event.altKey && event.key === 'Backspace') {
          event.preventDefault();
          const result = deleteRectangularSelection(
            value,
            activeRect,
            tabSize,
            'backward'
          );
          applyRectEdit(result.nextValue, result.nextSelection);
          return;
        }
        if (!isMod && !event.altKey && event.key === 'Delete') {
          event.preventDefault();
          const result = deleteRectangularSelection(
            value,
            activeRect,
            tabSize,
            'forward'
          );
          applyRectEdit(result.nextValue, result.nextSelection);
          return;
        }
        if (!isMod && !event.altKey && event.key.length === 1) {
          event.preventDefault();
          const result = replaceRectangularSelection(
            value,
            activeRect,
            event.key,
            tabSize
          );
          applyRectEdit(result.nextValue, result.nextSelection);
          return;
        }
        if (
          !event.shiftKey &&
          (event.key === 'ArrowUp' ||
            event.key === 'ArrowDown' ||
            event.key === 'ArrowLeft' ||
            event.key === 'ArrowRight')
        ) {
          setRectSelection(null);
        }
      } else if (effectiveRectMode && event.key === 'Escape') {
        event.preventDefault();
        setEffectiveRectMode(false);
        return;
      }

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
        const startTableCtx = detectMarkdownTableAtCursor(value, target.selectionStart);
        const endTableCtx =
          target.selectionStart === target.selectionEnd
            ? startTableCtx
            : detectMarkdownTableAtCursor(value, target.selectionEnd);
        const isSingleCellSelection =
          startTableCtx !== null &&
          endTableCtx !== null &&
          startTableCtx.blockStart === endTableCtx.blockStart &&
          startTableCtx.rowIndex === endTableCtx.rowIndex &&
          startTableCtx.colIndex === endTableCtx.colIndex;
        if (isSingleCellSelection) {
          const moved = moveMarkdownTableCell(value, startTableCtx, event.shiftKey ? -1 : 1);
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

    const rectMetrics = useMemo(
      () => getRectangularSelectionMetrics(rectSelection),
      [rectSelection]
    );

    const rectBackdropData = useMemo(() => {
      if (!rectSelection) {
        return null;
      }
      const norm = normalizeRectSelection(rectSelection);
      const rawLines = value.split('\n');
      const maxLine = Math.max(0, rawLines.length - 1);
      const startLine = Math.min(norm.startLine, maxLine);
      const endLine = Math.min(norm.endLine, maxLine);
      const rows: Array<{ key: number; prefix: string; selected: string }> = [];

      for (let i = startLine; i <= endLine; i += 1) {
        const raw = rawLines[i] ?? '';
        const clean = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
        const span = resolveLineCharSpan(clean, norm.startCol, norm.endCol, tabSize);
        const lineWidth = getLineVisualColumn(clean, clean.length, tabSize);
        const prefixPad =
          lineWidth < norm.startCol ? ' '.repeat(norm.startCol - lineWidth) : '';
        const missingSelectedCols =
          norm.endCol > norm.startCol
            ? Math.max(0, norm.endCol - Math.max(norm.startCol, lineWidth))
            : 0;
        const selected =
          span.text + (missingSelectedCols > 0 ? ' '.repeat(missingSelectedCols) : '');
        rows.push({
          key: i,
          prefix: clean.slice(0, span.startChar) + prefixPad,
          selected: selected || '\u200B',
        });
      }

      return { startLine, rows };
    }, [rectSelection, tabSize, value]);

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
                <div className="split-header-right">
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
                  ) : !rectMetrics.hasArea ? (
                    <span className="split-shortcut-hint">{t.editor.splitShortcutHint}</span>
                  ) : null}
                  <div className="split-rect-controls">
                    {rectMetrics.hasArea && (
                      <>
                        <span className="split-rect-badge">
                          {t.editor.rectSizeBadge(rectMetrics.rows, rectMetrics.cols)}
                        </span>
                        <button
                          type="button"
                          className="split-rect-copy-btn"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={handleCopyRectSelection}
                          title={t.editor.rectCopyBtnTitle}
                          aria-label={t.editor.rectCopyBtnTitle}
                        >
                          <Copy size={12} />
                          <span>{t.editor.rectCopyBtnLabel}</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className={`split-scroll-sync-btn ${effectiveRectMode ? 'is-active' : ''}`}
                      aria-pressed={effectiveRectMode}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        const next = !effectiveRectMode;
                        setEffectiveRectMode(next);
                        if (!next) {
                          setRectSelection(null);
                        } else {
                          onStatusMessage?.(t.editor.rectModeEnabledStatus);
                        }
                      }}
                      title={t.editor.rectSelectToggleTitle}
                    >
                      <BoxSelect size={12} />
                      <span>{t.editor.rectSelectLabel}</span>
                    </button>
                  </div>
                </div>
              </div>
              <div
                className={`markdown-textarea-stage ${
                  effectiveRectMode || rectSelection !== null ? 'is-rect-mode' : ''
                } ${rectSelection !== null ? 'has-rect-selection' : ''}`}
              >
                {rectBackdropData && (
                  <div
                    className="markdown-textarea-rect-backdrop"
                    style={{
                      tabSize,
                      transform: `translate(${-rectScroll.left}px, ${-rectScroll.top}px)`,
                    }}
                    aria-hidden="true"
                  >
                    {rectBackdropData.startLine > 0 && (
                      <div
                        style={{
                          height: `calc(${rectBackdropData.startLine} * 1.65em)`,
                        }}
                      />
                    )}
                    {rectBackdropData.rows.map((row) => (
                      <div key={row.key} className="rect-line-row">
                        <span className="rect-line-prefix">{row.prefix}</span>
                        <mark className="rect-line-selected">{row.selected}</mark>
                      </div>
                    ))}
                  </div>
                )}
                <textarea
                  ref={textareaRef}
                  className="markdown-textarea"
                  style={{ tabSize }}
                  value={value}
                  onChange={(event) => {
                    const next = event.target.value;
                    setRectSelection(null);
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
                  onMouseDown={handleTextareaMouseDown}
                  onCopy={handleTextareaClipboardCopy}
                  onCut={handleTextareaClipboardCut}
                  onPaste={handleTextareaClipboardPaste}
                  onKeyDown={handleTextareaKeyDown}
                  onScroll={(event) => {
                    if (rectSelectionRef.current) {
                      setRectScroll({
                        top: event.currentTarget.scrollTop,
                        left: event.currentTarget.scrollLeft,
                      });
                    }
                    syncSplitScroll('left');
                  }}
                  onWheel={() => handlePaneUserInteract('left')}
                  onPointerDown={() => handlePaneUserInteract('left')}
                  onTouchStart={() => handlePaneUserInteract('left')}
                  placeholder={t.editor.editorPlaceholder}
                  spellCheck={false}
                />
              </div>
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
