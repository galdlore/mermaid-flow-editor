import test from 'node:test';
import assert from 'node:assert/strict';
import {
  remarkTableCellBr,
  tableCellBreakRemarkHandler,
} from './remarkTableCellBr.ts';

interface TestMdastNode {
  type: string;
  value?: string;
  children?: TestMdastNode[];
}

test('remarkTableCellBr converts <br> HTML nodes inside tableCell including nested phrasing nodes', () => {
  const tree: TestMdastNode = {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        children: [
          { type: 'text', value: 'outside ' },
          { type: 'html', value: '<br>' },
          { type: 'html', value: '<script>alert(1)</script>' },
        ],
      },
      {
        type: 'table',
        children: [
          {
            type: 'tableRow',
            children: [
              {
                type: 'tableCell',
                children: [
                  { type: 'text', value: 'line1' },
                  { type: 'html', value: '<br>' },
                  { type: 'text', value: 'line2' },
                  { type: 'html', value: '<BR />' },
                  {
                    type: 'strong',
                    children: [
                      { type: 'text', value: 'bold1' },
                      { type: 'html', value: '<br/>' },
                      { type: 'text', value: 'bold2' },
                    ],
                  },
                ],
              },
              {
                type: 'tableCell',
                children: [{ type: 'html', value: '<span>keep</span>' }],
              },
            ],
          },
        ],
      },
    ],
  };

  remarkTableCellBr()(tree);

  const paragraph = tree.children?.[0];
  assert.equal(paragraph?.children?.[1].type, 'html');
  assert.equal(paragraph?.children?.[2].type, 'html');

  const firstCell = tree.children?.[1].children?.[0].children?.[0];
  assert.equal(firstCell?.children?.[1].type, 'break');
  assert.equal(firstCell?.children?.[3].type, 'break');
  const strongChild = firstCell?.children?.[4];
  assert.equal(strongChild?.children?.[1].type, 'break');

  const secondCell = tree.children?.[1].children?.[0].children?.[1];
  assert.equal(secondCell?.children?.[0].type, 'html');
});

test('tableCellBreakRemarkHandler emits <br> inside tableCell and standard breaks outside', () => {
  assert.equal(
    tableCellBreakRemarkHandler(null, null, { stack: ['root', 'table', 'tableRow', 'tableCell'] }, { before: 'a' }),
    '<br>'
  );
  assert.equal(
    tableCellBreakRemarkHandler(null, null, { stack: ['root', 'heading'] }, { before: 'a' }),
    ' '
  );
  assert.equal(
    tableCellBreakRemarkHandler(null, null, { stack: ['root', 'heading'] }, { before: 'a ' }),
    ''
  );
  assert.equal(
    tableCellBreakRemarkHandler(null, null, { stack: ['root', 'paragraph'] }, { before: 'a' }),
    '\\\n'
  );
});
