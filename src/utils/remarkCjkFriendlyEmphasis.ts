interface MicromarkToken {
  type: string;
  _open?: boolean;
  _close?: boolean;
  [key: string]: unknown;
}

type MicromarkEvent = [string, MicromarkToken, MicromarkTokenizeContext];

interface MicromarkConstruct {
  name?: string;
  tokenize?: MicromarkTokenizer;
  resolveAll?: (
    events: MicromarkEvent[],
    context: MicromarkTokenizeContext
  ) => MicromarkEvent[];
}

interface MicromarkParser {
  constructs: {
    attentionMarkers: {
      null?: number[];
      [key: string]: number[] | undefined;
    };
    insideSpan: {
      null?: MicromarkConstruct[];
      [key: string]: MicromarkConstruct[] | undefined;
    };
  };
}

interface MicromarkEffects {
  enter: (type: string) => MicromarkToken;
  exit: (type: string) => MicromarkToken;
  consume: (code: number) => void;
}

type MicromarkState = (code: number | null) => MicromarkState | undefined;

type MicromarkTokenizer = (
  this: MicromarkTokenizeContext,
  effects: MicromarkEffects,
  ok: MicromarkState,
  nok: MicromarkState
) => MicromarkState;

interface MicromarkTokenizeContext {
  previous: number | null;
  events: MicromarkEvent[];
  parser: MicromarkParser;
}

interface RemarkProcessorThis {
  data: () => { micromarkExtensions?: unknown[] };
}

const UNICODE_PUNCT_RE = /\p{P}|\p{S}/u;
const UNICODE_SPACE_RE = /\s/;
const CJK_CHAR_RE =
  /[\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/;
const CJK_PUNCT_RE =
  /[\u3001-\u303F\uFE30-\uFE4F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65]/;

function classifyChar(code: number | null): 1 | 2 | undefined {
  if (code === null || code <= 0 || code === 32) {
    return 1;
  }
  const ch = String.fromCodePoint(code);
  if (UNICODE_SPACE_RE.test(ch)) {
    return 1;
  }
  if (UNICODE_PUNCT_RE.test(ch)) {
    return 2;
  }
  return undefined;
}

function isCjk(code: number | null): boolean {
  if (code === null || code <= 0) {
    return false;
  }
  return CJK_CHAR_RE.test(String.fromCodePoint(code));
}

function isCjkPunct(code: number | null): boolean {
  if (code === null || code <= 0) {
    return false;
  }
  return CJK_PUNCT_RE.test(String.fromCodePoint(code));
}

function tokenizeCjkStar(
  this: MicromarkTokenizeContext,
  effects: MicromarkEffects,
  ok: MicromarkState
): MicromarkState {
  const attentionMarkers = this.parser.constructs.attentionMarkers.null ?? [];
  const previous = this.previous;
  const before = classifyChar(previous);

  const inside: MicromarkState = (code) => {
    if (code === 42) {
      effects.consume(code);
      return inside;
    }
    const token = effects.exit('attentionSequence');
    const after = classifyChar(code);
    const cjkOpen = after === 2 && (isCjk(previous) || isCjkPunct(code));
    const cjkClose = before === 2 && (isCjk(code) || isCjkPunct(previous));
    token._open = Boolean(
      !after ||
        (after === 2 && Boolean(before)) ||
        cjkOpen ||
        (code !== null &&
          attentionMarkers.includes(code) &&
          code !== 42 &&
          code !== 95)
    );
    token._close = Boolean(
      !before ||
        (before === 2 && Boolean(after)) ||
        cjkClose ||
        (previous !== null &&
          attentionMarkers.includes(previous) &&
          previous !== 42 &&
          previous !== 95)
    );
    return ok(code);
  };

  return (code) => {
    effects.enter('attentionSequence');
    return inside(code);
  };
}

function tokenizeCjkTilde(
  this: MicromarkTokenizeContext,
  effects: MicromarkEffects,
  ok: MicromarkState,
  nok: MicromarkState
): MicromarkState {
  const previous = this.previous;
  const events = this.events;
  let size = 0;

  const more: MicromarkState = (code) => {
    const before = classifyChar(previous);
    if (code === 126) {
      if (size > 1) {
        return nok(code);
      }
      effects.consume(code);
      size += 1;
      return more;
    }
    if (size < 2) {
      return nok(code);
    }
    const token = effects.exit('strikethroughSequenceTemporary');
    const after = classifyChar(code);
    const cjkOpen = after === 2 && (isCjk(previous) || isCjkPunct(code));
    const cjkClose = before === 2 && (isCjk(code) || isCjkPunct(previous));
    token._open = !after || (after === 2 && Boolean(before)) || cjkOpen;
    token._close = !before || (before === 2 && Boolean(after)) || cjkClose;
    return ok(code);
  };

  return (code) => {
    if (
      previous === 126 &&
      events[events.length - 1]?.[1]?.type !== 'characterEscape'
    ) {
      return nok(code);
    }
    effects.enter('strikethroughSequenceTemporary');
    return more(code);
  };
}

const cjkAttentionConstruct: MicromarkConstruct = {
  name: 'cjkAttention',
  tokenize: tokenizeCjkStar,
  resolveAll(events, context) {
    const attentionConstruct = context.parser.constructs.insideSpan.null?.find(
      (construct) => construct.name === 'attention'
    );
    return attentionConstruct?.resolveAll
      ? attentionConstruct.resolveAll(events, context)
      : events;
  },
};

const cjkStrikethroughConstruct: MicromarkConstruct = {
  name: 'cjkStrikethrough',
  tokenize: tokenizeCjkTilde,
  resolveAll(events, context) {
    const strikeConstruct = context.parser.constructs.insideSpan.null?.find(
      (construct) => construct.name === 'strikethrough'
    );
    return strikeConstruct?.resolveAll
      ? strikeConstruct.resolveAll(events, context)
      : events;
  },
};

/**
 * 日本語などのCJK文字や全角括弧・句読点に隣接した `*` / `**` / `~~` の開閉判定を補う remark プラグイン。
 * 単一チルダ (`~sub~`) を下付き文字として残すため、取り消し線は `~~` (2文字) のみを対象とする。
 */
export function remarkCjkFriendlyEmphasis(this: RemarkProcessorThis): void {
  const data = this.data();
  const extensions = data.micromarkExtensions ?? (data.micromarkExtensions = []);
  extensions.push({
    text: {
      42: cjkAttentionConstruct,
      126: cjkStrikethroughConstruct,
    },
  });
}
