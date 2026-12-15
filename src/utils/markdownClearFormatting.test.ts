import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBlockPrefixToggleEdit,
  computeClearFormattingEdit,
} from './markdownClearFormatting.ts';

test('computeClearFormattingEdit removes heading, list, task, and quote block prefixes on current line', () => {
  const h = computeClearFormattingEdit('## Title', 5, 5);
  assert.equal(h.nextValue, 'Title');
  assert.equal(h.nextStart, 2);

  const ul = computeClearFormattingEdit('- item', 6, 6);
  assert.equal(ul.nextValue, 'item');
  assert.equal(ul.nextStart, 4);

  const ol = computeClearFormattingEdit('1. item', 7, 7);
  assert.equal(ol.nextValue, 'item');

  const task = computeClearFormattingEdit('- [x] task', 10, 10);
  assert.equal(task.nextValue, 'task');

  const quote = computeClearFormattingEdit('> quote', 7, 7);
  assert.equal(quote.nextValue, 'quote');

  const nested = computeClearFormattingEdit('> - **bold**', 12, 12);
  assert.equal(nested.nextValue, 'bold');
  assert.equal(nested.nextStart, 4);
});

test('computeClearFormattingEdit strips inline marks inside selection without touching surrounding text', () => {
  const doc = 'prefix **bold** *italic* ~~strike~~ `code` [link](https://example.com) suffix';
  const start = 'prefix '.length;
  const end = doc.length - ' suffix'.length;
  const res = computeClearFormattingEdit(doc, start, end);
  assert.equal(res.nextValue, 'prefix bold italic strike code link suffix');
  assert.equal(
    res.nextValue.slice(res.nextStart, res.nextEnd),
    'bold italic strike code link'
  );
});

test('computeClearFormattingEdit strips block prefixes when selection starts at line start or spans lines', () => {
  const doc = '## Heading\n- **item**\n> quote';
  const res = computeClearFormattingEdit(doc, 0, doc.length);
  assert.equal(res.nextValue, 'Heading\nitem\nquote');
});

test('computeBlockPrefixToggleEdit replaces heading with ordered list, switches list types, toggles off same prefix, and inserts on empty line', () => {
  const hToOl = computeBlockPrefixToggleEdit('## Title', 8, 8, '1. ');
  assert.equal(hToOl.nextValue, '1. Title');
  assert.equal(hToOl.nextStart, 8);

  const ulToOl = computeBlockPrefixToggleEdit('  - item', 8, 8, '1. ');
  assert.equal(ulToOl.nextValue, '  1. item');

  const toggleOff = computeBlockPrefixToggleEdit('1. Title', 8, 8, '1. ');
  assert.equal(toggleOff.nextValue, 'Title');
  assert.equal(toggleOff.nextStart, 5);

  const emptyH4 = computeBlockPrefixToggleEdit('', 0, 0, '#### ');
  assert.equal(emptyH4.nextValue, '#### ');
  assert.equal(emptyH4.nextStart, 5);
});
