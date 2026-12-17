import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteRectangularSelection,
  extractRectangularText,
  getLineVisualColumn,
  getRectangularSelectionMetrics,
  normalizeRectSelection,
  offsetToRectCell,
  replaceRectangularSelection,
  resolveLineCharSpan,
} from './rectangularSelection.ts';

test('normalizeRectSelection orders reversed anchor and focus coordinates', () => {
  const norm = normalizeRectSelection({
    anchor: { line: 4, col: 8 },
    focus: { line: 1, col: 2 },
  });
  assert.deepEqual(norm, {
    startLine: 1,
    endLine: 4,
    startCol: 2,
    endCol: 8,
  });
});

test('extractRectangularText extracts columns across ASCII, short lines, CRLF, CJK, and tabs', () => {
  const ascii = ['abcdef', '12', 'ghijkl'].join('\r\n');
  const extracted = extractRectangularText(
    ascii,
    { anchor: { line: 0, col: 1 }, focus: { line: 2, col: 4 } },
    2
  );
  assert.equal(extracted, 'bcd\n2\nhij');

  const cjkAndTabs = ['あいう', '\tabcd', 'x\tyz'].join('\n');
  assert.equal(getLineVisualColumn('あいう', 2, 2), 4);
  assert.equal(getLineVisualColumn('\tab', 1, 4), 4);
  assert.equal(
    extractRectangularText(
      cjkAndTabs,
      { anchor: { line: 0, col: 2 }, focus: { line: 2, col: 4 } },
      2
    ),
    'い\nab\nyz'
  );
});

test('resolveLineCharSpan handles surrogate-pair emoji safely without splitting UTF-16 code units', () => {
  const line = 'a😀b';
  const span = resolveLineCharSpan(line, 1, 3, 2);
  assert.equal(span.text, '😀');
  assert.equal(span.startChar, 1);
  assert.equal(span.endChar, 3);
});

test('deleteRectangularSelection deletes selected columns and handles zero-width backward/forward caret', () => {
  const doc = ['alpha', 'bravo', 'charlie'].join('\n');
  const deletedBox = deleteRectangularSelection(
    doc,
    { anchor: { line: 0, col: 1 }, focus: { line: 2, col: 3 } },
    2
  );
  assert.equal(deletedBox.nextValue, ['aha', 'bvo', 'crlie'].join('\n'));
  assert.deepEqual(deletedBox.nextSelection, {
    anchor: { line: 0, col: 1 },
    focus: { line: 2, col: 1 },
  });

  const backspaced = deleteRectangularSelection(
    deletedBox.nextValue,
    deletedBox.nextSelection,
    2,
    'backward'
  );
  assert.equal(backspaced.nextValue, ['ha', 'vo', 'rlie'].join('\n'));
  assert.deepEqual(backspaced.nextSelection, {
    anchor: { line: 0, col: 0 },
    focus: { line: 2, col: 0 },
  });

  const deletedForward = deleteRectangularSelection(
    backspaced.nextValue,
    backspaced.nextSelection,
    2,
    'forward'
  );
  assert.equal(deletedForward.nextValue, ['a', 'o', 'lie'].join('\n'));
});

test('replaceRectangularSelection inserts single-line and multi-line pasted blocks with short-line padding', () => {
  const doc = ['row1', 'r', 'row3'].join('\n');
  const single = replaceRectangularSelection(
    doc,
    { anchor: { line: 0, col: 4 }, focus: { line: 2, col: 4 } },
    '!',
    2
  );
  assert.equal(single.nextValue, ['row1!', 'r   !', 'row3!'].join('\n'));

  const multi = replaceRectangularSelection(
    ['1111', '2222', '3333'].join('\n'),
    { anchor: { line: 0, col: 1 }, focus: { line: 1, col: 3 } },
    ['AA', 'BB', 'CC'].join('\n'),
    2
  );
  assert.equal(multi.nextValue, ['1AA1', '2BB2', '3CC3'].join('\n'));
});

test('offsetToRectCell and getRectangularSelectionMetrics calculate accurate cell positions', () => {
  const text = 'abc\n\tde\nあいう';
  assert.deepEqual(offsetToRectCell(text, 6, 4), { line: 1, col: 5 });
  assert.deepEqual(offsetToRectCell(text, 10, 4), { line: 2, col: 4 });
  assert.deepEqual(
    getRectangularSelectionMetrics({
      anchor: { line: 0, col: 1 },
      focus: { line: 2, col: 5 },
    }),
    { rows: 3, cols: 4, hasArea: true }
  );
});
