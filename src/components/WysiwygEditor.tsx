import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import '@milkdown/kit/prose/view/style/prosemirror.css';
import '@milkdown/kit/prose/tables/style/tables.css';
import '../styles/wysiwyg-editor.css';
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  remarkStringifyOptionsCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import {
  commonmark,
  headingKeymap,
  linkSchema,
  listItemKeymap,
  strongSchema,
} from '@milkdown/kit/preset/commonmark';
import {
  gfm,
  remarkGFMPlugin,
  strikethroughInputRule,
  tableCellSchema,
  tableHeaderSchema,
} from '@milkdown/kit/preset/gfm';
import { block, type BlockProvider } from '@milkdown/kit/plugin/block';
import { cursor, dropIndicatorConfig } from '@milkdown/kit/plugin/cursor';
import { history } from '@milkdown/kit/plugin/history';
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { isInTable } from '@milkdown/kit/prose/tables';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $remark, replaceAll } from '@milkdown/kit/utils';
import { useI18n } from '../i18n';
import {
  remarkTableCellBr,
  tableCellBreakRemarkHandler,
} from '../utils/remarkTableCellBr';
import { remarkCjkFriendlyEmphasis } from '../utils/remarkCjkFriendlyEmphasis';
import { extendedMarkdownTextRemarkHandler } from '../utils/remarkExtendedMarkdown';
import {
  createDetailsContainerViewPlugin,
  createGithubAlertDecorationPlugin,
  createMathBlockViewPlugin,
  createMathInlineViewPlugin,
  createTocBlockViewPlugin,
  detailsContainerSchema,
  detailsSummarySchema,
  extendedMarkdownRemarkHandlers,
  highlightInputRule,
  highlightSchema,
  mathBlockInputRule,
  mathBlockSchema,
  mathInlineInputRule,
  mathInlineSchema,
  remarkMathPlugin,
  remarkWysiwygExtendedPlugin,
  strikethroughDoubleTildeInputRule,
  subscriptInputRule,
  subscriptSchema,
  superscriptInputRule,
  superscriptSchema,
  tocBlockSchema,
} from './wysiwyg/extendedMarkdown';

const GFM_WITHOUT_SINGLE_TILDE = gfm.filter(
  (plugin) => plugin !== strikethroughInputRule
);
import {
  BLOCK_INSERT_ITEM_DEFS,
  type BlockInsertItemId,
  type BlockInsertTarget,
  type ResolvedBlockInsertItem,
  deleteBlock,
  duplicateBlock,
  filterBlockInsertItems,
  insertBlockFromMenu,
  moveBlockDown,
  moveBlockUp,
} from '../utils/wysiwygBlockActions';
import WysiwygBlockMenus from './wysiwyg/WysiwygBlockMenus';
import WysiwygLinkPopover from './wysiwyg/WysiwygLinkPopover';
import WysiwygTableControls, {
  isPointInsideTableOverlayZone,
} from './wysiwyg/WysiwygTableControls';
import {
  clearWysiwygFormatting,
  createWysiwygImperativeHandle,
  handleWysiwygContainerClick,
} from './wysiwyg/editorCommands';
import {
  applyLinkRangeUpdate,
  findLinkMarkRangeAtPos,
  findLinkMarkRangeInSelection,
  removeLinkMarkInRange,
  resolveAnchorCoords,
  validateLinkHrefInput,
} from './wysiwyg/linkUtils';
import { createMermaidBlockViewPlugin } from './wysiwyg/mermaidNodeView';
import {
  createWysiwygSearchPlugin,
  syncWysiwygSearch,
  type WysiwygSearchSummary,
} from './wysiwyg/searchPlugin';
import type { SearchOptions } from '../utils/searchReplace';
import {
  createBlockHandleViewFactory,
  createExitEmptyContainerOnBackspacePlugin,
  createLinkInteractionPlugin,
  createSlashKeymapPlugin,
  createTabAndListInteractionPlugin,
  createTableInteractionPlugin,
  createWebPasteNormalizationPlugin,
  syncSlashMenuState,
} from './wysiwyg/plugins';
import {
  deleteTableAt,
  deleteTableColumnAt,
  deleteTableRowAt,
  duplicateTableRowAt,
  insertCellHardBreak,
  insertParagraphAfterTableAt,
  insertTableColumnAt,
  insertTableRowAt,
  resolveTableContextAtCoords,
  resolveTableContextAtSelection,
  serializeTableCellContentPreservingBreaks,
  setTableColumnAlignmentAt,
  type TableCellContext,
} from './wysiwyg/tableActions';
import type {
  WysiwygBlockAction,
  WysiwygEditorHandle,
  WysiwygEditorProps,
  WysiwygEditorStrings,
  WysiwygLinkPopoverState,
  WysiwygMenuState,
  WysiwygTableMenuAction,
  WysiwygTableMenuState,
  WysiwygTableOverlayState,
} from './wysiwyg/types';

export {
  createExitEmptyContainerOnBackspacePlugin,
  createTabAndListInteractionPlugin,
  createWebPasteNormalizationPlugin,
  normalizePastedWebHardbreaks,
} from './wysiwyg/plugins';
export type { WysiwygEditorHandle, WysiwygEditorProps } from './wysiwyg/types';

function buildTableOverlayFromDom(
  stageEl: HTMLElement,
  tableCtx: TableCellContext,
  tableEl: HTMLTableElement,
  trEl: HTMLTableRowElement,
  cellEl: HTMLTableCellElement
): WysiwygTableOverlayState {
  const stageRect = stageEl.getBoundingClientRect();
  const tableRect = tableEl.getBoundingClientRect();
  const rowRect = trEl.getBoundingClientRect();
  const cellRect = cellEl.getBoundingClientRect();

  return {
    tablePos: tableCtx.tablePos,
    rowIndex: tableCtx.rowIndex,
    colIndex: tableCtx.colIndex,
    rowCount: tableCtx.rowCount,
    colCount: tableCtx.colCount,
    alignment: tableCtx.alignment,
    tableTop: tableRect.top - stageRect.top,
    tableLeft: tableRect.left - stageRect.left,
    tableWidth: tableRect.width,
    tableHeight: tableRect.height,
    rowTop: rowRect.top - stageRect.top,
    rowHeight: rowRect.height,
    colLeft: cellRect.left - stageRect.left,
    colWidth: cellRect.width,
  };
}

function resolveTableOverlayFromCellDom(
  view: EditorView,
  stageEl: HTMLElement,
  cellEl: HTMLTableCellElement
): WysiwygTableOverlayState | null {
  const tableEl = cellEl.closest('table');
  const trEl = cellEl.closest('tr');
  if (!tableEl || !trEl) {
    return null;
  }

  const allRows = Array.from(tableEl.rows);
  const rowIndex = allRows.indexOf(trEl);
  const rowCells = Array.from(trEl.cells);
  const colIndex = rowCells.indexOf(cellEl);
  if (rowIndex < 0 || colIndex < 0) {
    return null;
  }

  let domPos: number;
  try {
    domPos = view.posAtDOM(cellEl, 0);
  } catch {
    return null;
  }

  const $pos = view.state.doc.resolve(domPos);
  let tablePos = -1;
  for (let d = $pos.depth; d > 0; d -= 1) {
    if ($pos.node(d).type.name === 'table') {
      tablePos = $pos.before(d);
      break;
    }
  }
  if (tablePos < 0) {
    return null;
  }

  const tableCtx = resolveTableContextAtCoords(view.state, tablePos, rowIndex, colIndex);
  if (!tableCtx) {
    return null;
  }

  return buildTableOverlayFromDom(stageEl, tableCtx, tableEl, trEl, cellEl);
}

function resolveTableOverlayFromSelection(
  view: EditorView,
  stageEl: HTMLElement
): WysiwygTableOverlayState | null {
  const tableCtx = resolveTableContextAtSelection(view.state);
  if (!tableCtx) {
    return null;
  }
  const cellAbsPos =
    tableCtx.tableStart +
    tableCtx.map.positionAt(tableCtx.rowIndex, tableCtx.colIndex, tableCtx.tableNode);

  let cellEl: HTMLTableCellElement | null = null;
  const directDom = view.nodeDOM(cellAbsPos);
  if (
    directDom instanceof HTMLElement &&
    (directDom.tagName === 'TD' || directDom.tagName === 'TH')
  ) {
    cellEl = directDom as HTMLTableCellElement;
  } else {
    try {
      const domPos = view.domAtPos(cellAbsPos + 1);
      const baseEl =
        domPos.node instanceof HTMLElement ? domPos.node : domPos.node.parentElement;
      cellEl = (baseEl?.closest('td, th') as HTMLTableCellElement | null) ?? null;
    } catch {
      cellEl = null;
    }
  }
  if (!cellEl) {
    return null;
  }
  const tableEl = cellEl.closest('table');
  const trEl = cellEl.closest('tr');
  if (!tableEl || !trEl) {
    return null;
  }
  return buildTableOverlayFromDom(stageEl, tableCtx, tableEl, trEl, cellEl);
}

const WysiwygEditor = forwardRef<WysiwygEditorHandle, WysiwygEditorProps>(
  function WysiwygEditor(
    {
      value,
      onChange,
      onEditMermaid,
      onOpenNewMermaid,
      onOpenImageInsert,
      onOpenFootnoteInsert,
      onOpenMarkdownLink,
      onSearchSummaryChange,
      tabSize = 2,
    },
    ref
  ) {
    const { t } = useI18n();
    const stageRef = useRef<HTMLDivElement>(null);
    const mountRef = useRef<HTMLDivElement>(null);
    const editorRef = useRef<Editor | null>(null);
    const readyRef = useRef(false);
    const initialValueRef = useRef(value);
    const lastEmittedRef = useRef(value);
    const suppressedDocRef = useRef<ProseNode | null>(null);
    const [isCursorInTable, setIsCursorInTable] = useState(false);

    const [menuState, setMenuState] = useState<WysiwygMenuState | null>(null);
    const [menuQuery, setMenuQuery] = useState('');
    const [menuActiveIndex, setMenuActiveIndex] = useState(0);
    const [linkPopover, setLinkPopover] = useState<WysiwygLinkPopoverState | null>(null);
    const [tableOverlay, setTableOverlay] = useState<WysiwygTableOverlayState | null>(null);
    const [tableMenu, setTableMenu] = useState<WysiwygTableMenuState | null>(null);

    const menuStateRef = useRef<WysiwygMenuState | null>(null);
    menuStateRef.current = menuState;
    const linkPopoverRef = useRef<WysiwygLinkPopoverState | null>(null);
    linkPopoverRef.current = linkPopover;
    const tableOverlayRef = useRef<WysiwygTableOverlayState | null>(null);
    tableOverlayRef.current = tableOverlay;
    const tableMenuRef = useRef<WysiwygTableMenuState | null>(null);
    tableMenuRef.current = tableMenu;
    const menuActiveIndexRef = useRef(0);
    menuActiveIndexRef.current = menuActiveIndex;
    const dismissedSlashTextRef = useRef<string | null>(null);
    const blockProviderRef = useRef<BlockProvider | null>(null);
    const blockPlusBtnRef = useRef<HTMLButtonElement | null>(null);
    const blockDragBtnRef = useRef<HTMLButtonElement | null>(null);
    const menuContainerRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const linkPopoverContainerRef = useRef<HTMLDivElement>(null);
    const tableMenuContainerRef = useRef<HTMLDivElement>(null);

    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const onEditMermaidRef = useRef(onEditMermaid);
    onEditMermaidRef.current = onEditMermaid;
    const onOpenNewMermaidRef = useRef(onOpenNewMermaid);
    onOpenNewMermaidRef.current = onOpenNewMermaid;
    const onOpenImageInsertRef = useRef(onOpenImageInsert);
    onOpenImageInsertRef.current = onOpenImageInsert;
    const onOpenFootnoteInsertRef = useRef(onOpenFootnoteInsert);
    onOpenFootnoteInsertRef.current = onOpenFootnoteInsert;
    const onOpenMarkdownLinkRef = useRef(onOpenMarkdownLink);
    onOpenMarkdownLinkRef.current = onOpenMarkdownLink;
    const onSearchSummaryChangeRef = useRef(onSearchSummaryChange);
    onSearchSummaryChangeRef.current = onSearchSummaryChange;
    const tabSizeRef = useRef(tabSize);
    tabSizeRef.current = tabSize;
    const pendingSearchRef = useRef<{
      query: string;
      options: SearchOptions;
      activeIndex?: number;
    } | null>(null);

    const stringsRef = useRef<WysiwygEditorStrings>({
      editLabel: t.editor.editDiagramLabel,
      editTitle: t.editor.editDiagramTitle,
      emptyError: t.editor.emptyMermaidError,
      renderErrorTitle: t.editor.renderErrorTitle,
      blockAddTitle: t.editor.blockAddTitle,
      blockDragTitle: t.editor.blockDragTitle,
      codeBlockLangAria: t.editor.codeBlockLangAria,
      copyCodeLabel: t.editor.codeCopyLabel,
      copiedCodeLabel: t.editor.codeCopiedLabel,
      copyCodeAria: t.editor.codeCopyAria,
      mathEditTitle: t.editor.mathEditTitle,
      mathDoneLabel: t.editor.mathDoneLabel,
      mathCancelLabel: t.editor.mathCancelLabel,
      mathPlaceholder: t.editor.mathPlaceholder,
      tocTitleLabel: t.editor.tocTitleLabel,
      tocEmptyLabel: t.editor.tocEmptyLabel,
      detailsToggleAria: t.editor.detailsToggleAria,
    });
    stringsRef.current.editLabel = t.editor.editDiagramLabel;
    stringsRef.current.editTitle = t.editor.editDiagramTitle;
    stringsRef.current.emptyError = t.editor.emptyMermaidError;
    stringsRef.current.renderErrorTitle = t.editor.renderErrorTitle;
    stringsRef.current.blockAddTitle = t.editor.blockAddTitle;
    stringsRef.current.blockDragTitle = t.editor.blockDragTitle;
    stringsRef.current.codeBlockLangAria = t.editor.codeBlockLangAria;
    stringsRef.current.copyCodeLabel = t.editor.codeCopyLabel;
    stringsRef.current.copiedCodeLabel = t.editor.codeCopiedLabel;
    stringsRef.current.copyCodeAria = t.editor.codeCopyAria;
    stringsRef.current.mathEditTitle = t.editor.mathEditTitle;
    stringsRef.current.mathDoneLabel = t.editor.mathDoneLabel;
    stringsRef.current.mathCancelLabel = t.editor.mathCancelLabel;
    stringsRef.current.mathPlaceholder = t.editor.mathPlaceholder;
    stringsRef.current.tocTitleLabel = t.editor.tocTitleLabel;
    stringsRef.current.tocEmptyLabel = t.editor.tocEmptyLabel;
    stringsRef.current.detailsToggleAria = t.editor.detailsToggleAria;

    const resolvedInsertItems = useMemo<ResolvedBlockInsertItem[]>(
      () =>
        BLOCK_INSERT_ITEM_DEFS.map((def) => ({
          id: def.id,
          label: t.editor[def.labelKey],
          shortcutHint: def.shortcutHint,
          keywords: def.keywords,
        })),
      [t.editor]
    );

    const activeFilterQuery =
      menuState?.kind === 'slash'
        ? menuState.query
        : menuState?.kind === 'insert'
          ? menuQuery
          : '';

    const filteredInsertItems = useMemo(
      () => filterBlockInsertItems(resolvedInsertItems, activeFilterQuery),
      [resolvedInsertItems, activeFilterQuery]
    );
    const filteredInsertItemsRef = useRef<ResolvedBlockInsertItem[]>(filteredInsertItems);
    filteredInsertItemsRef.current = filteredInsertItems;

    const flushCurrentMarkdown = (): void => {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return;
      }
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        if (suppressedDocRef.current && view.state.doc.eq(suppressedDocRef.current)) {
          return;
        }
        const nextMd = ctx.get(serializerCtx)(view.state.doc);
        if (nextMd !== lastEmittedRef.current) {
          suppressedDocRef.current = null;
          lastEmittedRef.current = nextMd;
          onChangeRef.current(nextMd);
        }
      });
    };

    const closeMenu = (): void => {
      menuStateRef.current = null;
      setMenuState(null);
      setMenuQuery('');
      setMenuActiveIndex(0);
      menuActiveIndexRef.current = 0;
    };

    const closeLinkPopover = (): void => {
      linkPopoverRef.current = null;
      setLinkPopover(null);
    };

    const closeTableMenu = (): void => {
      tableMenuRef.current = null;
      setTableMenu(null);
    };

    const openLinkEditorAtSelection = (): void => {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return;
      }
      closeMenu();
      closeTableMenu();
      blockProviderRef.current?.hide();

      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const linkType = linkSchema.type(ctx);
        const existing = findLinkMarkRangeInSelection(view.state, linkType);
        const { from, to } = view.state.selection;

        if (existing) {
          const coords = resolveAnchorCoords(view, existing.from, mountRef.current);
          const nextState: WysiwygLinkPopoverState = {
            mode: 'edit',
            isNew: false,
            from: existing.from,
            to: existing.to,
            label: existing.text,
            href: existing.href,
            ...coords,
          };
          linkPopoverRef.current = nextState;
          setLinkPopover(nextState);
          return;
        }

        const selectedText =
          from !== to ? view.state.doc.textBetween(from, to, ' ') : '';
        const coords = resolveAnchorCoords(view, from, mountRef.current);
        const nextState: WysiwygLinkPopoverState = {
          mode: 'edit',
          isNew: true,
          from,
          to,
          label: selectedText,
          href: '',
          ...coords,
        };
        linkPopoverRef.current = nextState;
        setLinkPopover(nextState);
      });
    };
    const openLinkEditorAtSelectionRef = useRef(openLinkEditorAtSelection);
    openLinkEditorAtSelectionRef.current = openLinkEditorAtSelection;

    const handlePlainClickLink = (
      anchorEl: HTMLAnchorElement,
      rawHref: string
    ): void => {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return;
      }
      closeMenu();
      closeTableMenu();
      blockProviderRef.current?.hide();

      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const linkType = linkSchema.type(ctx);
        let domStart = view.state.selection.from;
        try {
          domStart = view.posAtDOM(anchorEl, 0);
        } catch {
          // selection.from をフォールバックとして使用する
        }
        const innerProbe =
          anchorEl.textContent && anchorEl.textContent.length > 0
            ? Math.min(domStart + 1, view.state.doc.content.size)
            : domStart;
        const found =
          findLinkMarkRangeAtPos(view.state, linkType, innerProbe, true) ??
          findLinkMarkRangeAtPos(view.state, linkType, domStart, true) ??
          findLinkMarkRangeInSelection(view.state, linkType);
        if (!found) {
          return;
        }
        const coords = resolveAnchorCoords(
          view,
          found.from,
          mountRef.current,
          anchorEl
        );
        const nextState: WysiwygLinkPopoverState = {
          mode: 'preview',
          isNew: false,
          from: found.from,
          to: found.to,
          label: found.text,
          href: found.href || rawHref,
          ...coords,
        };
        linkPopoverRef.current = nextState;
        setLinkPopover(nextState);
      });
    };

    const handleOpenHref = (rawHref: string): void => {
      const validated = validateLinkHrefInput(rawHref);
      if (!validated.ok) {
        return;
      }
      if (onOpenMarkdownLinkRef.current) {
        onOpenMarkdownLinkRef.current(validated.href);
        return;
      }
      if (/^(?:https?|mailto):/i.test(validated.href)) {
        if (window.electronAPI?.openExternalUrl) {
          void window.electronAPI.openExternalUrl(validated.href);
        } else {
          window.open(validated.href, '_blank', 'noopener,noreferrer');
        }
      }
    };

    const handleApplyLinkPopover = (label: string, href: string): void => {
      const current = linkPopoverRef.current;
      const editor = editorRef.current;
      if (!current || !editor || !readyRef.current) {
        return;
      }
      closeLinkPopover();
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        applyLinkRangeUpdate(
          view,
          linkSchema.type(ctx),
          { from: current.from, to: current.to },
          label,
          href
        );
        view.focus();
      });
      flushCurrentMarkdown();
    };

    const handleRemoveLinkPopover = (): void => {
      const current = linkPopoverRef.current;
      const editor = editorRef.current;
      if (!current || !editor || !readyRef.current) {
        return;
      }
      closeLinkPopover();
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        removeLinkMarkInRange(view, linkSchema.type(ctx), {
          from: current.from,
          to: current.to,
        });
        view.focus();
      });
      flushCurrentMarkdown();
    };

    const handleCloseAndFocusLinkPopover = (): void => {
      closeLinkPopover();
      editorRef.current?.action((ctx) => {
        ctx.get(editorViewCtx).focus();
      });
    };

    const executeInsertItem = (itemId: BlockInsertItemId): void => {
      const currentMenu = menuStateRef.current;
      const editor = editorRef.current;
      if (!currentMenu || !editor || !readyRef.current || currentMenu.kind === 'actions') {
        return;
      }

      const target: BlockInsertTarget =
        currentMenu.kind === 'slash'
          ? { mode: 'slash', from: currentMenu.from, to: currentMenu.to }
          : { mode: 'after-block', blockPos: currentMenu.blockPos };

      dismissedSlashTextRef.current = null;
      closeMenu();
      closeTableMenu();
      blockProviderRef.current?.hide();

      editor.action((ctx) => {
        insertBlockFromMenu(ctx, itemId, target, {
          onOpenNewMermaid: onOpenNewMermaidRef.current,
          onOpenImageInsert: onOpenImageInsertRef.current,
          onOpenFootnoteInsert: onOpenFootnoteInsertRef.current,
        });
      });
      flushCurrentMarkdown();
    };
    const executeInsertItemRef = useRef(executeInsertItem);
    executeInsertItemRef.current = executeInsertItem;

    const executeBlockAction = (action: WysiwygBlockAction): void => {
      const currentMenu = menuStateRef.current;
      const editor = editorRef.current;
      if (!currentMenu || currentMenu.kind !== 'actions' || !editor || !readyRef.current) {
        return;
      }

      const { blockPos } = currentMenu;
      closeMenu();
      closeTableMenu();
      blockProviderRef.current?.hide();

      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        switch (action) {
          case 'moveUp':
            moveBlockUp(view, blockPos);
            break;
          case 'moveDown':
            moveBlockDown(view, blockPos);
            break;
          case 'duplicate':
            duplicateBlock(view, blockPos);
            break;
          case 'delete':
            deleteBlock(view, blockPos);
            break;
        }
        view.focus();
      });
      flushCurrentMarkdown();
    };

    useEffect(() => {
      if (blockPlusBtnRef.current) {
        blockPlusBtnRef.current.title = t.editor.blockAddTitle;
        blockPlusBtnRef.current.setAttribute('aria-label', t.editor.blockAddTitle);
      }
      if (blockDragBtnRef.current) {
        blockDragBtnRef.current.title = t.editor.blockDragTitle;
        blockDragBtnRef.current.setAttribute('aria-label', t.editor.blockDragTitle);
      }
    }, [t.editor.blockAddTitle, t.editor.blockDragTitle]);

    useEffect(() => {
      if (menuState?.kind === 'insert') {
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
        });
      }
    }, [menuState?.kind]);

    const hasOpenMenu = menuState !== null;
    const hasOpenLinkPopover = linkPopover !== null;
    const hasOpenTableMenu = tableMenu !== null;

    useEffect(() => {
      if (!hasOpenTableMenu) {
        return;
      }

      const handlePointerDown = (event: PointerEvent): void => {
        const target = event.target as globalThis.Node | null;
        if (!target) {
          return;
        }
        if (tableMenuContainerRef.current?.contains(target)) {
          return;
        }
        if (target instanceof Element && target.closest('.wysiwyg-table-handle')) {
          return;
        }
        closeTableMenu();
      };

      const handleEscapeKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') {
          return;
        }
        closeTableMenu();
        editorRef.current?.action((ctx) => {
          ctx.get(editorViewCtx).focus();
        });
      };

      document.addEventListener('pointerdown', handlePointerDown);
      document.addEventListener('keydown', handleEscapeKey);
      return () => {
        document.removeEventListener('pointerdown', handlePointerDown);
        document.removeEventListener('keydown', handleEscapeKey);
      };
    }, [hasOpenTableMenu]);

    useEffect(() => {
      if (!hasOpenLinkPopover) {
        return;
      }

      const handlePointerDown = (event: PointerEvent): void => {
        const target = event.target as globalThis.Node | null;
        if (!target) {
          return;
        }
        if (linkPopoverContainerRef.current?.contains(target)) {
          return;
        }
        const clickedAnchor =
          target instanceof Element ? target.closest('a[href]') : null;
        if (clickedAnchor && mountRef.current?.contains(clickedAnchor)) {
          return;
        }
        closeLinkPopover();
      };

      const handleEscapeKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') {
          return;
        }
        handleCloseAndFocusLinkPopover();
      };

      document.addEventListener('pointerdown', handlePointerDown);
      document.addEventListener('keydown', handleEscapeKey);
      return () => {
        document.removeEventListener('pointerdown', handlePointerDown);
        document.removeEventListener('keydown', handleEscapeKey);
      };
    }, [hasOpenLinkPopover]);

    useEffect(() => {
      if (!hasOpenMenu) {
        return;
      }

      const handlePointerDown = (event: PointerEvent): void => {
        const target = event.target as globalThis.Node | null;
        if (!target) {
          return;
        }
        if (
          menuContainerRef.current?.contains(target) ||
          blockPlusBtnRef.current?.contains(target) ||
          blockDragBtnRef.current?.contains(target)
        ) {
          return;
        }
        if (menuStateRef.current?.kind === 'slash') {
          dismissedSlashTextRef.current = `/${menuStateRef.current.query}`;
        }
        closeMenu();
      };

      const handleEscapeKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') {
          return;
        }
        if (menuStateRef.current?.kind === 'slash') {
          dismissedSlashTextRef.current = `/${menuStateRef.current.query}`;
        }
        closeMenu();
      };

      document.addEventListener('pointerdown', handlePointerDown);
      document.addEventListener('keydown', handleEscapeKey);
      return () => {
        document.removeEventListener('pointerdown', handlePointerDown);
        document.removeEventListener('keydown', handleEscapeKey);
      };
    }, [hasOpenMenu]);

    useEffect(() => {
      const mountEl = mountRef.current;
      if (!mountEl) {
        return;
      }

      let disposed = false;
      let createdEditor: Editor | null = null;
      mountEl.innerHTML = '';

      const mermaidBlockViewPlugin = createMermaidBlockViewPlugin({
        isDisposed: () => disposed,
        getStrings: () => stringsRef.current,
        getLastEmitted: () => lastEmittedRef.current,
        onSyncExternalMarkdown: (nextMarkdown) => {
          suppressedDocRef.current = null;
          lastEmittedRef.current = nextMarkdown;
          onChangeRef.current(nextMarkdown);
        },
        onEditMermaid: (blockIndex, code) => onEditMermaidRef.current(blockIndex, code),
      });

      const syncTableCursorState = (innerCtx: Ctx): void => {
        try {
          const view = innerCtx.get(editorViewCtx);
          const inTable = isInTable(view.state);
          setIsCursorInTable(inTable);
          if (!tableMenuRef.current) {
            setTableOverlay(
              inTable && stageRef.current
                ? resolveTableOverlayFromSelection(view, stageRef.current)
                : null
            );
          }
        } catch {
          setIsCursorInTable(false);
          setTableOverlay(null);
        }
      };

      const slashDeps = {
        mountEl,
        menuStateRef,
        menuActiveIndexRef,
        dismissedSlashTextRef,
        setMenuState,
        setMenuActiveIndex,
      };

      const slashKeymapPlugin = createSlashKeymapPlugin({
        menuStateRef,
        menuActiveIndexRef,
        filteredInsertItemsRef,
        dismissedSlashTextRef,
        setMenuActiveIndex,
        closeMenu,
        executeInsertItem: (itemId) => executeInsertItemRef.current(itemId),
      });

      const tableInteractionPlugin = createTableInteractionPlugin({
        isSlashMenuOpen: () => menuStateRef.current?.kind === 'slash',
        onAfterTableMutated: () => {
          closeTableMenu();
          flushCurrentMarkdown();
          const editor = editorRef.current;
          if (editor && readyRef.current) {
            editor.action((innerCtx) => {
              syncTableCursorState(innerCtx);
            });
          }
        },
      });

      const tabAndListInteractionPlugin = createTabAndListInteractionPlugin({
        isSlashMenuOpen: () => menuStateRef.current?.kind === 'slash',
        getTabSize: () => tabSizeRef.current,
        onClearFormatting: () => {
          const editor = editorRef.current;
          if (!editor || !readyRef.current) {
            return;
          }
          editor.action((innerCtx) => {
            const view = innerCtx.get(editorViewCtx);
            clearWysiwygFormatting(innerCtx, view);
            view.focus();
          });
          flushCurrentMarkdown();
        },
        onAfterMutated: () => {
          flushCurrentMarkdown();
        },
      });

      const handleMountMouseLeave = (): void => {
        if (menuStateRef.current) {
          return;
        }
        const editor = editorRef.current;
        if (!editor || !readyRef.current) {
          return;
        }
        try {
          const isDragging = editor.action(
            (innerCtx) => innerCtx.get(editorViewCtx).dom.dataset.dragging === 'true'
          );
          if (!isDragging) {
            blockProviderRef.current?.hide();
          }
        } catch {
          // 無視する
        }
      };
      mountEl.addEventListener('mouseleave', handleMountMouseLeave);

      const exitEmptyContainerPlugin = createExitEmptyContainerOnBackspacePlugin();
      const webPasteNormalizationPlugin = createWebPasteNormalizationPlugin();
      const searchHighlightPlugin = createWysiwygSearchPlugin(
        () => onSearchSummaryChangeRef.current
      );
      const linkInteractionPlugin = createLinkInteractionPlugin({
        onOpenLinkEditor: () => openLinkEditorAtSelectionRef.current(),
        onAfterLinkMutated: () => {
          closeLinkPopover();
          flushCurrentMarkdown();
        },
      });
      const extendedViewDeps = {
        getStrings: () => stringsRef.current,
        getLastEmitted: () => lastEmittedRef.current,
        onSyncExternalMarkdown: (nextMarkdown: string) => {
          suppressedDocRef.current = null;
          lastEmittedRef.current = nextMarkdown;
          onChangeRef.current(nextMarkdown);
        },
      };
      const mathInlineViewPlugin = createMathInlineViewPlugin(extendedViewDeps);
      const mathBlockViewPlugin = createMathBlockViewPlugin(extendedViewDeps);
      const tocBlockPlugins = createTocBlockViewPlugin(() => stringsRef.current);
      const detailsContainerPlugins = createDetailsContainerViewPlugin(
        () => stringsRef.current
      );
      const githubAlertDecorationPlugin = createGithubAlertDecorationPlugin();
      const initMarkdown = initialValueRef.current;
      lastEmittedRef.current = initMarkdown;

      void Editor.make()
        .config((ctx) => {
          ctx.set(rootCtx, mountEl);
          ctx.set(defaultValueCtx, initMarkdown);
          ctx.set(remarkGFMPlugin.options.key, { singleTilde: false });
          ctx.update(strongSchema.key, (prev) => (innerCtx) => {
            const base = prev(innerCtx);
            return {
              ...base,
              parseDOM: [
                {
                  tag: 'b',
                  getAttrs: (dom) => {
                    if (!(dom instanceof HTMLElement)) {
                      return false;
                    }
                    const fw = dom.style.fontWeight.trim().toLowerCase();
                    return fw !== 'normal' && !/^[1-5]\d{2}$/.test(fw) && null;
                  },
                },
                { tag: 'strong' },
                {
                  style: 'font-weight=400',
                  clearMark: (m) => m.type.name === 'strong',
                },
                {
                  style: 'font-weight=500',
                  clearMark: (m) => m.type.name === 'strong',
                },
                {
                  style: 'font-weight',
                  getAttrs: (value) =>
                    typeof value === 'string' &&
                    /^(bold(er)?|[6-9]\d{2,})$/.test(value.trim().toLowerCase()) &&
                    null,
                },
              ],
            };
          });
          ctx.update(listItemKeymap.key, (prev) => ({
            ...prev,
            LiftFirstListItem: {
              ...prev.LiftFirstListItem,
              shortcuts: ['Backspace'],
            },
          }));
          ctx.update(headingKeymap.key, (prev) => ({
            ...prev,
            DowngradeHeading: {
              ...prev.DowngradeHeading,
              shortcuts: ['Backspace'],
            },
          }));
          ctx.update(tableCellSchema.key, (prev) => (innerCtx) => {
            const base = prev(innerCtx);
            return {
              ...base,
              toMarkdown: {
                match: (node) => node.type.name === 'table_cell',
                runner: (state, node) => {
                  serializeTableCellContentPreservingBreaks(state, node);
                },
              },
            };
          });
          ctx.update(tableHeaderSchema.key, (prev) => (innerCtx) => {
            const base = prev(innerCtx);
            return {
              ...base,
              toMarkdown: {
                match: (node) => node.type.name === 'table_header',
                runner: (state, node) => {
                  serializeTableCellContentPreservingBreaks(state, node);
                },
              },
            };
          });
          ctx.update(remarkStringifyOptionsCtx, (prev) => ({
            ...prev,
            handlers: {
              ...(prev?.handlers ?? {}),
              ...extendedMarkdownRemarkHandlers,
              break: tableCellBreakRemarkHandler,
              text: extendedMarkdownTextRemarkHandler,
            },
          }));
          ctx.set(dropIndicatorConfig.key, {
            width: 3,
            color: '#2563eb',
            class: 'milkdown-drop-indicator',
          });
          ctx.set(block.key, {
            view: () =>
              createBlockHandleViewFactory(ctx, {
                mountEl,
                getStrings: () => stringsRef.current,
                blockProviderRef,
                blockPlusBtnRef,
                blockDragBtnRef,
                menuStateRef,
                menuActiveIndexRef,
                setMenuState,
                setMenuQuery,
                setMenuActiveIndex,
                closeMenu,
              }),
          });
          ctx.get(listenerCtx)
            .updated((innerCtx, doc, prevDoc) => {
              syncTableCursorState(innerCtx);
              syncSlashMenuState(innerCtx, slashDeps);
              if (prevDoc && prevDoc.eq(doc)) {
                return;
              }
              if (suppressedDocRef.current && doc.eq(suppressedDocRef.current)) {
                return;
              }
              suppressedDocRef.current = null;
              const nextMd = innerCtx.get(serializerCtx)(doc);
              if (nextMd !== lastEmittedRef.current) {
                lastEmittedRef.current = nextMd;
                onChangeRef.current(nextMd);
              }
            })
            .selectionUpdated((innerCtx) => {
              syncTableCursorState(innerCtx);
              syncSlashMenuState(innerCtx, slashDeps);
              const activePopover = linkPopoverRef.current;
              if (activePopover?.mode === 'preview') {
                const view = innerCtx.get(editorViewCtx);
                const { from, to } = view.state.selection;
                if (to < activePopover.from || from > activePopover.to) {
                  closeLinkPopover();
                }
              }
            })
            .blur(() => {
              flushCurrentMarkdown();
            });
        })
        .use(commonmark)
        .use(GFM_WITHOUT_SINGLE_TILDE)
        .use($remark('cjkFriendlyEmphasis', () => remarkCjkFriendlyEmphasis))
        .use(highlightSchema)
        .use(superscriptSchema)
        .use(subscriptSchema)
        .use(mathInlineSchema)
        .use(mathBlockSchema)
        .use(tocBlockSchema)
        .use(detailsSummarySchema)
        .use(detailsContainerSchema)
        .use(remarkMathPlugin)
        .use($remark('tableCellBr', () => remarkTableCellBr))
        .use(remarkWysiwygExtendedPlugin)
        .use(strikethroughDoubleTildeInputRule)
        .use(highlightInputRule)
        .use(superscriptInputRule)
        .use(subscriptInputRule)
        .use(mathInlineInputRule)
        .use(mathBlockInputRule)
        .use(history)
        .use(listener)
        .use(cursor)
        .use(block)
        .use(slashKeymapPlugin)
        .use(tableInteractionPlugin)
        .use(tabAndListInteractionPlugin)
        .use(linkInteractionPlugin)
        .use(webPasteNormalizationPlugin)
        .use(exitEmptyContainerPlugin)
        .use(searchHighlightPlugin)
        .use(mermaidBlockViewPlugin)
        .use(mathInlineViewPlugin)
        .use(mathBlockViewPlugin)
        .use(tocBlockPlugins)
        .use(detailsContainerPlugins)
        .use(githubAlertDecorationPlugin)
        .create()
        .then((editor) => {
          if (disposed) {
            void editor.destroy();
            return;
          }
          createdEditor = editor;
          editorRef.current = editor;
          readyRef.current = true;
          editor.action((ctx) => {
            const view = ctx.get(editorViewCtx);
            suppressedDocRef.current = view.state.doc;
            syncTableCursorState(ctx);
          });
          if (pendingSearchRef.current) {
            const pending = pendingSearchRef.current;
            syncWysiwygSearch(editor, pending.query, pending.options, pending.activeIndex);
          }
        });

      const handleResize = (): void => {
        const editor = editorRef.current;
        if (!editor || !readyRef.current || tableMenuRef.current) {
          return;
        }
        editor.action((ctx) => {
          syncTableCursorState(ctx);
        });
      };
      window.addEventListener('resize', handleResize);

      return () => {
        disposed = true;
        readyRef.current = false;
        editorRef.current = null;
        suppressedDocRef.current = null;
        blockProviderRef.current = null;
        blockPlusBtnRef.current = null;
        blockDragBtnRef.current = null;
        window.removeEventListener('resize', handleResize);
        mountEl.removeEventListener('mouseleave', handleMountMouseLeave);
        closeMenu();
        closeLinkPopover();
        closeTableMenu();
        setIsCursorInTable(false);
        setTableOverlay(null);
        if (createdEditor) {
          void createdEditor.destroy();
        }
        mountEl.innerHTML = '';
      };
    }, []);

    useEffect(() => {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        initialValueRef.current = value;
        return;
      }
      if (value === lastEmittedRef.current) {
        return;
      }
      lastEmittedRef.current = value;
      closeMenu();
      closeLinkPopover();
      closeTableMenu();
      blockProviderRef.current?.hide();
      editor.action(replaceAll(value));
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        suppressedDocRef.current = view.state.doc;
        const inTable = isInTable(view.state);
        setIsCursorInTable(inTable);
        setTableOverlay(
          inTable && stageRef.current
            ? resolveTableOverlayFromSelection(view, stageRef.current)
            : null
        );
      });
    }, [value]);

    const runWithFocus = (fn: (editor: Editor) => void): void => {
      const editor = editorRef.current;
      if (!editor || !readyRef.current) {
        return;
      }
      fn(editor);
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.focus();
        const inTable = isInTable(view.state);
        setIsCursorInTable(inTable);
        if (!tableMenuRef.current) {
          setTableOverlay(
            inTable && stageRef.current
              ? resolveTableOverlayFromSelection(view, stageRef.current)
              : null
          );
        }
      });
      flushCurrentMarkdown();
    };

    const runWithFocusRef = useRef(runWithFocus);
    runWithFocusRef.current = runWithFocus;

    useImperativeHandle(
      ref,
      () =>
        createWysiwygImperativeHandle({
          editorRef,
          readyRef,
          runWithFocus: (fn) => runWithFocusRef.current(fn),
          onOpenLinkEditor: () => openLinkEditorAtSelectionRef.current(),
          flushCurrentMarkdown: () => flushCurrentMarkdown(),
          pendingSearchRef,
        }),
      []
    );

    const runHeaderTableAction = (
      handler: (ctx: Ctx, view: EditorView, selCtx: TableCellContext) => void
    ): void => {
      closeTableMenu();
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const selCtx = resolveTableContextAtSelection(view.state);
          if (selCtx) {
            handler(ctx, view, selCtx);
          }
        });
      });
    };

    const handleOpenTableRowMenu = (
      event: ReactMouseEvent<HTMLButtonElement>
    ): void => {
      event.preventDefault();
      event.stopPropagation();
      const current = tableOverlayRef.current;
      if (!current) {
        return;
      }
      if (
        tableMenuRef.current?.kind === 'row' &&
        tableMenuRef.current.tablePos === current.tablePos &&
        tableMenuRef.current.rowIndex === current.rowIndex
      ) {
        closeTableMenu();
        return;
      }
      closeMenu();
      closeLinkPopover();
      const rect = event.currentTarget.getBoundingClientRect();
      const nextMenu: WysiwygTableMenuState = {
        kind: 'row',
        tablePos: current.tablePos,
        rowIndex: current.rowIndex,
        colIndex: current.colIndex,
        rowCount: current.rowCount,
        colCount: current.colCount,
        alignment: current.alignment,
        anchorTop: rect.bottom + 4,
        anchorLeft: rect.left,
      };
      tableMenuRef.current = nextMenu;
      setTableMenu(nextMenu);
    };

    const handleOpenTableColMenu = (
      event: ReactMouseEvent<HTMLButtonElement>
    ): void => {
      event.preventDefault();
      event.stopPropagation();
      const current = tableOverlayRef.current;
      if (!current) {
        return;
      }
      if (
        tableMenuRef.current?.kind === 'col' &&
        tableMenuRef.current.tablePos === current.tablePos &&
        tableMenuRef.current.colIndex === current.colIndex
      ) {
        closeTableMenu();
        return;
      }
      closeMenu();
      closeLinkPopover();
      const rect = event.currentTarget.getBoundingClientRect();
      const nextMenu: WysiwygTableMenuState = {
        kind: 'col',
        tablePos: current.tablePos,
        rowIndex: current.rowIndex,
        colIndex: current.colIndex,
        rowCount: current.rowCount,
        colCount: current.colCount,
        alignment: current.alignment,
        anchorTop: rect.bottom + 4,
        anchorLeft: rect.left,
      };
      tableMenuRef.current = nextMenu;
      setTableMenu(nextMenu);
    };

    const handleQuickAddTableRow = (): void => {
      const current = tableOverlayRef.current;
      if (!current) {
        return;
      }
      closeTableMenu();
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          insertTableRowAt(ctx, view, current.tablePos, current.rowCount - 1, 'after', 0);
        });
      });
    };

    const handleQuickAddTableCol = (): void => {
      const current = tableOverlayRef.current;
      if (!current) {
        return;
      }
      closeTableMenu();
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          insertTableColumnAt(
            view,
            current.tablePos,
            current.colCount - 1,
            'after',
            current.rowIndex
          );
        });
      });
    };

    const handleExecuteTableMenuAction = (action: WysiwygTableMenuAction): void => {
      const currentMenu = tableMenuRef.current;
      if (!currentMenu) {
        return;
      }
      closeTableMenu();
      runWithFocus((editor) => {
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          switch (action) {
            case 'insertRowBefore':
              insertTableRowAt(
                ctx,
                view,
                currentMenu.tablePos,
                currentMenu.rowIndex,
                'before',
                currentMenu.colIndex
              );
              break;
            case 'insertRowAfter':
              insertTableRowAt(
                ctx,
                view,
                currentMenu.tablePos,
                currentMenu.rowIndex,
                'after',
                currentMenu.colIndex
              );
              break;
            case 'duplicateRow':
              duplicateTableRowAt(view, currentMenu.tablePos, currentMenu.rowIndex);
              break;
            case 'deleteRow':
              deleteTableRowAt(view, currentMenu.tablePos, currentMenu.rowIndex);
              break;
            case 'insertColBefore':
              insertTableColumnAt(
                view,
                currentMenu.tablePos,
                currentMenu.colIndex,
                'before',
                currentMenu.rowIndex
              );
              break;
            case 'insertColAfter':
              insertTableColumnAt(
                view,
                currentMenu.tablePos,
                currentMenu.colIndex,
                'after',
                currentMenu.rowIndex
              );
              break;
            case 'alignLeft':
              setTableColumnAlignmentAt(view, currentMenu.tablePos, currentMenu.colIndex, 'left');
              break;
            case 'alignCenter':
              setTableColumnAlignmentAt(
                view,
                currentMenu.tablePos,
                currentMenu.colIndex,
                'center'
              );
              break;
            case 'alignRight':
              setTableColumnAlignmentAt(
                view,
                currentMenu.tablePos,
                currentMenu.colIndex,
                'right'
              );
              break;
            case 'deleteCol':
              deleteTableColumnAt(
                view,
                currentMenu.tablePos,
                currentMenu.colIndex,
                currentMenu.rowIndex
              );
              break;
            case 'insertParagraphAfter':
              insertParagraphAfterTableAt(ctx, view, currentMenu.tablePos);
              break;
            case 'deleteTable':
              deleteTableAt(ctx, view, currentMenu.tablePos);
              break;
          }
        });
      });
    };

    const handleStageMouseMove = (event: ReactMouseEvent<HTMLDivElement>): void => {
      if (
        tableMenuRef.current ||
        !readyRef.current ||
        !editorRef.current ||
        !stageRef.current
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest('.wysiwyg-table-controls')) {
        return;
      }
      const cellEl = target?.closest('td, th') as HTMLTableCellElement | null;
      const stageEl = stageRef.current;
      editorRef.current.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        if (cellEl && mountRef.current?.contains(cellEl)) {
          const nextOverlay = resolveTableOverlayFromCellDom(view, stageEl, cellEl);
          if (nextOverlay) {
            setTableOverlay(nextOverlay);
            return;
          }
        }
        const currentOverlay = tableOverlayRef.current;
        if (currentOverlay) {
          const stageRect = stageEl.getBoundingClientRect();
          const pointerX = event.clientX - stageRect.left;
          const pointerY = event.clientY - stageRect.top;
          if (isPointInsideTableOverlayZone(pointerX, pointerY, currentOverlay)) {
            return;
          }
        }
        setTableOverlay(
          isInTable(view.state) ? resolveTableOverlayFromSelection(view, stageEl) : null
        );
      });
    };

    const handleStageMouseLeave = (): void => {
      if (
        tableMenuRef.current ||
        !readyRef.current ||
        !editorRef.current ||
        !stageRef.current
      ) {
        return;
      }
      const stageEl = stageRef.current;
      editorRef.current.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        setTableOverlay(
          isInTable(view.state) ? resolveTableOverlayFromSelection(view, stageEl) : null
        );
      });
    };

    const handleCloseAndFocusEditor = (): void => {
      closeMenu();
      closeTableMenu();
      editorRef.current?.action((ctx) => {
        ctx.get(editorViewCtx).focus();
      });
    };

    const tableActions: Array<{
      label: string;
      title?: string;
      onRun: (ctx: Ctx, view: EditorView, selCtx: TableCellContext) => void;
    }> = [
      {
        label: t.editor.tableAddRowAfter,
        onRun: (ctx: Ctx, view: EditorView, selCtx: TableCellContext) => {
          insertTableRowAt(ctx, view, selCtx.tablePos, selCtx.rowIndex, 'after', selCtx.colIndex);
        },
      },
      {
        label: t.editor.tableAddColAfter,
        onRun: (_ctx: Ctx, view: EditorView, selCtx: TableCellContext) => {
          insertTableColumnAt(view, selCtx.tablePos, selCtx.colIndex, 'after', selCtx.rowIndex);
        },
      },
      {
        label: t.editor.tableDeleteRow,
        onRun: (_ctx: Ctx, view: EditorView, selCtx: TableCellContext) => {
          deleteTableRowAt(view, selCtx.tablePos, selCtx.rowIndex);
        },
      },
      {
        label: t.editor.tableDeleteCol,
        onRun: (_ctx: Ctx, view: EditorView, selCtx: TableCellContext) => {
          deleteTableColumnAt(view, selCtx.tablePos, selCtx.colIndex, selCtx.rowIndex);
        },
      },
      {
        label: t.editor.tableInsertLineBreak,
        onRun: (ctx: Ctx, view: EditorView) => {
          insertCellHardBreak(ctx, view);
        },
      },
      {
        label: t.editor.tableInsertParagraphAfterBtn,
        title: t.editor.tableActionInsertParagraphAfter,
        onRun: (ctx: Ctx, view: EditorView, selCtx: TableCellContext) => {
          insertParagraphAfterTableAt(ctx, view, selCtx.tablePos);
        },
      },
    ];

    return (
      <section className="editor-pane-wysiwyg">
        <div className="pane-header">
          <span>{t.editor.wysiwygPaneHeader}</span>
          {isCursorInTable ? (
            <div className="wysiwyg-table-actions">
              {tableActions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  className="wysiwyg-table-btn"
                  title={action.title}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => runHeaderTableAction(action.onRun)}
                >
                  {action.label}
                </button>
              ))}
              <span className="wysiwyg-table-shortcut-hint">
                {t.editor.wysiwygTableShortcutHint}
              </span>
            </div>
          ) : (
            <span className="wysiwyg-link-hint">{t.editor.wysiwygLinkHint}</span>
          )}
        </div>
        <div
          className="wysiwyg-editor-scroll"
          onClick={(event) =>
            handleWysiwygContainerClick(
              event,
              editorRef.current,
              readyRef.current,
              onOpenMarkdownLinkRef.current,
              flushCurrentMarkdown,
              handlePlainClickLink
            )
          }
          onScroll={() => {
            if (menuStateRef.current) {
              closeMenu();
            }
            if (linkPopoverRef.current) {
              closeLinkPopover();
            }
            if (tableMenuRef.current) {
              closeTableMenu();
            }
          }}
        >
          <div
            ref={stageRef}
            className="wysiwyg-prosemirror-stage"
            onMouseMove={handleStageMouseMove}
            onMouseLeave={handleStageMouseLeave}
          >
            <div ref={mountRef} className="wysiwyg-prosemirror-root" />
            <WysiwygTableControls
              overlay={tableOverlay}
              menu={tableMenu}
              menuContainerRef={tableMenuContainerRef}
              onOpenRowMenu={handleOpenTableRowMenu}
              onOpenColMenu={handleOpenTableColMenu}
              onQuickAddRow={handleQuickAddTableRow}
              onQuickAddCol={handleQuickAddTableCol}
              onExecuteAction={handleExecuteTableMenuAction}
            />
          </div>
        </div>
        <WysiwygLinkPopover
          popover={linkPopover}
          containerRef={linkPopoverContainerRef}
          onOpenHref={handleOpenHref}
          onSwitchToEdit={() =>
            setLinkPopover((prev) =>
              prev ? { ...prev, mode: 'edit' } : null
            )
          }
          onApply={handleApplyLinkPopover}
          onRemove={handleRemoveLinkPopover}
          onClose={handleCloseAndFocusLinkPopover}
        />
        <WysiwygBlockMenus
          menuState={menuState}
          menuQuery={menuQuery}
          menuActiveIndex={menuActiveIndex}
          filteredInsertItems={filteredInsertItems}
          menuContainerRef={menuContainerRef}
          searchInputRef={searchInputRef}
          menuActiveIndexRef={menuActiveIndexRef}
          onChangeMenuQuery={setMenuQuery}
          onChangeMenuActiveIndex={setMenuActiveIndex}
          onExecuteInsertItem={executeInsertItem}
          onExecuteBlockAction={executeBlockAction}
          onCloseAndFocusEditor={handleCloseAndFocusEditor}
        />
      </section>
    );
  }
);

export default WysiwygEditor;
