import { MAX_MATCHES } from './constants';
import { evaluateRegexCore } from './evaluateCore';
import type { CaseMatchMode } from './types';

interface WorkerPayload {
  pattern: string;
  flags: string;
  sampleText: string;
  matchCases: string[];
  excludeCases: string[];
  caseMatchMode?: CaseMatchMode;
}

const workerScope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<WorkerPayload>) => void) | null;
  postMessage: (message: unknown) => void;
};

workerScope.onmessage = (ev) => {
  const data = ev.data;
  workerScope.postMessage(
    evaluateRegexCore(
      data.pattern,
      data.flags,
      data.sampleText,
      data.matchCases,
      data.excludeCases,
      MAX_MATCHES,
      data.caseMatchMode ?? 'partial'
    )
  );
};
