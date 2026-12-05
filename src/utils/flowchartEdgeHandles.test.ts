import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getFallbackNodeSize,
  resolveAutoEdgeHandles,
  type NodeBounds,
} from './flowchart/edgeHandles.ts';

function toBoundsMap(entries: Record<string, NodeBounds>): Map<string, NodeBounds> {
  return new Map(Object.entries(entries));
}

test('TD vertical layout connects bottom to top', () => {
  const bounds = toBoundsMap({
    a: { x: 180, y: 40, width: 150, height: 52 },
    b: { x: 180, y: 170, width: 150, height: 52 },
  });

  const handles = resolveAutoEdgeHandles(
    [{ id: 'e1', source: 'a', target: 'b' }],
    bounds,
    'TD'
  );

  assert.deepEqual(handles.get('e1'), {
    sourceHandle: 'bottom',
    targetHandle: 'top',
  });
});

test('TD diamond branches below connect bottom to top', () => {
  const bounds = toBoundsMap({
    decision: { x: 200, y: 140, width: 120, height: 120 },
    leftBranch: { x: 20, y: 340, width: 150, height: 52 },
    rightBranch: { x: 350, y: 340, width: 150, height: 52 },
  });

  const handles = resolveAutoEdgeHandles(
    [
      { id: 'e_left', source: 'decision', target: 'leftBranch' },
      { id: 'e_right', source: 'decision', target: 'rightBranch' },
    ],
    bounds,
    'TD'
  );

  assert.deepEqual(handles.get('e_left'), {
    sourceHandle: 'bottom',
    targetHandle: 'top',
  });
  assert.deepEqual(handles.get('e_right'), {
    sourceHandle: 'bottom',
    targetHandle: 'top',
  });
});

test('TD side-by-side nodes connect horizontally', () => {
  const bounds = toBoundsMap({
    left: { x: 40, y: 100, width: 150, height: 52 },
    right: { x: 280, y: 100, width: 150, height: 52 },
  });

  const handles = resolveAutoEdgeHandles(
    [
      { id: 'e_lr', source: 'left', target: 'right' },
      { id: 'e_rl', source: 'right', target: 'left' },
    ],
    bounds,
    'TD'
  );

  assert.deepEqual(handles.get('e_lr'), {
    sourceHandle: 'right',
    targetHandle: 'left',
  });
  assert.deepEqual(handles.get('e_rl'), {
    sourceHandle: 'bottom',
    targetHandle: 'bottom',
  });

  const singleRightToLeft = resolveAutoEdgeHandles(
    [{ id: 'e_single', source: 'right', target: 'left' }],
    bounds,
    'TD'
  );
  assert.deepEqual(singleRightToLeft.get('e_single'), {
    sourceHandle: 'left',
    targetHandle: 'right',
  });
});

test('LR diagonal swimlane layout connects right to left', () => {
  const bounds = toBoundsMap({
    node_1: { x: 140, y: 60, width: 150, height: 52 },
    node_2: { x: 340, y: 210, width: 120, height: 120 },
    node_3: { x: 540, y: 60, width: 150, height: 52 },
  });

  const handles = resolveAutoEdgeHandles(
    [
      { id: 'edge_1', source: 'node_1', target: 'node_2' },
      { id: 'edge_2', source: 'node_2', target: 'node_3' },
    ],
    bounds,
    'LR'
  );

  assert.deepEqual(handles.get('edge_1'), {
    sourceHandle: 'right',
    targetHandle: 'left',
  });
  assert.deepEqual(handles.get('edge_2'), {
    sourceHandle: 'right',
    targetHandle: 'left',
  });
});

test('LR stacked nodes with overlapping X connect vertically', () => {
  const bounds = toBoundsMap({
    upper: { x: 180, y: 40, width: 150, height: 52 },
    lower: { x: 180, y: 180, width: 150, height: 52 },
  });

  const handles = resolveAutoEdgeHandles(
    [{ id: 'e1', source: 'upper', target: 'lower' }],
    bounds,
    'LR'
  );

  assert.deepEqual(handles.get('e1'), {
    sourceHandle: 'bottom',
    targetHandle: 'top',
  });
});

test('BT and RL layouts pick handles aligned with flow direction', () => {
  const verticalBounds = toBoundsMap({
    bottomNode: { x: 180, y: 220, width: 150, height: 52 },
    topNode: { x: 180, y: 40, width: 150, height: 52 },
  });
  const btHandles = resolveAutoEdgeHandles(
    [{ id: 'e_bt', source: 'bottomNode', target: 'topNode' }],
    verticalBounds,
    'BT'
  );
  assert.deepEqual(btHandles.get('e_bt'), {
    sourceHandle: 'top',
    targetHandle: 'bottom',
  });

  const horizontalBounds = toBoundsMap({
    rightNode: { x: 320, y: 100, width: 150, height: 52 },
    leftNode: { x: 60, y: 100, width: 150, height: 52 },
  });
  const rlHandles = resolveAutoEdgeHandles(
    [{ id: 'e_rl', source: 'rightNode', target: 'leftNode' }],
    horizontalBounds,
    'RL'
  );
  assert.deepEqual(rlHandles.get('e_rl'), {
    sourceHandle: 'left',
    targetHandle: 'right',
  });
});

test('self-loop uses distinct adjacent handles', () => {
  const bounds = toBoundsMap({
    a: { x: 100, y: 100, width: 150, height: 52 },
  });

  const tdHandles = resolveAutoEdgeHandles(
    [{ id: 'e_td', source: 'a', target: 'a' }],
    bounds,
    'TD'
  );
  const lrHandles = resolveAutoEdgeHandles(
    [{ id: 'e_lr', source: 'a', target: 'a' }],
    bounds,
    'LR'
  );

  assert.deepEqual(tdHandles.get('e_td'), {
    sourceHandle: 'right',
    targetHandle: 'bottom',
  });
  assert.deepEqual(lrHandles.get('e_lr'), {
    sourceHandle: 'top',
    targetHandle: 'right',
  });
});

test('bidirectional edge pair offsets return edge to side handle', () => {
  const bounds = toBoundsMap({
    topNode: { x: 180, y: 40, width: 150, height: 52 },
    bottomNode: { x: 180, y: 200, width: 150, height: 52 },
  });

  const handles = resolveAutoEdgeHandles(
    [
      { id: 'forward', source: 'topNode', target: 'bottomNode' },
      { id: 'backward', source: 'bottomNode', target: 'topNode' },
    ],
    bounds,
    'TD'
  );

  assert.deepEqual(handles.get('forward'), {
    sourceHandle: 'bottom',
    targetHandle: 'top',
  });
  assert.deepEqual(handles.get('backward'), {
    sourceHandle: 'right',
    targetHandle: 'right',
  });
});

test('missing node bounds fall back to direction defaults', () => {
  const bounds = toBoundsMap({
    onlyA: { x: 100, y: 100, width: 150, height: 52 },
  });

  const tdHandles = resolveAutoEdgeHandles(
    [{ id: 'e_td', source: 'onlyA', target: 'missing' }],
    bounds,
    'TD'
  );
  const lrHandles = resolveAutoEdgeHandles(
    [{ id: 'e_lr', source: 'onlyA', target: 'missing' }],
    bounds,
    'LR'
  );

  assert.deepEqual(tdHandles.get('e_td'), {
    sourceHandle: 'bottom',
    targetHandle: 'top',
  });
  assert.deepEqual(lrHandles.get('e_lr'), {
    sourceHandle: 'right',
    targetHandle: 'left',
  });
  assert.deepEqual(getFallbackNodeSize('diamond'), { width: 120, height: 120 });
  assert.deepEqual(getFallbackNodeSize('rect'), { width: 150, height: 52 });
});
