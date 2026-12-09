import { readLocalStorage, writeLocalStorage } from './storage.ts';

export const FONT_SETTINGS_STORAGE_KEY = 'mermaid-flow-editor:font-settings';

export const DEFAULT_UI_FONT_FAMILY = '"Segoe UI", "Yu Gothic UI", "Meiryo", sans-serif';
export const DEFAULT_PROSE_FONT_FAMILY = '"Segoe UI", "Yu Gothic UI", "Meiryo", sans-serif';
export const DEFAULT_EDITOR_FONT_FAMILY = '"Consolas", "Cascadia Mono", "Meiryo", monospace';

export const EDITOR_FONT_PRESETS = [
  'default',
  'coding-mono',
  'biz-udgothic',
  'proportional',
  'custom',
] as const;

export const PROSE_FONT_PRESETS = [
  'default',
  'biz-udpgothic',
  'serif',
  'monospace',
  'match-editor',
  'custom',
] as const;

export type EditorFontPreset = (typeof EDITOR_FONT_PRESETS)[number];
export type ProseFontPreset = (typeof PROSE_FONT_PRESETS)[number];

export interface FontSettings {
  editorPreset: EditorFontPreset;
  editorCustomFont: string;
  prosePreset: ProseFontPreset;
  proseCustomFont: string;
}

export const DEFAULT_FONT_SETTINGS: FontSettings = {
  editorPreset: 'default',
  editorCustomFont: '',
  prosePreset: 'default',
  proseCustomFont: '',
};

const EDITOR_PRESET_STACKS: Record<Exclude<EditorFontPreset, 'custom'>, string> = {
  default: DEFAULT_EDITOR_FONT_FAMILY,
  'coding-mono':
    '"Cascadia Code", "JetBrains Mono", "Fira Code", "Source Code Pro", "BIZ UDGothic", "Consolas", monospace',
  'biz-udgothic':
    '"BIZ UDGothic", "Yu Gothic", "MS Gothic", "Noto Sans Mono CJK JP", "Consolas", monospace',
  proportional: '"Segoe UI", "Yu Gothic UI", "BIZ UDPGothic", "Meiryo", sans-serif',
};

const PROSE_PRESET_STACKS: Record<Exclude<ProseFontPreset, 'custom' | 'match-editor'>, string> = {
  default: DEFAULT_PROSE_FONT_FAMILY,
  'biz-udpgothic':
    '"BIZ UDPGothic", "Yu Gothic UI", "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif',
  serif: '"Yu Mincho", "BIZ UDPMincho", "Hiragino Mincho ProN", "MS PMincho", Georgia, serif',
  monospace: '"Consolas", "Cascadia Mono", "BIZ UDGothic", "Meiryo", monospace',
};

const GENERIC_FONT_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'emoji',
  'math',
  'fangsong',
]);

const MAX_CUSTOM_FONT_ENTRIES = 8;
const MAX_FONT_NAME_LENGTH = 64;
const MAX_CUSTOM_FONT_INPUT_LENGTH = 200;

// eslint-disable-next-line no-control-regex
const UNSAFE_CSS_FONT_CHARS_REGEX = /[;{}<>\\/"'\r\n\t\x00-\x1f\x7f]/g;

function sanitizeFontToken(rawToken: string): { formatted: string; isGeneric: boolean } | null {
  const trimmed = rawToken.trim().replace(/^["']+|["']+$/g, '');
  const cleaned = trimmed
    .replace(UNSAFE_CSS_FONT_CHARS_REGEX, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_FONT_NAME_LENGTH)
    .trim();

  if (!cleaned) {
    return null;
  }

  const lower = cleaned.toLowerCase();
  if (GENERIC_FONT_FAMILIES.has(lower)) {
    return { formatted: lower, isGeneric: true };
  }

  return { formatted: `"${cleaned}"`, isGeneric: false };
}

/**
 * ユーザー入力のフォント名リストを安全なCSS font-family文字列へ整形する
 */
export function formatCustomFontFamily(rawInput: string, fallbackStack: string): string {
  if (!rawInput || typeof rawInput !== 'string') {
    return fallbackStack;
  }

  const formattedTokens: string[] = [];
  let hasGeneric = false;

  for (const part of rawInput.split(',')) {
    if (formattedTokens.length >= MAX_CUSTOM_FONT_ENTRIES) {
      break;
    }
    const parsed = sanitizeFontToken(part);
    if (!parsed) {
      continue;
    }
    formattedTokens.push(parsed.formatted);
    if (parsed.isGeneric) {
      hasGeneric = true;
    }
  }

  if (formattedTokens.length === 0) {
    return fallbackStack;
  }

  const joined = formattedTokens.join(', ');
  return hasGeneric ? joined : `${joined}, ${fallbackStack}`;
}

/**
 * CSS font-family文字列を検証・サニタイズし、安全でない文字や構文を除去する
 */
export function sanitizeCssFontFamilyValue(value: string, fallbackStack: string): string {
  return formatCustomFontFamily(value, fallbackStack);
}

function isEditorFontPreset(value: unknown): value is EditorFontPreset {
  return (
    typeof value === 'string' &&
    (EDITOR_FONT_PRESETS as readonly string[]).includes(value)
  );
}

function isProseFontPreset(value: unknown): value is ProseFontPreset {
  return (
    typeof value === 'string' &&
    (PROSE_FONT_PRESETS as readonly string[]).includes(value)
  );
}

function normalizeCustomFontInput(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.slice(0, MAX_CUSTOM_FONT_INPUT_LENGTH);
}

/**
 * 任意の入力値を検証し、有効なFontSettingsへ正規化する
 */
export function normalizeFontSettings(raw: unknown): FontSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FONT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    editorPreset: isEditorFontPreset(obj.editorPreset)
      ? obj.editorPreset
      : DEFAULT_FONT_SETTINGS.editorPreset,
    editorCustomFont: normalizeCustomFontInput(obj.editorCustomFont),
    prosePreset: isProseFontPreset(obj.prosePreset)
      ? obj.prosePreset
      : DEFAULT_FONT_SETTINGS.prosePreset,
    proseCustomFont: normalizeCustomFontInput(obj.proseCustomFont),
  };
}

/**
 * 設定値からエディタ・コード用と本文・プレビュー用のCSS font-familyを解決する
 */
export function resolveFontFamilies(settings: FontSettings): {
  editorFontFamily: string;
  proseFontFamily: string;
} {
  const normalized = normalizeFontSettings(settings);

  const editorFontFamily =
    normalized.editorPreset === 'custom'
      ? formatCustomFontFamily(normalized.editorCustomFont, DEFAULT_EDITOR_FONT_FAMILY)
      : EDITOR_PRESET_STACKS[normalized.editorPreset];

  let proseFontFamily: string;
  if (normalized.prosePreset === 'match-editor') {
    proseFontFamily = editorFontFamily;
  } else if (normalized.prosePreset === 'custom') {
    proseFontFamily = formatCustomFontFamily(
      normalized.proseCustomFont,
      DEFAULT_PROSE_FONT_FAMILY
    );
  } else {
    proseFontFamily = PROSE_PRESET_STACKS[normalized.prosePreset];
  }

  return { editorFontFamily, proseFontFamily };
}

/**
 * localStorageからフォント設定を読み込む
 */
export function loadFontSettings(): FontSettings {
  const raw = readLocalStorage(FONT_SETTINGS_STORAGE_KEY);
  if (!raw) {
    return { ...DEFAULT_FONT_SETTINGS };
  }
  try {
    return normalizeFontSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_FONT_SETTINGS };
  }
}

/**
 * フォント設定をlocalStorageへ保存する
 */
export function saveFontSettings(settings: FontSettings): void {
  const normalized = normalizeFontSettings(settings);
  writeLocalStorage(FONT_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
}

/**
 * フォント設定をDocumentのCSSカスタムプロパティへ適用する
 */
export function applyFontSettingsToDocument(
  settings: FontSettings,
  targetDoc?: Document
): void {
  const doc = targetDoc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!doc?.documentElement?.style) {
    return;
  }
  const { editorFontFamily, proseFontFamily } = resolveFontFamilies(settings);
  doc.documentElement.style.setProperty('--font-editor', editorFontFamily);
  doc.documentElement.style.setProperty('--font-prose', proseFontFamily);
}

/**
 * フォント設定が初期状態と一致するかを判定する
 */
export function isDefaultFontSettings(settings: FontSettings): boolean {
  const normalized = normalizeFontSettings(settings);
  return (
    normalized.editorPreset === DEFAULT_FONT_SETTINGS.editorPreset &&
    normalized.editorCustomFont === DEFAULT_FONT_SETTINGS.editorCustomFont &&
    normalized.prosePreset === DEFAULT_FONT_SETTINGS.prosePreset &&
    normalized.proseCustomFont === DEFAULT_FONT_SETTINGS.proseCustomFont
  );
}
