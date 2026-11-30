type MermaidApi = (typeof import('mermaid'))['default'];

let mermaidPromise: Promise<MermaidApi> | null = null;
const MAX_RENDER_CACHE_ENTRIES = 64;
const renderCache = new Map<
  string,
  { baseId: string; svg: string; error: string | null }
>();

/** テストやリセット向けにMermaid描画キャッシュを消去する */
export function clearMermaidRenderCache(): void {
  renderCache.clear();
}

const DANGEROUS_SVG_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'meta',
  'link',
]);

const DEF_ELEMENT_TAGS = new Set([
  'filter',
  'marker',
  'lineargradient',
  'radialgradient',
  'clippath',
  'mask',
  'pattern',
]);

const SVG_REFERENCE_ATTRS = new Set([
  'style',
  'filter',
  'fill',
  'stroke',
  'clip-path',
  'mask',
  'marker-start',
  'marker-mid',
  'marker-end',
  'href',
  'xlink:href',
  'aria-labelledby',
  'aria-describedby',
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseSvgElement(rawSvg: string): Element | null {
  if (!rawSvg || typeof DOMParser === 'undefined') {
    return null;
  }

  const parser = new DOMParser();
  let doc = parser.parseFromString(rawSvg, 'image/svg+xml');
  let svgEl: Element | null = doc.querySelector('svg');

  if (doc.querySelector('parsererror') || !svgEl) {
    doc = parser.parseFromString(rawSvg, 'text/html');
    svgEl = doc.querySelector('svg');
  }

  return svgEl;
}

function serializeSvgElement(svgEl: Element): string {
  return svgEl.outerHTML || new XMLSerializer().serializeToString(svgEl);
}

function isSafeSvgHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith('#')) {
    return true;
  }
  return /^https?:\/\//i.test(trimmed);
}

/** 描画済みSVGからスクリプト要素・イベントハンドラ属性・危険なURLスキームを除去する */
export function sanitizeRenderedSvg(rawSvg: string): string {
  const svgEl = parseSvgElement(rawSvg);
  if (!svgEl) {
    return '';
  }

  const allElements = [svgEl, ...Array.from(svgEl.querySelectorAll('*'))];
  for (const el of allElements) {
    const tagName = el.localName?.toLowerCase() ?? el.tagName.toLowerCase();
    if (DANGEROUS_SVG_TAGS.has(tagName)) {
      el.remove();
      continue;
    }

    for (const attr of Array.from(el.attributes)) {
      const attrName = attr.name.toLowerCase();
      if (attrName.startsWith('on')) {
        el.removeAttribute(attr.name);
        continue;
      }

      if (attrName === 'href' || attrName === 'xlink:href') {
        if (!isSafeSvgHref(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }

  return serializeSvgElement(svgEl);
}

/**
 * キャッシュされたMermaid SVG内のID・defs定義・参照URL・styleセレクタを新しい描画IDへ書き換える。
 * 印刷用プレビューと見た目編集ペイン間のSVG ID衝突（defs非表示化）を防ぐために使用する。
 */
export function rewriteMermaidSvgRenderId(
  svg: string,
  fromId: string,
  toId: string
): string {
  if (!svg || !fromId || !toId || fromId === toId) {
    return svg;
  }

  const svgEl = parseSvgElement(svg);
  if (!svgEl) {
    return svg;
  }

  const escapedFromId = escapeRegExp(fromId);
  const fromIdTokenRegex = new RegExp(
    `(?<![A-Za-z0-9])${escapedFromId}(?![A-Za-z0-9])`,
    'g'
  );
  const fromIdHashRegex = new RegExp(
    `(?<=#)${escapedFromId}(?![A-Za-z0-9])`,
    'g'
  );

  const allElements = [svgEl, ...Array.from(svgEl.querySelectorAll('*'))];
  const extraIdMap = new Map<string, string>();
  let mutated = false;

  for (const el of allElements) {
    const oldId = el.getAttribute('id');
    if (!oldId) {
      continue;
    }

    fromIdTokenRegex.lastIndex = 0;
    if (fromIdTokenRegex.test(oldId)) {
      fromIdTokenRegex.lastIndex = 0;
      const nextId = oldId.replace(fromIdTokenRegex, toId);
      if (nextId !== oldId) {
        el.setAttribute('id', nextId);
        mutated = true;
      }
      continue;
    }

    const tagName = (el.localName ?? el.tagName).toLowerCase();
    if (el.closest('defs') !== null || DEF_ELEMENT_TAGS.has(tagName)) {
      const nextExtraId = `${toId}__${oldId}`;
      extraIdMap.set(oldId, nextExtraId);
      el.setAttribute('id', nextExtraId);
      mutated = true;
    }
  }

  const extraMatchers = Array.from(extraIdMap.entries())
    .sort((a, b) => b[0].length - a[0].length)
    .map(([oldId, nextId]) => ({
      oldId,
      nextId,
      hashRegex: new RegExp(`(?<=#)${escapeRegExp(oldId)}(?![A-Za-z0-9_-])`, 'g'),
    }));

  for (const el of allElements) {
    const tagName = (el.localName ?? el.tagName).toLowerCase();
    if (tagName === 'style') {
      const currentCss = el.textContent ?? '';
      if (currentCss) {
        let nextCss = currentCss.replace(fromIdHashRegex, toId);
        for (const matcher of extraMatchers) {
          nextCss = nextCss.replace(matcher.hashRegex, matcher.nextId);
        }
        if (nextCss !== currentCss) {
          el.textContent = nextCss;
          mutated = true;
        }
      }
      continue;
    }

    for (const attr of Array.from(el.attributes)) {
      const attrName = attr.name.toLowerCase();
      if (!SVG_REFERENCE_ATTRS.has(attrName)) {
        continue;
      }

      const currentVal = attr.value;
      let nextVal = currentVal;

      if (attrName === 'aria-labelledby' || attrName === 'aria-describedby') {
        nextVal = currentVal
          .split(/\s+/)
          .map((token) => {
            if (!token) {
              return token;
            }
            const extraMapped = extraIdMap.get(token);
            if (extraMapped) {
              return extraMapped;
            }
            fromIdTokenRegex.lastIndex = 0;
            return token.replace(fromIdTokenRegex, toId);
          })
          .join(' ');
      } else {
        nextVal = nextVal.replace(fromIdTokenRegex, toId);
        for (const matcher of extraMatchers) {
          nextVal = nextVal.replace(matcher.hashRegex, matcher.nextId);
        }
      }

      if (nextVal !== currentVal) {
        el.setAttribute(attr.name, nextVal);
        mutated = true;
      }
    }
  }

  return mutated ? serializeSvgElement(svgEl) : svg;
}

/** Mermaidの遅延読み込みと初期化をアプリ全体で一度だけ行う */
export async function ensureMermaidInitialized(): Promise<MermaidApi> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid')
      .then((mod) => {
        const api = mod.default;
        // Mermaid v12標準のレイアウト(ELK)と各図のデフォルト外観(neo/redux-color等)を活かすためthemeは固定しない
        api.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
        });
        return api;
      })
      .catch((err) => {
        mermaidPromise = null;
        throw err;
      });
  }
  return mermaidPromise;
}

/** 描画エラー時などにbody直下へ残る一時DOM要素を除去する */
function cleanupMermaidTempElements(renderId: string): void {
  const container = document.getElementById(`d${renderId}`);
  if (container && container.parentElement === document.body) {
    container.remove();
  }

  const svgElement = document.getElementById(renderId);
  if (svgElement && svgElement.parentElement === document.body) {
    svgElement.remove();
  }
}

/** Mermaid構文をSVG文字列へ変換し、失敗時はエラーメッセージとDOM掃除を行う */
export async function renderMermaidSvg(
  renderId: string,
  code: string
): Promise<{ svg: string; error: string | null }> {
  const cached = renderCache.get(code);
  if (cached) {
    renderCache.delete(code);
    renderCache.set(code, cached);
    return {
      svg: rewriteMermaidSvgRenderId(cached.svg, cached.baseId, renderId),
      error: cached.error,
    };
  }

  try {
    const mermaid = await ensureMermaidInitialized();
    const result = await mermaid.render(renderId, code);
    const sanitizedSvg = sanitizeRenderedSvg(result.svg);
    if (sanitizedSvg) {
      if (renderCache.size >= MAX_RENDER_CACHE_ENTRIES) {
        const oldestKey = renderCache.keys().next().value;
        if (typeof oldestKey === 'string') {
          renderCache.delete(oldestKey);
        }
      }
      renderCache.set(code, { baseId: renderId, svg: sanitizedSvg, error: null });
    }
    return { svg: sanitizedSvg, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Mermaidの描画に失敗しました。';
    return { svg: '', error: message };
  } finally {
    cleanupMermaidTempElements(renderId);
  }
}
