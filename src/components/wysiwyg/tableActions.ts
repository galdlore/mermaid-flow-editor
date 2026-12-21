import type { Ctx } from '@milkdown/kit/ctx';
import { hardbreakSchema, paragraphSchema } from '@milkdown/kit/preset/commonmark';
import { tableCellSchema, tableRowSchema } from '@milkdown/kit/preset/gfm';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { type EditorState, Selection, TextSelection } from '@milkdown/kit/prose/state';
import {
  CellSelection,
  TableMap,
  addColumnAfter,
  addColumnBefore,
  deleteColumn,
} from '@milkdown/kit/prose/tables';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { TableAlignment } from './types';

export interface TableCellContext {
  tableNode: ProseNode;
  tablePos: number;
  tableStart: number;
  map: TableMap;
  rowIndex: number;
  colIndex: number;
  rowCount: number;
  colCount: number;
  alignment: TableAlignment;
}

function normalizeAlignment(raw: unknown): TableAlignment {
  if (raw === 'center' || raw === 'right') {
    return raw;
  }
  return 'left';
}

function resolveTableNodeAtPos(
  doc: ProseNode,
  tablePos: number
): { tableNode: ProseNode; tablePos: number; tableStart: number } | null {
  if (tablePos < 0 || tablePos >= doc.content.size) {
    return null;
  }
  const node = doc.nodeAt(tablePos);
  if (!node || node.type.name !== 'table') {
    return null;
  }
  return {
    tableNode: node,
    tablePos,
    tableStart: tablePos + 1,
  };
}

function getColumnAlignment(
  tableNode: ProseNode,
  map: TableMap,
  colIndex: number,
  fallbackRowIndex = 0
): TableAlignment {
  const safeCol = Math.max(0, Math.min(colIndex, map.width - 1));
  const safeRow = Math.max(0, Math.min(fallbackRowIndex, map.height - 1));
  const headerRelPos = map.positionAt(0, safeCol, tableNode);
  const headerCell = tableNode.nodeAt(headerRelPos);
  if (headerCell) {
    return normalizeAlignment(headerCell.attrs.alignment);
  }
  const targetRelPos = map.positionAt(safeRow, safeCol, tableNode);
  const targetCell = tableNode.nodeAt(targetRelPos);
  return normalizeAlignment(targetCell?.attrs.alignment);
}

/** 指定座標（表位置と行・列インデックス）のテーブル文脈を解決する */
export function resolveTableContextAtCoords(
  state: EditorState,
  tablePos: number,
  rowIndex: number,
  colIndex: number
): TableCellContext | null {
  const found = resolveTableNodeAtPos(state.doc, tablePos);
  if (!found) {
    return null;
  }
  const map = TableMap.get(found.tableNode);
  if (map.height <= 0 || map.width <= 0) {
    return null;
  }
  const safeRow = Math.max(0, Math.min(rowIndex, map.height - 1));
  const safeCol = Math.max(0, Math.min(colIndex, map.width - 1));
  return {
    ...found,
    map,
    rowIndex: safeRow,
    colIndex: safeCol,
    rowCount: map.height,
    colCount: map.width,
    alignment: getColumnAlignment(found.tableNode, map, safeCol, safeRow),
  };
}

/** 現在のエディタ選択位置からテーブル文脈（表ノード・行列座標・揃え）を解決する */
export function resolveTableContextAtSelection(
  state: EditorState
): TableCellContext | null {
  if (state.selection instanceof CellSelection) {
    const $cell = state.selection.$headCell;
    let tablePos = -1;
    let tableNode: ProseNode | null = null;
    for (let d = $cell.depth; d > 0; d -= 1) {
      const node = $cell.node(d);
      if (node.type.name === 'table') {
        tablePos = $cell.before(d);
        tableNode = node;
        break;
      }
    }
    if (tableNode && tablePos >= 0) {
      const tableStart = tablePos + 1;
      const map = TableMap.get(tableNode);
      if (map.height > 0 && map.width > 0) {
        const rect = map.findCell($cell.pos - tableStart);
        return {
          tableNode,
          tablePos,
          tableStart,
          map,
          rowIndex: rect.top,
          colIndex: rect.left,
          rowCount: map.height,
          colCount: map.width,
          alignment: getColumnAlignment(tableNode, map, rect.left, rect.top),
        };
      }
    }
  }

  const anchors = [state.selection.$head, state.selection.$from];
  for (const $pos of anchors) {
    let tablePos = -1;
    let tableNode: ProseNode | null = null;
    let cellPos = -1;

    for (let d = $pos.depth; d > 0; d -= 1) {
      const node = $pos.node(d);
      const name = node.type.name;
      if (cellPos < 0 && (name === 'table_cell' || name === 'table_header')) {
        cellPos = $pos.before(d);
      }
      if (name === 'table') {
        tablePos = $pos.before(d);
        tableNode = node;
        break;
      }
    }

    if (tableNode && tablePos >= 0 && cellPos >= 0) {
      const tableStart = tablePos + 1;
      const map = TableMap.get(tableNode);
      if (map.height <= 0 || map.width <= 0) {
        return null;
      }
      const rect = map.findCell(cellPos - tableStart);
      return {
        tableNode,
        tablePos,
        tableStart,
        map,
        rowIndex: rect.top,
        colIndex: rect.left,
        rowCount: map.height,
        colCount: map.width,
        alignment: getColumnAlignment(tableNode, map, rect.left, rect.top),
      };
    }
  }
  return null;
}

/** 指定した行列セル内の段落先頭または末尾へカーソルを移動する */
export function focusTableCell(
  view: EditorView,
  tablePos: number,
  rowIndex: number,
  colIndex: number,
  edge: 'start' | 'end' = 'end'
): boolean {
  const found = resolveTableNodeAtPos(view.state.doc, tablePos);
  if (!found) {
    return false;
  }
  const map = TableMap.get(found.tableNode);
  if (map.height <= 0 || map.width <= 0) {
    return false;
  }

  const safeRow = Math.max(0, Math.min(rowIndex, map.height - 1));
  const safeCol = Math.max(0, Math.min(colIndex, map.width - 1));
  const cellRelPos = map.positionAt(safeRow, safeCol, found.tableNode);
  const cellNode = found.tableNode.nodeAt(cellRelPos);
  if (!cellNode) {
    return false;
  }

  const cellStart = found.tableStart + cellRelPos;
  const firstParagraph = cellNode.firstChild;
  let selection: Selection | null = null;

  if (firstParagraph && firstParagraph.isTextblock) {
    const innerStart = cellStart + 2;
    const innerEnd = innerStart + firstParagraph.content.size;
    const targetOffset = edge === 'start' ? innerStart : innerEnd;
    selection = TextSelection.create(view.state.doc, targetOffset);
  } else {
    const fallbackPos =
      edge === 'start'
        ? Math.min(cellStart + 1, found.tableStart + found.tableNode.content.size)
        : Math.max(cellStart + 1, cellStart + cellNode.nodeSize - 1);
    selection = Selection.near(
      view.state.doc.resolve(fallbackPos),
      edge === 'start' ? 1 : -1
    );
  }

  if (!selection) {
    return false;
  }
  view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
  return true;
}

/** テーブルセル内に hardbreak ノード（Markdown出力時は <br>）を挿入する */
export function insertCellHardBreak(ctx: Ctx, view: EditorView): boolean {
  const tableCtx = resolveTableContextAtSelection(view.state);
  if (!tableCtx) {
    return false;
  }
  if (!(view.state.selection instanceof TextSelection)) {
    focusTableCell(view, tableCtx.tablePos, tableCtx.rowIndex, tableCtx.colIndex, 'end');
  }
  const { selection, tr } = view.state;
  if (!(selection instanceof TextSelection)) {
    return false;
  }
  const hardbreakNode = hardbreakSchema.type(ctx).create();
  view.dispatch(
    tr.replaceSelectionWith(hardbreakNode, false).scrollIntoView()
  );
  return true;
}

/** 末尾の hardbreak を削除せず保持したままテーブルセル内容を Markdown AST へ出力する */
export function serializeTableCellContentPreservingBreaks(
  state: {
    openNode: (type: string) => void;
    next: (content: ProseNode['content']) => void;
    closeNode: () => void;
  },
  node: ProseNode
): void {
  state.openNode('tableCell');
  const paragraph = node.content.firstChild;
  if (node.childCount === 1 && paragraph?.type.name === 'paragraph') {
    state.next(paragraph.content);
  } else {
    state.next(node.content);
  }
  state.closeNode();
}

/** ドキュメント末尾が表のとき、既存の選択位置を保ったまま直後に空段落を1つ追加する */
export function ensureParagraphAfterTrailingTable(
  ctx: Ctx,
  view: EditorView
): boolean {
  const { doc, selection } = view.state;
  if (doc.lastChild?.type.name !== 'table') {
    return false;
  }
  const paragraph = paragraphSchema.type(ctx).createAndFill();
  if (!paragraph) {
    return false;
  }
  const tr = view.state.tr.insert(doc.content.size, paragraph);
  tr.setSelection(selection.map(tr.doc, tr.mapping));
  view.dispatch(tr);
  return true;
}

function buildAlignedDataRow(
  ctx: Ctx,
  tableNode: ProseNode,
  map: TableMap
): ProseNode | null {
  const cellType = tableCellSchema.type(ctx);
  const rowType = tableRowSchema.type(ctx);
  const cells: ProseNode[] = [];
  for (let col = 0; col < map.width; col += 1) {
    const alignment = getColumnAlignment(tableNode, map, col, 0);
    const cell = cellType.createAndFill({ alignment });
    if (!cell) {
      return null;
    }
    cells.push(cell);
  }
  return rowType.create(null, cells);
}

function getRowOffsetInTable(tableNode: ProseNode, rowIndex: number): number {
  let offset = 0;
  const limit = Math.max(0, Math.min(rowIndex, tableNode.childCount));
  for (let i = 0; i < limit; i += 1) {
    offset += tableNode.child(i).nodeSize;
  }
  return offset;
}

/** 指定行の上または下へ新しいデータ行を挿入してフォーカスを移す */
export function insertTableRowAt(
  ctx: Ctx,
  view: EditorView,
  tablePos: number,
  targetRowIndex: number,
  position: 'before' | 'after',
  focusColIndex = 0
): boolean {
  const tableCtx = resolveTableContextAtCoords(
    view.state,
    tablePos,
    targetRowIndex,
    focusColIndex
  );
  if (!tableCtx) {
    return false;
  }
  if (position === 'before' && tableCtx.rowIndex === 0) {
    return false;
  }

  const newRow = buildAlignedDataRow(ctx, tableCtx.tableNode, tableCtx.map);
  if (!newRow) {
    return false;
  }

  const insertAtRow =
    position === 'before' ? tableCtx.rowIndex : tableCtx.rowIndex + 1;
  const insertPos =
    tableCtx.tableStart + getRowOffsetInTable(tableCtx.tableNode, insertAtRow);

  view.dispatch(view.state.tr.insert(insertPos, newRow).scrollIntoView());
  return focusTableCell(view, tablePos, insertAtRow, focusColIndex, 'end');
}

/** 指定データ行を複製して直下へ挿入する */
export function duplicateTableRowAt(
  view: EditorView,
  tablePos: number,
  targetRowIndex: number
): boolean {
  const tableCtx = resolveTableContextAtCoords(view.state, tablePos, targetRowIndex, 0);
  if (!tableCtx || tableCtx.rowIndex === 0) {
    return false;
  }
  const sourceRow = tableCtx.tableNode.child(tableCtx.rowIndex);
  const clonedRow = sourceRow.type.create(sourceRow.attrs, sourceRow.content);
  const insertPos =
    tableCtx.tableStart +
    getRowOffsetInTable(tableCtx.tableNode, tableCtx.rowIndex + 1);

  view.dispatch(view.state.tr.insert(insertPos, clonedRow).scrollIntoView());
  return focusTableCell(view, tablePos, tableCtx.rowIndex + 1, 0, 'end');
}

/** 指定データ行を削除する（ヘッダー行と最後のデータ1行は削除しない） */
export function deleteTableRowAt(
  view: EditorView,
  tablePos: number,
  targetRowIndex: number
): boolean {
  const tableCtx = resolveTableContextAtCoords(view.state, tablePos, targetRowIndex, 0);
  if (!tableCtx || tableCtx.rowIndex === 0 || tableCtx.rowCount <= 2) {
    return false;
  }

  const rowStart =
    tableCtx.tableStart + getRowOffsetInTable(tableCtx.tableNode, tableCtx.rowIndex);
  const rowNode = tableCtx.tableNode.child(tableCtx.rowIndex);
  const rowEnd = rowStart + rowNode.nodeSize;

  view.dispatch(view.state.tr.delete(rowStart, rowEnd).scrollIntoView());
  const nextRow = Math.min(tableCtx.rowIndex, tableCtx.rowCount - 2);
  return focusTableCell(view, tablePos, nextRow, 0, 'end');
}

/** 指定列の左または右へ新しい列を挿入してフォーカスを移す */
export function insertTableColumnAt(
  view: EditorView,
  tablePos: number,
  targetColIndex: number,
  position: 'before' | 'after',
  rowIndex = 0
): boolean {
  const tableCtx = resolveTableContextAtCoords(
    view.state,
    tablePos,
    rowIndex,
    targetColIndex
  );
  if (!tableCtx) {
    return false;
  }
  if (!focusTableCell(view, tablePos, tableCtx.rowIndex, tableCtx.colIndex, 'end')) {
    return false;
  }

  const command = position === 'before' ? addColumnBefore : addColumnAfter;
  if (!command(view.state, view.dispatch)) {
    return false;
  }

  const nextColIndex =
    position === 'before' ? tableCtx.colIndex : tableCtx.colIndex + 1;
  return focusTableCell(view, tablePos, tableCtx.rowIndex, nextColIndex, 'end');
}

/** 指定列を削除する（最後の1列は削除しない） */
export function deleteTableColumnAt(
  view: EditorView,
  tablePos: number,
  targetColIndex: number,
  rowIndex = 0
): boolean {
  const tableCtx = resolveTableContextAtCoords(
    view.state,
    tablePos,
    rowIndex,
    targetColIndex
  );
  if (!tableCtx || tableCtx.colCount <= 1) {
    return false;
  }
  if (!focusTableCell(view, tablePos, tableCtx.rowIndex, tableCtx.colIndex, 'end')) {
    return false;
  }

  if (!deleteColumn(view.state, view.dispatch)) {
    return false;
  }

  const nextColIndex = Math.min(tableCtx.colIndex, tableCtx.colCount - 2);
  return focusTableCell(view, tablePos, tableCtx.rowIndex, nextColIndex, 'end');
}

/** 指定列の全セルの文字揃え（left / center / right）を更新する */
export function setTableColumnAlignmentAt(
  view: EditorView,
  tablePos: number,
  targetColIndex: number,
  alignment: TableAlignment
): boolean {
  const tableCtx = resolveTableContextAtCoords(view.state, tablePos, 0, targetColIndex);
  if (!tableCtx) {
    return false;
  }

  const { tableNode, tableStart, map, colIndex } = tableCtx;
  const tr = view.state.tr;
  const visitedRelPos = new Set<number>();
  let updated = false;

  for (let row = 0; row < map.height; row += 1) {
    const cellRelPos = map.positionAt(row, colIndex, tableNode);
    if (visitedRelPos.has(cellRelPos)) {
      continue;
    }
    visitedRelPos.add(cellRelPos);
    const cellNode = tableNode.nodeAt(cellRelPos);
    if (!cellNode) {
      continue;
    }
    if (normalizeAlignment(cellNode.attrs.alignment) === alignment) {
      continue;
    }
    tr.setNodeMarkup(tableStart + cellRelPos, undefined, {
      ...cellNode.attrs,
      alignment,
    });
    updated = true;
  }

  if (updated) {
    view.dispatch(tr.scrollIntoView());
  }
  return true;
}

/** 表の直後に新しい空段落を挿入してフォーカスを移す */
export function insertParagraphAfterTableAt(
  ctx: Ctx,
  view: EditorView,
  tablePos: number
): boolean {
  const found = resolveTableNodeAtPos(view.state.doc, tablePos);
  if (!found) {
    return false;
  }
  const paragraph = paragraphSchema.type(ctx).createAndFill();
  if (!paragraph) {
    return false;
  }
  const tableEnd = found.tablePos + found.tableNode.nodeSize;
  const tr = view.state.tr.insert(tableEnd, paragraph);
  const sel = Selection.near(tr.doc.resolve(tableEnd + 1), 1);
  if (sel) {
    tr.setSelection(sel);
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** 表全体を削除する（ドキュメントが空になる場合は空段落を残す） */
export function deleteTableAt(
  ctx: Ctx,
  view: EditorView,
  tablePos: number
): boolean {
  const found = resolveTableNodeAtPos(view.state.doc, tablePos);
  if (!found) {
    return false;
  }
  const tableEnd = found.tablePos + found.tableNode.nodeSize;
  let tr = view.state.tr.delete(found.tablePos, tableEnd);
  if (tr.doc.childCount === 0) {
    const fallbackParagraph = paragraphSchema.type(ctx).createAndFill();
    if (fallbackParagraph) {
      tr = tr.insert(0, fallbackParagraph);
    }
  }
  const safeTargetPos = Math.min(found.tablePos + 1, tr.doc.content.size);
  const sel = Selection.near(tr.doc.resolve(safeTargetPos), 1);
  if (sel) {
    tr = tr.setSelection(sel);
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Tab / Shift+Tab によるセル間の左右移動（最右下Tab時は末尾に1行追加） */
export function moveTableCellHorizontal(
  ctx: Ctx,
  view: EditorView,
  direction: 1 | -1
): boolean {
  const current = resolveTableContextAtSelection(view.state);
  if (!current) {
    return false;
  }

  if (direction === 1) {
    if (current.colIndex + 1 < current.colCount) {
      return focusTableCell(
        view,
        current.tablePos,
        current.rowIndex,
        current.colIndex + 1,
        'end'
      );
    }
    if (current.rowIndex + 1 < current.rowCount) {
      return focusTableCell(view, current.tablePos, current.rowIndex + 1, 0, 'end');
    }
    return insertTableRowAt(ctx, view, current.tablePos, current.rowIndex, 'after', 0);
  }

  if (current.colIndex > 0) {
    return focusTableCell(
      view,
      current.tablePos,
      current.rowIndex,
      current.colIndex - 1,
      'end'
    );
  }
  if (current.rowIndex > 0) {
    return focusTableCell(
      view,
      current.tablePos,
      current.rowIndex - 1,
      current.colCount - 1,
      'end'
    );
  }
  return true;
}

/** Enter による次行の先頭列への移動（最終行Enter時は末尾に1行追加して先頭列へ移動） */
export function moveTableCellVertical(
  ctx: Ctx,
  view: EditorView,
  direction: 1 | -1
): boolean {
  const current = resolveTableContextAtSelection(view.state);
  if (!current) {
    return false;
  }

  if (direction === 1) {
    if (current.rowIndex + 1 < current.rowCount) {
      return focusTableCell(
        view,
        current.tablePos,
        current.rowIndex + 1,
        0,
        'end'
      );
    }
    return insertTableRowAt(
      ctx,
      view,
      current.tablePos,
      current.rowIndex,
      'after',
      0
    );
  }

  if (current.rowIndex > 0) {
    return focusTableCell(
      view,
      current.tablePos,
      current.rowIndex - 1,
      current.colIndex,
      'end'
    );
  }
  return true;
}
