import { describe, expect, it } from 'vitest';
import { compileBlocks, getBlockLabels } from './builder';
import { explainRegex } from './explainer';
import { getPresets, PRESETS } from './presets';
import { evaluateRegex, runRegexSafe } from './tester';
import type { BuilderBlock } from './types';

describe('regex tools ported from regEx', () => {
  it('compiles builder blocks with escaping, quantifiers, groups, and lookarounds', () => {
    const blocks: BuilderBlock[] = [
      { id: '1', kind: 'anchor_start', value: '', quantifier: '1' },
      { id: '2', kind: 'literal', value: 'v1.', quantifier: '1' },
      { id: '3', kind: 'digit', value: '', quantifier: '1+', lazy: true },
      { id: '4', kind: 'capture_group', value: '[a-z]+', groupName: 'tag', quantifier: '1' },
      { id: '5', kind: 'or_choices', value: 'md, txt', quantifier: '1' },
      { id: '6', kind: 'lookahead_pos', value: '$', quantifier: '1' },
    ];
    expect(compileBlocks(blocks)).toBe(
      '^v1\\.\\d+?(?<tag>[a-z]+)(?:md|txt)(?=$)'
    );
  });

  it('explains patterns in Japanese and warns about pitfalls including ReDoS and greedy dot-star', () => {
    const greedy = explainRegex('^a.*b|c$', 'gm');
    expect(greedy.valid).toBe(true);
    expect(greedy.nodes.length).toBeGreaterThan(0);
    expect(greedy.pitfalls.some((p) => p.title.includes('貪欲マッチ'))).toBe(true);
    expect(greedy.pitfalls.some((p) => p.title.includes('アンカー'))).toBe(true);

    const redos = explainRegex('(a+)+', 'g');
    expect(redos.valid).toBe(true);
    expect(redos.pitfalls.some((p) => p.title.includes('ReDoS'))).toBe(true);

    const dotWarn = explainRegex('file.md', 'g');
    expect(dotWarn.pitfalls.some((p) => p.title.includes('ドット'))).toBe(true);

    const invalid = explainRegex('(', 'g');
    expect(invalid.valid).toBe(false);
    expect(invalid.error).toBeTruthy();
  });

  it('evaluates presets and test cases safely', async () => {
    const headingPreset = PRESETS.find((p) => p.id === 'markdown-heading');
    expect(headingPreset).toBeDefined();

    const pattern = compileBlocks(
      headingPreset!.blocks.map((b, i) => ({ ...b, id: String(i) }))
    );
    const syncEval = evaluateRegex(
      pattern,
      headingPreset!.flags,
      headingPreset!.sampleText,
      headingPreset!.matchCases,
      headingPreset!.excludeCases
    );
    expect(syncEval.valid).toBe(true);
    expect(syncEval.matches.length).toBe(2);
    expect(syncEval.matchCaseResults.every((r) => r.passed)).toBe(true);
    expect(syncEval.excludeCaseResults.every((r) => r.passed)).toBe(true);

    const safeEval = await runRegexSafe(
      pattern,
      headingPreset!.flags,
      headingPreset!.sampleText,
      headingPreset!.matchCases,
      headingPreset!.excludeCases
    );
    expect(safeEval.valid).toBe(true);
    expect(safeEval.matches.length).toBe(2);
  });

  it('explains patterns, detects pitfalls, and runs all presets cleanly in English', () => {
    const greedyEn = explainRegex('^a.*b|c$', 'gm', 'en');
    expect(greedyEn.valid).toBe(true);
    expect(greedyEn.summary).toContain('Active flags:');
    expect(greedyEn.nodes.some((n) => n.label.includes('Start anchor'))).toBe(true);
    expect(greedyEn.pitfalls.some((p) => p.title.includes('Greedy'))).toBe(true);
    expect(greedyEn.pitfalls.some((p) => p.title.includes('Anchor'))).toBe(true);

    const redosEn = explainRegex('(a+)+', 'g', 'en');
    expect(redosEn.pitfalls.some((p) => p.title.includes('ReDoS'))).toBe(true);

    const dotEn = explainRegex('file.md', 'g', 'en');
    expect(dotEn.pitfalls.some((p) => p.title.includes('dot (.)'))).toBe(true);

    const invalidEn = explainRegex('(', 'g', 'en');
    expect(invalidEn.valid).toBe(false);
    expect(invalidEn.summary).toContain('syntax error');

    expect(getBlockLabels('en').capture_group).toBe('Capture Group');

    for (const preset of getPresets('en')) {
      const pattern = compileBlocks(
        preset.blocks.map((b, i) => ({ ...b, id: String(i) }))
      );
      const res = evaluateRegex(
        pattern,
        preset.flags,
        preset.sampleText,
        preset.matchCases,
        preset.excludeCases
      );
      expect(res.valid).toBe(true);
      expect(res.matches.length).toBeGreaterThan(0);
      expect(res.matchCaseResults.every((r) => r.passed)).toBe(true);
      expect(res.excludeCaseResults.every((r) => r.passed)).toBe(true);
    }
  });
});
