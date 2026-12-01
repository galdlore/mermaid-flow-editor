import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScrollAnchors,
  computeLineVisualTops,
  estimateLineDisplayColumns,
  interpolateScrollPosition,
} from './splitScrollSync.ts';

test('estimateLineDisplayColumns counts ASCII, tabs, and wide CJK characters properly', () => {
  assert.equal(estimateLineDisplayColumns('abc', 4), 3);
  assert.equal(estimateLineDisplayColumns('\tabc', 4), 7);
  assert.equal(estimateLineDisplayColumns('日本語a', 2), 7);
});

test('computeLineVisualTops accounts for wrapped lines and calibrates to actual height', () => {
  const shortLine = 'hi';
  const longLine = 'a'.repeat(120);
  const tailLine = 'end';
  const md = `${shortLine}\n${longLine}\n${tailLine}`;

  // contentWidth=160, fontSize=14 -> colsPerLine = floor(160 / (14 * 0.56)) = 20
  // line 1: 1 visual row, line 2: 6 visual rows, line 3: 1 visual row -> total 8 rows
  const tops = computeLineVisualTops(md, 160, 14, 160, 2);
  assert.equal(tops.length, 3);
  assert.equal(tops[0], 0);
  assert.equal(tops[1], 20);
  assert.equal(tops[2], 140);

  // Zero content width falls back to 1 visual row per logical line
  const flatTops = computeLineVisualTops(md, 0, 14, 90, 2);
  assert.deepEqual(flatTops, [0, 30, 60]);
});

test('buildScrollAnchors preserves non-linear height regions and prunes out-of-order entries', () => {
  const raw = [
    { leftY: 100, rightY: 120 },
    // Tall Mermaid diagram between left 100..220 stretches right 120..920
    { leftY: 220, rightY: 920 },
    // Duplicate same leftY should be skipped
    { leftY: 220, rightY: 930 },
    // Out-of-order element (e.g. footnote reference target) should be ignored
    { leftY: 300, rightY: 850 },
    { leftY: 350, rightY: 1020 },
  ];

  const anchors = buildScrollAnchors(raw, 500, 1200);
  assert.deepEqual(anchors, [
    { leftY: 0, rightY: 0 },
    { leftY: 100, rightY: 120 },
    { leftY: 220, rightY: 920 },
    { leftY: 350, rightY: 1020 },
    { leftY: 500, rightY: 1200 },
  ]);

  assert.deepEqual(buildScrollAnchors(raw, 0, 500), [{ leftY: 0, rightY: 0 }]);
});

test('interpolateScrollPosition maps piecewise linearly in both directions and clamps boundaries', () => {
  const anchors = [
    { leftY: 0, rightY: 0 },
    { leftY: 100, rightY: 120 },
    { leftY: 220, rightY: 920 },
    { leftY: 500, rightY: 1200 },
  ];

  // Midpoint inside stretched Mermaid section: left=160 -> right=520 (naive % would be 384)
  assert.equal(interpolateScrollPosition(160, anchors, 'leftToRight'), 520);
  // Inverse mapping restores exact left position
  assert.equal(interpolateScrollPosition(520, anchors, 'rightToLeft'), 160);

  // Midpoint in trailing section: left=360 -> right=1060
  assert.equal(interpolateScrollPosition(360, anchors, 'leftToRight'), 1060);
  assert.equal(interpolateScrollPosition(1060, anchors, 'rightToLeft'), 360);

  // Clamping out-of-range inputs
  assert.equal(interpolateScrollPosition(-10, anchors, 'leftToRight'), 0);
  assert.equal(interpolateScrollPosition(999, anchors, 'leftToRight'), 1200);
  assert.equal(interpolateScrollPosition(50, [{ leftY: 0, rightY: 0 }], 'leftToRight'), 0);
});
