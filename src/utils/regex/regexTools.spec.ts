import { describe, expect, it } from 'vitest';
import { compileBlocks } from './builder';
import { explainRegex } from './explainer';
import { PRESETS } from './presets';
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
});
