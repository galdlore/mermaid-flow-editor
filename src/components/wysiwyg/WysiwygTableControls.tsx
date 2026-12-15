import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  CornerDownLeft,
  GripHorizontal,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { getClampedMenuStyle } from './WysiwygBlockMenus';
import type {
  WysiwygTableMenuAction,
  WysiwygTableMenuState,
  WysiwygTableOverlayState,
} from './types';

export const TABLE_OVERLAY_HOVER_MARGIN = 28;

export function isPointInsideTableOverlayZone(
  pointerX: number,
  pointerY: number,
  overlay: WysiwygTableOverlayState
): boolean {
  const effectiveWidth = Math.max(48, overlay.tableWidth);
  const effectiveHeight = Math.max(40, overlay.tableHeight);
  return (
    pointerX >= overlay.tableLeft - TABLE_OVERLAY_HOVER_MARGIN &&
    pointerX <= overlay.tableLeft + effectiveWidth + TABLE_OVERLAY_HOVER_MARGIN &&
    pointerY >= overlay.tableTop - TABLE_OVERLAY_HOVER_MARGIN &&
    pointerY <= overlay.tableTop + effectiveHeight + TABLE_OVERLAY_HOVER_MARGIN
  );
}

export interface WysiwygTableControlsProps {
  overlay: WysiwygTableOverlayState | null;
  menu: WysiwygTableMenuState | null;
  menuContainerRef: RefObject<HTMLDivElement>;
  onOpenRowMenu: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onOpenColMenu: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onQuickAddRow: () => void;
  onQuickAddCol: () => void;
  onExecuteAction: (action: WysiwygTableMenuAction) => void;
}

export default function WysiwygTableControls({
  overlay,
  menu,
  menuContainerRef,
  onOpenRowMenu,
  onOpenColMenu,
  onQuickAddRow,
  onQuickAddCol,
  onExecuteAction,
}: WysiwygTableControlsProps) {
  const { t } = useI18n();

  const rowHandleTop = overlay
    ? Math.max(0, overlay.rowTop + (overlay.rowHeight - 24) / 2)
    : 0;
  const rowHandleLeft = overlay ? Math.max(2, overlay.tableLeft - 22) : 0;
  const colHandleTop = overlay ? Math.max(0, overlay.tableTop - 19) : 0;
  const colHandleLeft = overlay
    ? Math.max(0, overlay.colLeft + (overlay.colWidth - 28) / 2)
    : 0;

  return (
    <>
      {overlay && (
        <div className="wysiwyg-table-controls" aria-hidden={false}>
          <button
            type="button"
            tabIndex={-1}
            data-testid="wysiwyg-table-row-handle"
            className={`wysiwyg-table-handle wysiwyg-table-row-handle ${
              menu?.kind === 'row' ? 'is-open' : ''
            }`}
            style={{ top: rowHandleTop, left: rowHandleLeft }}
            title={t.editor.tableRowHandleTitle}
            aria-label={t.editor.tableRowHandleTitle}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onOpenRowMenu}
          >
            <GripVertical size={13} />
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="wysiwyg-table-col-handle"
            className={`wysiwyg-table-handle wysiwyg-table-col-handle ${
              menu?.kind === 'col' ? 'is-open' : ''
            }`}
            style={{ top: colHandleTop, left: colHandleLeft }}
            title={t.editor.tableColHandleTitle}
            aria-label={t.editor.tableColHandleTitle}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onOpenColMenu}
          >
            <GripHorizontal size={13} />
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="wysiwyg-table-quick-add-row"
            className="wysiwyg-table-quick-add wysiwyg-table-quick-add-row"
            style={{
              top: overlay.tableTop + overlay.tableHeight + 4,
              left: overlay.tableLeft,
              width: Math.max(48, overlay.tableWidth),
            }}
            title={t.editor.tableQuickAddRowTitle}
            aria-label={t.editor.tableQuickAddRowTitle}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onQuickAddRow}
          >
            <Plus size={13} />
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="wysiwyg-table-quick-add-col"
            className="wysiwyg-table-quick-add wysiwyg-table-quick-add-col"
            style={{
              top: overlay.tableTop,
              left: overlay.tableLeft + overlay.tableWidth + 4,
              height: Math.max(40, overlay.tableHeight),
            }}
            title={t.editor.tableQuickAddColTitle}
            aria-label={t.editor.tableQuickAddColTitle}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onQuickAddCol}
          >
            <Plus size={13} />
          </button>
        </div>
      )}

      {menu && (
        <div
          ref={menuContainerRef}
          className="wysiwyg-block-menu wysiwyg-table-menu"
          role="menu"
          style={getClampedMenuStyle(menu.anchorTop, menu.anchorLeft, 204, 290)}
        >
          <div className="wysiwyg-block-menu-list">
            {menu.kind === 'row' ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="wysiwyg-block-menu-item"
                  disabled={menu.rowIndex === 0}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('insertRowBefore')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <ArrowUp size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionInsertRowBefore}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="wysiwyg-block-menu-item"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('insertRowAfter')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <ArrowDown size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionInsertRowAfter}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="wysiwyg-block-menu-item"
                  disabled={menu.rowIndex === 0}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('duplicateRow')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <Copy size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionDuplicateRow}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="wysiwyg-block-menu-item is-danger"
                  disabled={menu.rowIndex === 0 || menu.rowCount <= 2}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('deleteRow')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <Trash2 size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionDeleteRow}
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="wysiwyg-block-menu-item"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('insertColBefore')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <ArrowLeft size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionInsertColBefore}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="wysiwyg-block-menu-item"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('insertColAfter')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <ArrowRight size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionInsertColAfter}
                  </span>
                </button>
                <div className="wysiwyg-table-menu-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className={`wysiwyg-block-menu-item ${
                    menu.alignment === 'left' ? 'is-active' : ''
                  }`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('alignLeft')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <AlignLeft size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionAlignLeft}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`wysiwyg-block-menu-item ${
                    menu.alignment === 'center' ? 'is-active' : ''
                  }`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('alignCenter')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <AlignCenter size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionAlignCenter}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`wysiwyg-block-menu-item ${
                    menu.alignment === 'right' ? 'is-active' : ''
                  }`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('alignRight')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <AlignRight size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionAlignRight}
                  </span>
                </button>
                <div className="wysiwyg-table-menu-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="wysiwyg-block-menu-item is-danger"
                  disabled={menu.colCount <= 1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onExecuteAction('deleteCol')}
                >
                  <span className="wysiwyg-block-menu-item-icon">
                    <Trash2 size={15} />
                  </span>
                  <span className="wysiwyg-block-menu-item-label">
                    {t.editor.tableActionDeleteCol}
                  </span>
                </button>
              </>
            )}

            <div className="wysiwyg-table-menu-divider" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="wysiwyg-block-menu-item"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onExecuteAction('insertParagraphAfter')}
            >
              <span className="wysiwyg-block-menu-item-icon">
                <CornerDownLeft size={15} />
              </span>
              <span className="wysiwyg-block-menu-item-label">
                {t.editor.tableActionInsertParagraphAfter}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="wysiwyg-block-menu-item is-danger"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onExecuteAction('deleteTable')}
            >
              <span className="wysiwyg-block-menu-item-icon">
                <Trash2 size={15} />
              </span>
              <span className="wysiwyg-block-menu-item-label">
                {t.editor.tableActionDeleteTable}
              </span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
