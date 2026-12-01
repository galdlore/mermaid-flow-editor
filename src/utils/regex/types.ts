export type RegexLanguage = 'ja' | 'en';

export type CaseMatchMode = 'partial' | 'full';

export type QuantifierKind = '1' | '0+' | '1+' | '0-1' | 'exact' | 'range';

export type BlockKind =
  | 'anchor_start'
  | 'anchor_end'
  | 'word_boundary'
  | 'non_word_boundary'
  | 'literal'
  | 'alnum'
  | 'alnum_hyphen'
  | 'alpha'
  | 'digit'
  | 'whitespace'
  | 'any'
  | 'hiragana'
  | 'katakana'
  | 'custom_class'
  | 'or_choices'
  | 'capture_group'
  | 'lookahead_pos'
  | 'lookahead_neg'
  | 'lookbehind_pos'
  | 'lookbehind_neg'
  | 'raw';

export interface BuilderBlock {
  id: string;
  kind: BlockKind;
  value: string;
  negate?: boolean;
  groupName?: string;
  quantifier: QuantifierKind;
  min?: number;
  max?: number;
  lazy?: boolean;
}

export interface PresetDefinition {
  id: string;
  label: string;
  description: string;
  flags: string;
  blocks: Omit<BuilderBlock, 'id'>[];
  sampleText: string;
  matchCases: string[];
  excludeCases: string[];
}

export interface ExplainedNode {
  depth: number;
  raw: string;
  label: string;
  detail: string;
}

export interface Pitfall {
  severity: 'warn' | 'info';
  title: string;
  message: string;
}

export interface ExplainResult {
  valid: boolean;
  error?: string;
  summary: string;
  nodes: ExplainedNode[];
  pitfalls: Pitfall[];
  flavorNotes: string[];
}

export interface MatchSpan {
  index: number;
  length: number;
  text: string;
  groups: string[];
  namedGroups: Record<string, string>;
}

export interface CaseResult {
  input: string;
  expectedMatch: boolean;
  actualMatch: boolean;
  passed: boolean;
  matchedText: string;
  partialMatchedText?: string;
}

export interface TestEvaluation {
  valid: boolean;
  error?: string;
  timedOut?: boolean;
  cancelled?: boolean;
  truncated?: boolean;
  matches: MatchSpan[];
  matchCaseResults: CaseResult[];
  excludeCaseResults: CaseResult[];
}
