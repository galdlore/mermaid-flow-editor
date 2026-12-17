import type { HeadingLevel } from '../../utils/codeLanguages';
import type { ExtendedMarkdownInsertKind } from '../../utils/markdownOutline';
import type { TabSizeOption } from '../../utils/markdownTabIndent';
import type { SearchOptions } from '../../utils/searchReplace';
import type { WysiwygSearchSummary } from './searchPlugin';

export interface WysiwygEditorHandle {
  focus: () => void;
  applyHeading: (level: HeadingLevel) => void;
  applyBold: () => void;
  applyItalic: () => void;
  applyStrike: () => void;
  applyInlineCode: () => void;
  clearFormatting: () => void;
  applyLink: (placeholder: string) => void;
  insertImage: (src: string, alt: string) => void;
  getSelectedText: () => string;
  insertLink: (label: string, href: string) => void;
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
  insertText: (text: string) => void;
  applyExtendedInline: (
    kind: 'inlineMath' | 'highlight' | 'superscript' | 'subscript',
    placeholder: string
  ) => void;
  insertExtendedBlock: (
    kind: ExtendedMarkdownInsertKind,
    alertPlaceholder: string,
    detailsSummary: string,
    detailsBody: string
  ) => void;
  syncSearch: (query: string, options: SearchOptions, activeIndex?: number) => WysiwygSearchSummary;
  jumpToSearchMatch: (index: number) => WysiwygSearchSummary;
  replaceSearchMatch: (replacement: string) => boolean;
  replaceAllSearchMatches: (replacement: string) => number;
  scrollToHeading: (headingIndex: number) => void;
}

export interface WysiwygEditorProps {
  value: string;
  onChange: (nextMarkdown: string) => void;
  onEditMermaid: (blockIndex: number, code: string) => void;
  onOpenNewMermaid?: () => void;
  onOpenImageInsert?: () => void;
  onOpenFootnoteInsert?: () => void;
  onOpenMarkdownLink?: (href: string) => void;
  onSearchSummaryChange?: (summary: WysiwygSearchSummary) => void;
  tabSize?: TabSizeOption;
}

export type WysiwygMenuState =
  | { kind: 'insert'; blockPos: number; anchorTop: number; anchorLeft: number }
  | {
      kind: 'slash';
      query: string;
      from: number;
      to: number;
      anchorTop: number;
      anchorLeft: number;
    }
  | {
      kind: 'actions';
      blockPos: number;
      canMoveUp: boolean;
      canMoveDown: boolean;
      anchorTop: number;
      anchorLeft: number;
    };

export interface WysiwygEditorStrings {
  editLabel: string;
  editTitle: string;
  emptyError: string;
  renderErrorTitle: string;
  blockAddTitle: string;
  blockDragTitle: string;
  codeBlockLangAria: string;
  copyCodeLabel: string;
  copiedCodeLabel: string;
  copyCodeAria: string;
  mathEditTitle: string;
  mathDoneLabel: string;
  mathCancelLabel: string;
  mathPlaceholder: string;
  tocTitleLabel: string;
  tocEmptyLabel: string;
  detailsToggleAria: string;
}

export type WysiwygBlockAction = 'moveUp' | 'moveDown' | 'duplicate' | 'delete';

export type TableAlignment = 'left' | 'center' | 'right';

export interface WysiwygTableOverlayState {
  tablePos: number;
  rowIndex: number;
  colIndex: number;
  rowCount: number;
  colCount: number;
  alignment: TableAlignment;
  tableTop: number;
  tableLeft: number;
  tableWidth: number;
  tableHeight: number;
  rowTop: number;
  rowHeight: number;
  colLeft: number;
  colWidth: number;
}

export interface WysiwygTableMenuState {
  kind: 'row' | 'col';
  tablePos: number;
  rowIndex: number;
  colIndex: number;
  rowCount: number;
  colCount: number;
  alignment: TableAlignment;
  anchorTop: number;
  anchorLeft: number;
}

export type WysiwygTableMenuAction =
  | 'insertRowBefore'
  | 'insertRowAfter'
  | 'duplicateRow'
  | 'deleteRow'
  | 'insertColBefore'
  | 'insertColAfter'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'deleteCol'
  | 'insertParagraphAfter'
  | 'deleteTable';

export interface WysiwygLinkPopoverState {
  mode: 'preview' | 'edit';
  isNew: boolean;
  from: number;
  to: number;
  label: string;
  href: string;
  anchorTop: number;
  anchorLeft: number;
}
