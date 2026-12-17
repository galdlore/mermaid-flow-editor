import {
  memo,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent,
} from 'react';
import {
  Bold,
  BoxSelect,
  CheckSquare,
  ChevronDown,
  CloudDownload,
  CloudUpload,
  Code,
  Columns2,
  CornerDownLeft,
  FileCode2,
  FileDown,
  FileOutput,
  FilePlus,
  FileSymlink,
  FileText,
  FolderOpen,
  FolderUp,
  GitBranch,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  HelpCircle,
  Image,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTree,
  Minus,
  PenLine,
  Printer,
  Quote,
  RemoveFormatting,
  Save,
  Search,
  Settings,
  Sparkles,
  SquareCode,
  Strikethrough,
  Superscript,
  Table,
} from 'lucide-react';
import { useI18n } from '../i18n';
import {
  CODE_LANGUAGE_OPTIONS,
  normalizeCodeLanguage,
  type HeadingLevel,
} from '../utils/codeLanguages';
import {
  getNextFootnoteLabel,
  MAX_LOCAL_IMAGE_BYTES,
  validateImageSrc,
} from '../utils/markdownFootnotes';
import type { ExtendedMarkdownInsertKind } from '../utils/markdownOutline';

type ToolbarPopoverKind =
  | 'file'
  | 'heading'
  | 'image'
  | 'codeBlock'
  | 'footnote'
  | 'extended'
  | 'table'
  | null;

export interface ToolbarProps {
  fileName: string;
  tabCount: number;
  isDirty: boolean;
  switcherOpen: boolean;
  editorMode: 'wysiwyg' | 'split';
  isEmbedMode?: boolean;
  currentMarkdown?: string;
  externalPopoverRequest?: { kind: 'image' | 'footnote'; seq: number } | null;
  onToggleEditorMode: () => void;
  onOpenTabSwitcher: () => void;
  onNewFile: () => void;
  onOpenFile: () => void;
  onSaveFile: () => void;
  onSaveFileAs: () => void;
  onOpenFromCloud: () => void;
  onSaveToCloud: () => void;
  onSaveToCloudAs: () => void;
  onExportHtml: () => void;
  onExportPdf: () => void;
  onPrint: () => void;
  outlineOpen?: boolean;
  onToggleOutline?: () => void;
  findReplaceOpen?: boolean;
  onToggleFindReplace?: () => void;
  rectSelectionMode?: boolean;
  onToggleRectSelection?: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  onHeading: (level: HeadingLevel) => void;
  onBold: () => void;
  onItalic: () => void;
  onStrike: () => void;
  onInlineCode: () => void;
  onClearFormatting?: () => void;
  onLink: () => void;
  onInsertImage: (src: string, alt: string) => void;
  onInsertCloudLink?: () => void;
  onBulletList: () => void;
  onOrderedList: () => void;
  onTaskList: () => void;
  onQuote: () => void;
  onCodeBlock: (language?: string) => void;
  onInsertFootnote: (label: string, noteText: string) => void;
  onInsertLineBreak?: () => void;
  onHorizontalRule: () => void;
  onInsertExtended?: (kind: ExtendedMarkdownInsertKind) => void;
  onInsertTable: (rows: number, cols: number) => void;
  onOpenNewMermaid: () => void;
}

const Toolbar = memo(function Toolbar({
  fileName,
  tabCount,
  isDirty,
  switcherOpen,
  editorMode,
  isEmbedMode = false,
  currentMarkdown = '',
  externalPopoverRequest = null,
  onToggleEditorMode,
  onOpenTabSwitcher,
  onNewFile,
  onOpenFile,
  onSaveFile,
  onSaveFileAs,
  onOpenFromCloud,
  onSaveToCloud,
  onSaveToCloudAs,
  onExportHtml,
  onExportPdf,
  onPrint,
  outlineOpen = false,
  onToggleOutline,
  findReplaceOpen = false,
  onToggleFindReplace,
  rectSelectionMode = false,
  onToggleRectSelection,
  onOpenSettings,
  onOpenHelp,
  onHeading,
  onBold,
  onItalic,
  onStrike,
  onInlineCode,
  onClearFormatting,
  onLink,
  onInsertImage,
  onInsertCloudLink,
  onBulletList,
  onOrderedList,
  onTaskList,
  onQuote,
  onCodeBlock,
  onInsertFootnote,
  onInsertLineBreak,
  onHorizontalRule,
  onInsertExtended,
  onInsertTable,
  onOpenNewMermaid,
}: ToolbarProps) {
  const { t } = useI18n();
  const [activePopover, setActivePopover] = useState<ToolbarPopoverKind>(null);
  const [tableRows, setTableRows] = useState(2);
  const [tableCols, setTableCols] = useState(2);

  const [imageSrc, setImageSrc] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);

  const [codeLangPreset, setCodeLangPreset] = useState('typescript');
  const [codeLangCustom, setCodeLangCustom] = useState('');

  const [footnoteLabel, setFootnoteLabel] = useState('1');
  const [footnoteText, setFootnoteText] = useState('');

  const fileMenuAnchorRef = useRef<HTMLDivElement>(null);
  const headingMenuAnchorRef = useRef<HTMLDivElement>(null);
  const imagePopoverAnchorRef = useRef<HTMLDivElement>(null);
  const codeBlockPopoverAnchorRef = useRef<HTMLDivElement>(null);
  const footnotePopoverAnchorRef = useRef<HTMLDivElement>(null);
  const extendedPopoverAnchorRef = useRef<HTMLDivElement>(null);
  const tablePopoverAnchorRef = useRef<HTMLDivElement>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!externalPopoverRequest) {
      return;
    }
    if (externalPopoverRequest.kind === 'image') {
      setImageError(null);
      setActivePopover('image');
      return;
    }
    if (externalPopoverRequest.kind === 'footnote') {
      setFootnoteLabel(getNextFootnoteLabel(currentMarkdown));
      setFootnoteText('');
      setActivePopover('footnote');
    }
  }, [externalPopoverRequest, currentMarkdown]);

  useEffect(() => {
    if (!activePopover) {
      return;
    }

    const anchorMap: Record<Exclude<ToolbarPopoverKind, null>, React.RefObject<HTMLDivElement>> = {
      file: fileMenuAnchorRef,
      heading: headingMenuAnchorRef,
      image: imagePopoverAnchorRef,
      codeBlock: codeBlockPopoverAnchorRef,
      footnote: footnotePopoverAnchorRef,
      extended: extendedPopoverAnchorRef,
      table: tablePopoverAnchorRef,
    };

    const handlePointerDown = (event: globalThis.MouseEvent): void => {
      const target = event.target as Node | null;
      const anchor = anchorMap[activePopover]?.current;
      if (anchor && target && !anchor.contains(target)) {
        setActivePopover(null);
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setActivePopover(null);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activePopover]);

  const keepEditorFocus = (event: MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault();
  };

  const togglePopover = (kind: Exclude<ToolbarPopoverKind, null>): void => {
    if (kind === 'image') {
      setImageError(null);
    }
    if (kind === 'footnote') {
      setFootnoteLabel(getNextFootnoteLabel(currentMarkdown));
      setFootnoteText('');
    }
    setActivePopover((prev) => (prev === kind ? null : kind));
  };

  const handleInsertTable = (): void => {
    onInsertTable(tableRows, tableCols);
    setActivePopover(null);
  };

  const handleImageFileSelected = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    if (file.size > MAX_LOCAL_IMAGE_BYTES) {
      setImageError(t.toolbar.imageFileTooLargeError);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const check = validateImageSrc(dataUrl);
      if (!check.ok) {
        setImageError(t.toolbar.imageSrcUnsafeError);
        return;
      }
      setImageError(null);
      setImageSrc(check.src);
      if (!imageAlt.trim()) {
        setImageAlt(file.name.replace(/\.[^.]+$/, ''));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitImage = (): void => {
    const check = validateImageSrc(imageSrc);
    if (!check.ok) {
      setImageError(
        check.reason === 'empty'
          ? t.toolbar.imageSrcEmptyError
          : t.toolbar.imageSrcUnsafeError
      );
      return;
    }
    onInsertImage(check.src, imageAlt);
    setImageSrc('');
    setImageAlt('');
    setImageError(null);
    setActivePopover(null);
  };

  const handleSubmitCodeBlock = (): void => {
    const custom = normalizeCodeLanguage(codeLangCustom);
    const chosen = custom || codeLangPreset;
    onCodeBlock(chosen);
    setCodeLangCustom('');
    setActivePopover(null);
  };

  const handleSubmitFootnote = (): void => {
    onInsertFootnote(footnoteLabel, footnoteText || t.toolbar.footnoteDefaultText);
    setFootnoteText('');
    setActivePopover(null);
  };

  const runFileAction = (action: () => void): void => {
    setActivePopover(null);
    action();
  };

  const fileMenuOpen = activePopover === 'file';
  const headingMenuOpen = activePopover === 'heading';
  const imagePopoverOpen = activePopover === 'image';
  const codeBlockPopoverOpen = activePopover === 'codeBlock';
  const footnotePopoverOpen = activePopover === 'footnote';
  const extendedMenuOpen = activePopover === 'extended';
  const tablePopoverOpen = activePopover === 'table';

  const triggerExtendedInsert = (kind: ExtendedMarkdownInsertKind): void => {
    setActivePopover(null);
    onInsertExtended?.(kind);
  };

  return (
    <header className="toolbar">
      <div className="toolbar-group toolbar-popover-anchor" ref={fileMenuAnchorRef}>
        <button
          type="button"
          className={`toolbar-btn toolbar-file-menu-btn ${fileMenuOpen ? 'is-open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={fileMenuOpen}
          onClick={() => togglePopover('file')}
          title={t.toolbar.fileMenuTitle}
        >
          <FileText size={16} />
          <span>{t.toolbar.fileMenuLabel}</span>
          <ChevronDown size={13} />
        </button>

        {fileMenuOpen && (
          <div className="file-menu-popover" role="menu">
            <div className="file-menu-section-label">{t.toolbar.fileSectionBasic}</div>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onClick={() => runFileAction(onNewFile)}
              title={t.toolbar.newTitle}
            >
              <FilePlus size={15} />
              <span className="file-menu-item-label">{t.toolbar.newLabel}</span>
              <span className="file-menu-shortcut">Ctrl+N / Alt+N</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onClick={() => runFileAction(onOpenFile)}
              title={t.toolbar.openTitle}
            >
              <FolderOpen size={15} />
              <span className="file-menu-item-label">{t.toolbar.openLabel}</span>
              <span className="file-menu-shortcut">Ctrl+O</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onClick={() => runFileAction(onSaveFile)}
              title={t.toolbar.saveTitle}
            >
              <Save size={15} />
              <span className="file-menu-item-label">{t.toolbar.saveLabel}</span>
              <span className="file-menu-shortcut">Ctrl+S</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onClick={() => runFileAction(onSaveFileAs)}
              title={t.toolbar.saveAsTitle}
            >
              <FileDown size={15} />
              <span className="file-menu-item-label">{t.toolbar.saveAsLabel}</span>
              <span className="file-menu-shortcut">Ctrl+Shift+S</span>
            </button>

            {!isEmbedMode && (
              <>
                <div className="file-menu-divider" />
                <div className="file-menu-section-label">{t.toolbar.fileSectionCloud}</div>
                <button
                  type="button"
                  role="menuitem"
                  className="file-menu-item"
                  onClick={() => runFileAction(onOpenFromCloud)}
                  title={t.toolbar.openCloudTitle}
                >
                  <CloudDownload size={15} />
                  <span className="file-menu-item-label">{t.toolbar.openCloudLabel}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="file-menu-item"
                  onClick={() => runFileAction(onSaveToCloud)}
                  title={t.toolbar.saveCloudTitle}
                >
                  <CloudUpload size={15} />
                  <span className="file-menu-item-label">{t.toolbar.saveCloudLabel}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="file-menu-item"
                  onClick={() => runFileAction(onSaveToCloudAs)}
                  title={t.toolbar.saveCloudAsTitle}
                >
                  <FolderUp size={15} />
                  <span className="file-menu-item-label">{t.toolbar.saveCloudAsLabel}</span>
                </button>
              </>
            )}

            <div className="file-menu-divider" />
            <div className="file-menu-section-label">{t.toolbar.fileSectionExport}</div>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onClick={() => runFileAction(onExportHtml)}
              title={t.toolbar.exportHtmlTitle}
            >
              <FileCode2 size={15} />
              <span className="file-menu-item-label">{t.toolbar.exportHtmlLabel}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onClick={() => runFileAction(onExportPdf)}
              title={t.toolbar.exportPdfTitle}
            >
              <FileOutput size={15} />
              <span className="file-menu-item-label">{t.toolbar.exportPdfLabel}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onClick={() => runFileAction(onPrint)}
              title={t.toolbar.printTitle}
            >
              <Printer size={15} />
              <span className="file-menu-item-label">{t.toolbar.printLabel}</span>
              <span className="file-menu-shortcut">Ctrl+P</span>
            </button>
          </div>
        )}
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group toolbar-popover-anchor" ref={headingMenuAnchorRef}>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={() => onHeading(1)}
          title={t.toolbar.h1Title}
        >
          <Heading1 size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={() => onHeading(2)}
          title={t.toolbar.h2Title}
        >
          <Heading2 size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={() => onHeading(3)}
          title={t.toolbar.h3Title}
        >
          <Heading3 size={16} />
        </button>
        <button
          type="button"
          className={`toolbar-btn toolbar-btn-icon ${headingMenuOpen ? 'is-open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={headingMenuOpen}
          onMouseDown={keepEditorFocus}
          onClick={() => togglePopover('heading')}
          title={t.toolbar.moreHeadingsTitle}
          aria-label={t.toolbar.moreHeadingsTitle}
        >
          <Heading4 size={16} />
          <ChevronDown size={11} />
        </button>

        {headingMenuOpen && (
          <div className="heading-menu-popover" role="menu">
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onMouseDown={keepEditorFocus}
              onClick={() => {
                setActivePopover(null);
                onHeading(4);
              }}
            >
              <Heading4 size={15} />
              <span className="file-menu-item-label">{t.toolbar.h4Title}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onMouseDown={keepEditorFocus}
              onClick={() => {
                setActivePopover(null);
                onHeading(5);
              }}
            >
              <Heading5 size={15} />
              <span className="file-menu-item-label">{t.toolbar.h5Title}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="file-menu-item"
              onMouseDown={keepEditorFocus}
              onClick={() => {
                setActivePopover(null);
                onHeading(6);
              }}
            >
              <Heading6 size={15} />
              <span className="file-menu-item-label">{t.toolbar.h6Title}</span>
            </button>
          </div>
        )}
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group">
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onBold}
          title={t.toolbar.boldTitle}
        >
          <Bold size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onItalic}
          title={t.toolbar.italicTitle}
        >
          <Italic size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onStrike}
          title={t.toolbar.strikeTitle}
        >
          <Strikethrough size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onInlineCode}
          title={t.toolbar.inlineCodeTitle}
          aria-label={t.toolbar.inlineCodeTitle}
        >
          <Code size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onClearFormatting}
          title={t.toolbar.clearFormattingTitle}
          aria-label={t.toolbar.clearFormattingTitle}
        >
          <RemoveFormatting size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onLink}
          title={t.toolbar.linkTitle}
        >
          <Link size={16} />
        </button>
        {!isEmbedMode && onInsertCloudLink && (
          <button
            type="button"
            className="toolbar-btn toolbar-btn-icon"
            onMouseDown={keepEditorFocus}
            onClick={onInsertCloudLink}
            title={t.toolbar.cloudLinkTitle}
            aria-label={t.toolbar.cloudLinkTitle}
          >
            <FileSymlink size={16} />
          </button>
        )}

        <div className="toolbar-popover-anchor" ref={imagePopoverAnchorRef}>
          <button
            type="button"
            className={`toolbar-btn toolbar-btn-icon ${imagePopoverOpen ? 'is-open' : ''}`}
            onMouseDown={keepEditorFocus}
            onClick={() => togglePopover('image')}
            title={t.toolbar.imageButtonTitle}
            aria-label={t.toolbar.imageButtonTitle}
            aria-expanded={imagePopoverOpen}
          >
            <Image size={16} />
          </button>
          {imagePopoverOpen && (
            <div className="table-popover toolbar-mini-popover">
              <div className="table-popover-title">{t.toolbar.imagePopoverTitle}</div>
              <label className="toolbar-popover-stack">
                <span>{t.toolbar.imageSrcLabel}</span>
                <input
                  type="text"
                  value={imageSrc}
                  onChange={(event) => {
                    setImageSrc(event.target.value);
                    setImageError(null);
                  }}
                  placeholder={t.toolbar.imageSrcPlaceholder}
                />
              </label>
              <label className="toolbar-popover-stack">
                <span>{t.toolbar.imageAltLabel}</span>
                <input
                  type="text"
                  value={imageAlt}
                  onChange={(event) => setImageAlt(event.target.value)}
                  placeholder={t.toolbar.imageAltPlaceholder}
                />
              </label>
              <div>
                <input
                  ref={imageFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  hidden
                  onChange={handleImageFileSelected}
                />
                <button
                  type="button"
                  className="btn-secondary toolbar-file-pick-btn"
                  onClick={() => imageFileInputRef.current?.click()}
                >
                  {t.toolbar.imageFileBtn}
                </button>
              </div>
              {imageError && (
                <div className="toolbar-popover-error" role="alert">
                  {imageError}
                </div>
              )}
              <div className="table-popover-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setActivePopover(null)}
                >
                  {t.toolbar.tableClose}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleSubmitImage}
                >
                  {t.toolbar.imageInsertBtn}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group">
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onBulletList}
          title={t.toolbar.bulletListTitle}
        >
          <List size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onOrderedList}
          title={t.toolbar.orderedListTitle}
        >
          <ListOrdered size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onTaskList}
          title={t.toolbar.taskListTitle}
        >
          <CheckSquare size={16} />
        </button>
        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onQuote}
          title={t.toolbar.quoteTitle}
        >
          <Quote size={16} />
        </button>

        <div className="toolbar-popover-anchor" ref={codeBlockPopoverAnchorRef}>
          <button
            type="button"
            className={`toolbar-btn toolbar-btn-icon ${codeBlockPopoverOpen ? 'is-open' : ''}`}
            onMouseDown={keepEditorFocus}
            onClick={() => togglePopover('codeBlock')}
            title={t.toolbar.codeBlockTitle}
            aria-label={t.toolbar.codeBlockTitle}
            aria-expanded={codeBlockPopoverOpen}
          >
            <SquareCode size={16} />
          </button>
          {codeBlockPopoverOpen && (
            <div className="table-popover toolbar-mini-popover">
              <div className="table-popover-title">{t.toolbar.codeBlockPopoverTitle}</div>
              <label className="toolbar-popover-stack">
                <span>{t.toolbar.codeBlockLangLabel}</span>
                <select
                  value={codeLangPreset}
                  onChange={(event) => setCodeLangPreset(event.target.value)}
                >
                  {CODE_LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.value || '__plain'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="text"
                value={codeLangCustom}
                onChange={(event) => setCodeLangCustom(event.target.value)}
                placeholder={t.toolbar.codeBlockCustomLangPlaceholder}
              />
              <div className="table-popover-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setActivePopover(null)}
                >
                  {t.toolbar.tableClose}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleSubmitCodeBlock}
                >
                  {t.toolbar.codeBlockInsertBtn}
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="toolbar-popover-anchor" ref={footnotePopoverAnchorRef}>
          <button
            type="button"
            className={`toolbar-btn toolbar-btn-icon ${footnotePopoverOpen ? 'is-open' : ''}`}
            onMouseDown={keepEditorFocus}
            onClick={() => togglePopover('footnote')}
            title={t.toolbar.footnoteButtonTitle}
            aria-label={t.toolbar.footnoteButtonTitle}
            aria-expanded={footnotePopoverOpen}
          >
            <Superscript size={16} />
          </button>
          {footnotePopoverOpen && (
            <div className="table-popover toolbar-mini-popover">
              <div className="table-popover-title">{t.toolbar.footnotePopoverTitle}</div>
              <label className="toolbar-popover-stack">
                <span>{t.toolbar.footnoteLabelField}</span>
                <input
                  type="text"
                  value={footnoteLabel}
                  onChange={(event) => setFootnoteLabel(event.target.value)}
                  placeholder={t.toolbar.footnoteLabelPlaceholder}
                />
              </label>
              <label className="toolbar-popover-stack">
                <span>{t.toolbar.footnoteTextField}</span>
                <input
                  type="text"
                  value={footnoteText}
                  onChange={(event) => setFootnoteText(event.target.value)}
                  placeholder={t.toolbar.footnoteTextPlaceholder}
                />
              </label>
              <div className="table-popover-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setActivePopover(null)}
                >
                  {t.toolbar.tableClose}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={handleSubmitFootnote}
                >
                  {t.toolbar.footnoteInsertBtn}
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onInsertLineBreak}
          title={t.toolbar.lineBreakTitle}
          aria-label={t.toolbar.lineBreakTitle}
        >
          <CornerDownLeft size={16} />
        </button>

        <button
          type="button"
          className="toolbar-btn toolbar-btn-icon"
          onMouseDown={keepEditorFocus}
          onClick={onHorizontalRule}
          title={t.toolbar.horizontalRuleTitle}
          aria-label={t.toolbar.horizontalRuleTitle}
        >
          <Minus size={16} />
        </button>

        <div className="toolbar-popover-anchor" ref={extendedPopoverAnchorRef}>
          <button
            type="button"
            className={`toolbar-btn toolbar-btn-icon ${extendedMenuOpen ? 'is-open' : ''}`}
            aria-haspopup="menu"
            aria-expanded={extendedMenuOpen}
            onMouseDown={keepEditorFocus}
            onClick={() => togglePopover('extended')}
            title={t.toolbar.extendedMenuTitle}
            aria-label={t.toolbar.extendedMenuTitle}
          >
            <Sparkles size={15} />
            <ChevronDown size={11} />
          </button>
          {extendedMenuOpen && (
            <div className="file-menu-popover extended-menu-popover" role="menu">
              <div className="file-menu-section-label">{t.toolbar.extSectionMathToc}</div>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('inlineMath')}
              >
                <span className="file-menu-item-label">{t.toolbar.extInlineMath}</span>
                <span className="file-menu-shortcut">$x$</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('blockMath')}
              >
                <span className="file-menu-item-label">{t.toolbar.extBlockMath}</span>
                <span className="file-menu-shortcut">$$</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('toc')}
              >
                <span className="file-menu-item-label">{t.toolbar.extToc}</span>
                <span className="file-menu-shortcut">[TOC]</span>
              </button>

              <div className="file-menu-divider" />
              <div className="file-menu-section-label">{t.toolbar.extSectionCallout}</div>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('alertNote')}
              >
                <span className="file-menu-item-label">{t.toolbar.extAlertNote}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('alertTip')}
              >
                <span className="file-menu-item-label">{t.toolbar.extAlertTip}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('alertImportant')}
              >
                <span className="file-menu-item-label">{t.toolbar.extAlertImportant}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('alertWarning')}
              >
                <span className="file-menu-item-label">{t.toolbar.extAlertWarning}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('alertCaution')}
              >
                <span className="file-menu-item-label">{t.toolbar.extAlertCaution}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('details')}
              >
                <span className="file-menu-item-label">{t.toolbar.extDetails}</span>
              </button>

              <div className="file-menu-divider" />
              <div className="file-menu-section-label">{t.toolbar.extSectionInline}</div>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('highlight')}
              >
                <span className="file-menu-item-label">{t.toolbar.extHighlight}</span>
                <span className="file-menu-shortcut">==text==</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('superscript')}
              >
                <span className="file-menu-item-label">{t.toolbar.extSuperscript}</span>
                <span className="file-menu-shortcut">^sup^</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="file-menu-item"
                onMouseDown={keepEditorFocus}
                onClick={() => triggerExtendedInsert('subscript')}
              >
                <span className="file-menu-item-label">{t.toolbar.extSubscript}</span>
                <span className="file-menu-shortcut">~sub~</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group toolbar-popover-anchor" ref={tablePopoverAnchorRef}>
        <button
          type="button"
          className="toolbar-btn"
          onMouseDown={keepEditorFocus}
          onClick={() => togglePopover('table')}
          title={t.toolbar.tableButtonTitle}
        >
          <Table size={16} />
          <span>{t.toolbar.tableButtonLabel}</span>
        </button>

        {tablePopoverOpen && (
          <div className="table-popover">
            <div className="table-popover-title">{t.toolbar.tablePopoverTitle}</div>
            <label className="table-popover-field">
              <span>{t.toolbar.tableRows}</span>
              <input
                type="number"
                min={1}
                max={20}
                value={tableRows}
                onChange={(event) => setTableRows(Number(event.target.value) || 1)}
              />
            </label>
            <label className="table-popover-field">
              <span>{t.toolbar.tableCols}</span>
              <input
                type="number"
                min={1}
                max={12}
                value={tableCols}
                onChange={(event) => setTableCols(Number(event.target.value) || 1)}
              />
            </label>
            <div className="table-popover-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setActivePopover(null)}
              >
                {t.toolbar.tableClose}
              </button>
              <button type="button" className="btn-primary" onClick={handleInsertTable}>
                {t.toolbar.tableInsert}
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          className="toolbar-btn toolbar-btn-accent"
          onMouseDown={keepEditorFocus}
          onClick={onOpenNewMermaid}
          title={t.toolbar.mermaidButtonTitle}
        >
          <GitBranch size={16} />
          <span>{t.toolbar.mermaidButtonLabel}</span>
        </button>

        <button
          type="button"
          className={`toolbar-btn toolbar-mode-toggle-btn ${editorMode === 'wysiwyg' ? 'is-active' : ''}`}
          onClick={onToggleEditorMode}
          title={t.toolbar.editorModeToggleTitle}
        >
          {editorMode === 'wysiwyg' ? <Columns2 size={16} /> : <PenLine size={16} />}
          <span>
            {editorMode === 'wysiwyg'
              ? t.toolbar.editorModeSplitLabel
              : t.toolbar.editorModeWysiwygLabel}
          </span>
        </button>
      </div>

      <div className="toolbar-file-status">
        <button
          type="button"
          className="toolbar-tab-switcher-btn"
          onClick={onOpenTabSwitcher}
          aria-expanded={switcherOpen}
          title={`${fileName} (${t.tabs.switcherAria})`}
        >
          <span className="file-name-text">{fileName}</span>
          {tabCount > 1 && <span className="tab-count-badge">{tabCount}</span>}
          {isDirty && <span className="unsaved-badge">{t.toolbar.unsavedBadge}</span>}
          <ChevronDown size={13} className="toolbar-tab-chevron" />
        </button>
        {onToggleOutline && (
          <button
            type="button"
            className={`toolbar-icon-pill-btn ${outlineOpen ? 'is-active' : ''}`}
            onClick={onToggleOutline}
            title={t.toolbar.outlineToggleTitle}
            aria-label={t.toolbar.outlineToggleTitle}
            aria-pressed={outlineOpen}
          >
            <ListTree size={15} />
          </button>
        )}
        {onToggleFindReplace && (
          <button
            type="button"
            className={`toolbar-icon-pill-btn ${findReplaceOpen ? 'is-active' : ''}`}
            onClick={onToggleFindReplace}
            title={t.toolbar.findReplaceTitle}
            aria-label={t.toolbar.findReplaceTitle}
            aria-pressed={findReplaceOpen}
          >
            <Search size={15} />
          </button>
        )}
        {onToggleRectSelection && (
          <button
            type="button"
            className={`toolbar-icon-pill-btn ${rectSelectionMode ? 'is-active' : ''}`}
            onClick={onToggleRectSelection}
            title={t.toolbar.rectSelectTitle}
            aria-label={t.toolbar.rectSelectTitle}
            aria-pressed={rectSelectionMode}
          >
            <BoxSelect size={15} />
          </button>
        )}
        <button
          type="button"
          className="toolbar-icon-pill-btn"
          onClick={onOpenSettings}
          title={t.toolbar.settingsTitle}
          aria-label={t.toolbar.settingsTitle}
        >
          <Settings size={15} />
        </button>
        <button
          type="button"
          className="toolbar-icon-pill-btn"
          onClick={onOpenHelp}
          title={t.toolbar.helpTitle}
          aria-label={t.toolbar.helpTitle}
        >
          <HelpCircle size={15} />
        </button>
      </div>
    </header>
  );
});

export default Toolbar;
