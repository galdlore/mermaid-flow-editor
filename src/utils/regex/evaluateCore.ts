import type { CaseMatchMode, CaseResult, MatchSpan, TestEvaluation } from './types';

export function sanitizeFlags(flags: string): string {
  const allowed = ['d', 'g', 'i', 'm', 's', 'u', 'v', 'y'];
  const seen = new Set<string>();
  for (const ch of flags) {
    if (allowed.includes(ch)) {
      seen.add(ch);
    }
  }
  return allowed.filter((f) => seen.has(f)).join('');
}

export function evaluateRegexCore(
  pattern: string,
  flags: string,
  sampleText: string,
  matchCases: string[],
  excludeCases: string[],
  maxMatches: number,
  caseMatchMode: CaseMatchMode = 'partial'
): TestEvaluation {
  if (pattern === '') {
    return {
      valid: true,
      matches: [],
      matchCaseResults: [],
      excludeCaseResults: [],
    };
  }

  const cleanFlags = sanitizeFlags(flags);

  let sampleRegex: RegExp;
  let partialCaseRegex: RegExp;
  let fullCaseRegex: RegExp | null = null;
  try {
    sampleRegex = new RegExp(pattern, cleanFlags);
    const caseFlags = cleanFlags.replace(/[gy]/g, '');
    partialCaseRegex = new RegExp(pattern, caseFlags);
    if (caseMatchMode === 'full') {
      fullCaseRegex = new RegExp(`^(?:${pattern})$`, caseFlags.replace(/m/g, ''));
    }
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
      matches: [],
      matchCaseResults: [],
      excludeCaseResults: [],
    };
  }

  const matches: MatchSpan[] = [];
  let truncated = false;

  if (sampleRegex.global || sampleRegex.sticky) {
    let m: RegExpExecArray | null;
    while ((m = sampleRegex.exec(sampleText)) !== null) {
      matches.push({
        index: m.index,
        length: m[0].length,
        text: m[0],
        groups: m.slice(1).map((g) => g ?? ''),
        namedGroups: m.groups ? { ...m.groups } : {},
      });
      if (matches.length >= maxMatches) {
        truncated = true;
        break;
      }
      if (m[0].length === 0) {
        if (sampleRegex.unicode || sampleRegex.flags.includes('v')) {
          const cp = sampleText.codePointAt(sampleRegex.lastIndex);
          sampleRegex.lastIndex += cp !== undefined && cp > 0xffff ? 2 : 1;
        } else {
          sampleRegex.lastIndex += 1;
        }
        if (sampleRegex.lastIndex > sampleText.length) {
          break;
        }
      }
    }
  } else {
    const m = sampleRegex.exec(sampleText);
    if (m !== null) {
      matches.push({
        index: m.index,
        length: m[0].length,
        text: m[0],
        groups: m.slice(1).map((g) => g ?? ''),
        namedGroups: m.groups ? { ...m.groups } : {},
      });
    }
  }

  const evalCase = (input: string, expectedMatch: boolean): CaseResult => {
    if (fullCaseRegex !== null) {
      const fullMatch = fullCaseRegex.exec(input);
      const actualMatch = fullMatch !== null;
      const result: CaseResult = {
        input,
        expectedMatch,
        actualMatch,
        passed: actualMatch === expectedMatch,
        matchedText: fullMatch ? fullMatch[0] : '',
      };
      if (!actualMatch) {
        const partialMatch = partialCaseRegex.exec(input);
        if (partialMatch !== null) {
          result.partialMatchedText = partialMatch[0];
        }
      }
      return result;
    }

    const m = partialCaseRegex.exec(input);
    const actualMatch = m !== null;
    return {
      input,
      expectedMatch,
      actualMatch,
      passed: actualMatch === expectedMatch,
      matchedText: m ? m[0] : '',
    };
  };

  const matchCaseResults = matchCases
    .filter((line) => line.length > 0)
    .map((line) => evalCase(line, true));
  const excludeCaseResults = excludeCases
    .filter((line) => line.length > 0)
    .map((line) => evalCase(line, false));

  return {
    valid: true,
    truncated,
    matches,
    matchCaseResults,
    excludeCaseResults,
  };
}
