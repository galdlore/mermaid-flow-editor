import { formatMarkdownLinkDestination } from './markdownLinks';
import { escapeRegexLiteral } from './regex/builder';

export const MAX_LOCAL_IMAGE_BYTES = 2 * 1024 * 1024;

const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

export type ImageSrcValidationResult =
  | { ok: true; src: string }
  | { ok: false; reason: 'empty' | 'unsafe' };

export function validateImageSrc(raw: string): ImageSrcValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, reason: 'empty' };
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { ok: false, reason: 'unsafe' };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { ok: true, src: trimmed };
  }
  if (SAFE_RASTER_DATA_IMAGE_RE.test(trimmed)) {
    return { ok: true, src: trimmed };
  }
  if (trimmed.startsWith('//')) {
    return { ok: false, reason: 'unsafe' };
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return { ok: false, reason: 'unsafe' };
  }
  return { ok: true, src: trimmed };
}

export function buildMarkdownImage(src: string, alt: string): string {
  const safeAlt = alt.trim().replace(/[\r\n]+/g, ' ').replace(/([[\]])/g, '\\$1');
  const isDataUrl = src.trim().startsWith('data:');
  const dest = formatMarkdownLinkDestination(src, isDataUrl);
  return `![${safeAlt}](${dest})`;
}

export function sanitizeFootnoteLabel(raw: string): string {
  return raw
    .trim()
    .replace(/[\s[\]^:]/g, '');
}

export function getNextFootnoteLabel(markdown: string): string {
  const re = /\[\^(\d+)\]/g;
  let max = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(markdown)) !== null) {
    const num = Number(match[1]);
    if (Number.isInteger(num) && num > max) {
      max = num;
    }
  }
  return String(max + 1);
}

export function hasFootnoteDefinition(markdown: string, label: string): boolean {
  const re = new RegExp(`^\\[\\^${escapeRegexLiteral(label)}\\]:`, 'm');
  return re.test(markdown);
}

export function insertFootnoteInMarkdown(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  rawLabel: string,
  noteText: string
): { nextValue: string; nextCursor: number; label: string } {
  const label = sanitizeFootnoteLabel(rawLabel) || getNextFootnoteLabel(value);
  const refToken = `[^${label}]`;
  const insertAt = Math.max(selectionStart, selectionEnd);
  const withRef = value.slice(0, insertAt) + refToken + value.slice(insertAt);
  const nextCursor = insertAt + refToken.length;

  if (hasFootnoteDefinition(withRef, label)) {
    return { nextValue: withRef, nextCursor, label };
  }

  const cleanNote = noteText.replace(/\r?\n/g, ' ').trim();
  const separator =
    withRef.length === 0
      ? ''
      : withRef.endsWith('\n\n')
        ? ''
        : withRef.endsWith('\n')
          ? '\n'
          : '\n\n';
  const defLine = `[^${label}]: ${cleanNote}`;
  return {
    nextValue: `${withRef}${separator}${defLine}\n`,
    nextCursor,
    label,
  };
}
