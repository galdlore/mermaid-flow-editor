import { DEFAULT_WORKER_TIMEOUT_MS, MAX_MATCHES } from './constants';
import { evaluateRegexCore, sanitizeFlags } from './evaluateCore';
import type { CaseMatchMode, TestEvaluation } from './types';

export { evaluateRegexCore, sanitizeFlags };

export function evaluateRegex(
  pattern: string,
  flags: string,
  sampleText: string,
  matchCases: string[],
  excludeCases: string[],
  maxMatches = MAX_MATCHES,
  caseMatchMode: CaseMatchMode = 'partial'
): TestEvaluation {
  return evaluateRegexCore(
    pattern,
    flags,
    sampleText,
    matchCases,
    excludeCases,
    maxMatches,
    caseMatchMode
  );
}

let activeWorker: Worker | null = null;
let activeTimer: ReturnType<typeof setTimeout> | null = null;
let activeCancel: (() => void) | null = null;

function cancelActiveRun(): void {
  if (activeCancel) {
    const cancel = activeCancel;
    activeCancel = null;
    cancel();
    return;
  }
  if (activeTimer) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
  }
}

export function runRegexSafe(
  pattern: string,
  flags: string,
  sampleText: string,
  matchCases: string[],
  excludeCases: string[],
  timeoutMs = DEFAULT_WORKER_TIMEOUT_MS,
  caseMatchMode: CaseMatchMode = 'partial'
): Promise<TestEvaluation> {
  cancelActiveRun();

  if (pattern === '') {
    return Promise.resolve({
      valid: true,
      matches: [],
      matchCaseResults: [],
      excludeCaseResults: [],
    });
  }

  if (typeof Worker === 'undefined') {
    return Promise.resolve(
      evaluateRegex(pattern, flags, sampleText, matchCases, excludeCases, MAX_MATCHES, caseMatchMode)
    );
  }

  const cleanFlags = sanitizeFlags(flags);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./regexWorker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return Promise.resolve(
      evaluateRegex(pattern, cleanFlags, sampleText, matchCases, excludeCases, MAX_MATCHES, caseMatchMode)
    );
  }

  return new Promise((resolve) => {
    let settled = false;
    activeWorker = worker;

    const cleanup = () => {
      if (activeTimer) {
        clearTimeout(activeTimer);
        activeTimer = null;
      }
      if (activeWorker === worker) {
        activeWorker = null;
      }
      if (activeCancel === onCancel) {
        activeCancel = null;
      }
      worker.terminate();
    };

    const finish = (result: TestEvaluation) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onCancel = () => {
      finish({
        valid: true,
        cancelled: true,
        matches: [],
        matchCaseResults: [],
        excludeCaseResults: [],
      });
    };
    activeCancel = onCancel;

    activeTimer = setTimeout(() => {
      finish({
        valid: true,
        timedOut: true,
        error: `正規表現の実行が ${timeoutMs}ms を超えたため中断しました（ReDoSの可能性があります）`,
        matches: [],
        matchCaseResults: [],
        excludeCaseResults: [],
      });
    }, timeoutMs);

    worker.onmessage = (ev: MessageEvent<TestEvaluation>) => {
      finish(ev.data);
    };

    worker.onerror = () => {
      finish(
        evaluateRegex(
          pattern,
          cleanFlags,
          sampleText,
          matchCases,
          excludeCases,
          MAX_MATCHES,
          caseMatchMode
        )
      );
    };

    worker.postMessage({
      pattern,
      flags: cleanFlags,
      sampleText,
      matchCases,
      excludeCases,
      caseMatchMode,
    });
  });
}
