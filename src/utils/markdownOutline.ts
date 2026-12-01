export interface MarkdownHeadingItem {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  lineIndex: number;
  charOffset: number;
}

export type ExtendedMarkdownInsertKind =
  | 'inlineMath'
  | 'blockMath'
  | 'alertNote'
  | 'alertTip'
  | 'alertImportant'
  | 'alertWarning'
  | 'alertCaution'
  | 'details'
  | 'highlight'
  | 'superscript'
  | 'subscript'
  | 'toc';

export function createHeadingSlugger(): { slug: (text: string) => string } {
  const counts = new Map<string, number>();

  return {
    slug(text: string): string {
      const normalized = text
        .trim()
        .toLowerCase()
        .replace(/[\s]+/g, '-')
        .replace(/[^\p{L}\p{N}_-]/gu, '')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');

      const base = normalized || 'heading';
      const seen = counts.get(base) ?? 0;
      counts.set(base, seen + 1);
      return seen === 0 ? base : `${base}-${seen}`;
    },
  };
}

export function stripInlineMarkdownForHeading(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$([^$\r\n]+)\$/g, '$1')
    .replace(/(\*\*|__|~~|==)([^\r\n]+?)\1/g, '$2')
    .replace(/(\*|_)([^\r\n]+?)\1/g, '$2')
    .replace(/\^([^\s^\r\n]+)\^/g, '$1')
    .replace(/(^|[^~])~([^\s~\r\n]+)~(?!~)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!~^=])/g, '$1')
    .trim();
}

export function extractMarkdownHeadings(markdown: string): MarkdownHeadingItem[] {
  const rawLines = markdown.split('\n');
  const slugger = createHeadingSlugger();
  const headings: MarkdownHeadingItem[] = [];

  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLength = 0;
  let offset = 0;

  for (let lineIndex = 0; lineIndex < rawLines.length; lineIndex += 1) {
    const rawLine = rawLines[lineIndex];
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const fenceOpenMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);

    if (activeFenceChar) {
      const closeRe = new RegExp(`^ {0,3}${activeFenceChar}{${activeFenceLength},}\\s*$`);
      if (closeRe.test(line)) {
        activeFenceChar = null;
        activeFenceLength = 0;
      }
      offset += rawLine.length + 1;
      continue;
    }

    if (fenceOpenMatch) {
      const marker = fenceOpenMatch[1];
      const fenceChar = marker[0] as '`' | '~';
      const restAfterFence = line.slice(fenceOpenMatch[0].length);
      if (!(fenceChar === '`' && restAfterFence.includes('`'))) {
        activeFenceChar = fenceChar;
        activeFenceLength = marker.length;
        offset += rawLine.length + 1;
        continue;
      }
    }

    const headingMatch = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const text = stripInlineMarkdownForHeading(headingMatch[2]);
      if (text) {
        headings.push({
          id: slugger.slug(text),
          level,
          text,
          lineIndex,
          charOffset: offset,
        });
      }
    }

    offset += rawLine.length + 1;
  }

  return headings;
}
