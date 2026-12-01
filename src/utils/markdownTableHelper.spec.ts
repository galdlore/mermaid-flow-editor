import { describe, expect, it } from 'vitest';
import {
  detectMarkdownTableAtCursor,
  formatMarkdownTable,
  insertMarkdownTableColAfter,
  insertMarkdownTableRowAfter,
  moveMarkdownTableCell,
  setMarkdownTableColumnAlignment,
} from './markdownTableHelper';

const SAMPLE_MD = [
  '# Title',
  '',
  '| Name | Score |',
  '| --- | --- |',
  '| Alice | 100 |',
  '',
  'End',
].join('\n');

describe('markdownTableHelper', () => {
  it('detects table context at cursor and ignores tables inside fenced code blocks', () => {
    const alicePos = SAMPLE_MD.indexOf('Alice');
    const ctx = detectMarkdownTableAtCursor(SAMPLE_MD, alicePos);
    expect(ctx).not.toBeNull();
    expect(ctx?.rowIndex).toBe(2);
    expect(ctx?.colIndex).toBe(0);
    expect(ctx?.colCount).toBe(2);

    const fenced = ['```markdown', '| A | B |', '| --- | --- |', '| 1 | 2 |', '```'].join('\n');
    expect(detectMarkdownTableAtCursor(fenced, fenced.indexOf('1'))).toBeNull();
    expect(detectMarkdownTableAtCursor(SAMPLE_MD, SAMPLE_MD.indexOf('End'))).toBeNull();
  });

  it('sets column alignment, inserts rows and columns, formats padding, and moves cells on Tab', () => {
    const scorePos = SAMPLE_MD.indexOf('Score');
    const ctx = detectMarkdownTableAtCursor(SAMPLE_MD, scorePos)!;

    const aligned = setMarkdownTableColumnAlignment(SAMPLE_MD, ctx, 'right');
    expect(aligned.nextValue).toContain('| --- | ---: |');

    const ctxAfterAlign = detectMarkdownTableAtCursor(aligned.nextValue, aligned.nextValue.indexOf('Alice'))!;
    const addedRow = insertMarkdownTableRowAfter(aligned.nextValue, ctxAfterAlign);
    expect(addedRow.nextValue).toContain('| Alice | 100 |\n|  |  |');

    const addedCol = insertMarkdownTableColAfter(SAMPLE_MD, ctx);
    expect(addedCol.nextValue).toContain('| Name | Score |  |');
    expect(addedCol.nextValue).toContain('| --- | --- | --- |');

    const unformatted = '| A | LongHeader |\n| --- | :--- |\n| 12345 | x |';
    const fmtCtx = detectMarkdownTableAtCursor(unformatted, 2)!;
    const formatted = formatMarkdownTable(unformatted, fmtCtx);
    expect(formatted.nextValue).toBe(
      '| A     | LongHeader |\n| ----- | :--------- |\n| 12345 | x          |'
    );

    const navCtx = detectMarkdownTableAtCursor(SAMPLE_MD, SAMPLE_MD.indexOf('Name'))!;
    const nextCell = moveMarkdownTableCell(SAMPLE_MD, navCtx, 1)!;
    expect(SAMPLE_MD.slice(nextCell.nextStart, nextCell.nextEnd)).toBe('Score');

    const navFromScore = detectMarkdownTableAtCursor(SAMPLE_MD, SAMPLE_MD.indexOf('Score'))!;
    const bodyCell = moveMarkdownTableCell(SAMPLE_MD, navFromScore, 1)!;
    expect(SAMPLE_MD.slice(bodyCell.nextStart, bodyCell.nextEnd)).toBe('Alice');
  });
});
