import { getTabBaseFileName } from './documentTabs.ts';
import {
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_PROSE_FONT_FAMILY,
  sanitizeCssFontFamilyValue,
} from './fontSettings.ts';

export interface ExportHtmlDocumentOptions {
  title: string;
  lang: 'ja' | 'en';
  bodyHtml: string;
  proseFontFamily?: string;
  editorFontFamily?: string;
}

const EXPORT_DOCUMENT_STYLES = `
:root {
  --bg-page: #f8fafc;
  --bg-surface: #ffffff;
  --bg-subtle: #f8fafc;
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --border-color: #e2e8f0;
  --accent-color: #2563eb;
  --danger-color: #dc2626;
}

* {
  box-sizing: border-box;
}

html,
body {
  margin: 0;
  padding: 0;
  background-color: var(--bg-page);
  color: var(--text-primary);
  font-family: var(--font-prose);
  line-height: 1.7;
}

.export-document-shell {
  max-width: 920px;
  margin: 32px auto;
  padding: 36px 44px;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  box-shadow: 0 4px 16px rgba(15, 23, 42, 0.05);
}

.markdown-preview-body {
  font-family: var(--font-prose);
  font-size: 15px;
  line-height: 1.7;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.markdown-preview-body > *:first-child {
  margin-top: 0;
}

.markdown-preview-body h1,
.markdown-preview-body h2,
.markdown-preview-body h3,
.markdown-preview-body h4,
.markdown-preview-body h5,
.markdown-preview-body h6 {
  margin-top: 1.2em;
  margin-bottom: 0.5em;
  line-height: 1.3;
}

.markdown-preview-body h1 {
  font-size: 1.7em;
  padding-bottom: 0.3em;
  border-bottom: 1px solid var(--border-color);
}

.markdown-preview-body h4 {
  font-size: 1.1em;
}

.markdown-preview-body h5 {
  font-size: 1em;
}

.markdown-preview-body h6 {
  font-size: 0.92em;
  color: var(--text-secondary);
}

.markdown-preview-body img {
  max-width: 100%;
  height: auto;
  border-radius: 6px;
  margin: 8px 0;
}

.markdown-preview-body ul,
.markdown-preview-body ol {
  padding-left: 1.5em;
  margin: 8px 0;
}

.markdown-preview-body ul.contains-task-list {
  list-style: none;
  padding-left: 0.4em;
}

.markdown-preview-body li.task-list-item input[type="checkbox"] {
  margin-right: 6px;
}

.markdown-preview-body table {
  border-collapse: collapse;
  width: 100%;
  margin: 12px 0;
}

.markdown-preview-body th,
.markdown-preview-body td {
  border: 1px solid var(--border-color);
  padding: 8px 12px;
  text-align: left;
  vertical-align: top;
}

.markdown-preview-body th {
  background-color: var(--bg-subtle);
  font-weight: 600;
}

.markdown-preview-body a {
  color: var(--accent-color);
  text-decoration: none;
}

.markdown-preview-body a:hover {
  text-decoration: underline;
}

.markdown-preview-body :not(pre) > code {
  padding: 2px 6px;
  border-radius: 4px;
  background-color: #f1f5f9;
  font-family: var(--font-editor);
  font-size: 0.9em;
}

.markdown-preview-body hr {
  border: none;
  border-top: 1px solid var(--border-color);
  margin: 18px 0;
}

.markdown-preview-body blockquote {
  margin: 12px 0;
  padding: 4px 14px;
  border-left: 4px solid var(--accent-color);
  background-color: var(--bg-subtle);
  color: var(--text-secondary);
}

.markdown-code-pre {
  padding: 12px 14px;
  background-color: #f8fafc;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  overflow-x: auto;
  font-family: var(--font-editor);
  font-size: 13px;
}

.markdown-code-block {
  margin: 12px 0;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  overflow: hidden;
  background-color: #f8fafc;
}

.markdown-code-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 28px;
  padding: 4px 10px;
  border-bottom: 1px solid var(--border-color);
  background-color: #eef2f6;
}

.markdown-code-lang-badge {
  color: var(--text-secondary);
  font-family: var(--font-editor);
  font-size: 11px;
  font-weight: 600;
}

.markdown-code-block .markdown-code-pre {
  margin: 0;
  border: none;
  border-radius: 0;
}

.markdown-alert {
  margin: 12px 0;
  padding: 10px 14px;
  border-left: 4px solid var(--accent-color);
  border-radius: 0 8px 8px 0;
  background-color: #eff6ff;
  color: var(--text-primary);
}

.markdown-alert > *:last-child {
  margin-bottom: 0;
}

.markdown-alert-title {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 700;
}

.markdown-alert-note {
  border-left-color: #2563eb;
  background-color: #eff6ff;
}

.markdown-alert-note .markdown-alert-title {
  color: #1d4ed8;
}

.markdown-alert-tip {
  border-left-color: #16a34a;
  background-color: #f0fdf4;
}

.markdown-alert-tip .markdown-alert-title {
  color: #15803d;
}

.markdown-alert-important {
  border-left-color: #7c3aed;
  background-color: #f5f3ff;
}

.markdown-alert-important .markdown-alert-title {
  color: #6d28d9;
}

.markdown-alert-warning {
  border-left-color: #d97706;
  background-color: #fffbeb;
}

.markdown-alert-warning .markdown-alert-title {
  color: #b45309;
}

.markdown-alert-caution {
  border-left-color: #dc2626;
  background-color: #fef2f2;
}

.markdown-alert-caution .markdown-alert-title {
  color: #b91c1c;
}

details.markdown-details {
  margin: 12px 0;
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background-color: var(--bg-subtle);
}

details.markdown-details > summary {
  cursor: pointer;
  font-weight: 600;
}

.markdown-details-body {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border-color);
}

.markdown-details-body > *:first-child {
  margin-top: 0;
}

.markdown-details-body > *:last-child {
  margin-bottom: 0;
}

mark.markdown-highlight {
  padding: 1px 4px;
  border-radius: 3px;
  background-color: #fef08a;
  color: #0f172a;
}

nav.markdown-toc {
  margin: 12px 0;
  padding: 10px 14px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background-color: var(--bg-subtle);
}

.markdown-toc-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.markdown-toc-item {
  margin: 3px 0;
  font-size: 13px;
}

.markdown-toc-level-2 { padding-left: 14px; }
.markdown-toc-level-3 { padding-left: 28px; }
.markdown-toc-level-4 { padding-left: 42px; }
.markdown-toc-level-5 { padding-left: 56px; }
.markdown-toc-level-6 { padding-left: 70px; }

.katex-html {
  display: none;
}

.katex-display {
  display: block;
  margin: 12px 0;
  text-align: center;
  overflow-x: auto;
}

.hljs { color: #1e293b; }
.hljs-comment, .hljs-quote { color: #64748b; font-style: italic; }
.hljs-keyword, .hljs-selector-tag, .hljs-subst { color: #cf222e; font-weight: 600; }
.hljs-string, .hljs-doctag, .hljs-regexp { color: #0a3069; }
.hljs-title, .hljs-section, .hljs-selector-id { color: #8250df; font-weight: 600; }
.hljs-number, .hljs-literal, .hljs-variable, .hljs-template-variable, .hljs-tag .hljs-attr { color: #0550ae; }
.hljs-type, .hljs-built_in, .hljs-name { color: #953800; }
.hljs-addition { background-color: #dcfce7; color: #166534; }
.hljs-deletion { background-color: #fee2e2; color: #991b1b; }

.markdown-preview-body section.footnotes {
  margin-top: 24px;
  padding-top: 12px;
  border-top: 1px solid var(--border-color);
  font-size: 13px;
  color: var(--text-secondary);
}

.mermaid-pre-container {
  margin: 14px 0;
}

.mermaid-preview-card {
  padding: 16px;
  background-color: var(--bg-subtle);
  border: 1px solid var(--border-color);
  border-radius: 10px;
  overflow-x: auto;
}

.mermaid-svg-container {
  display: flex;
  justify-content: center;
}

.mermaid-svg-container svg {
  max-width: 100%;
  height: auto;
}

.mermaid-error-box {
  padding: 10px 12px;
  border: 1px solid #fecaca;
  border-radius: 6px;
  background-color: #fef2f2;
  color: var(--danger-color);
  font-size: 13px;
}

.mermaid-error-box pre {
  margin: 6px 0 0;
  white-space: pre-wrap;
  font-size: 12px;
}

@media (max-width: 768px) {
  .export-document-shell {
    margin: 0;
    padding: 20px 16px;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }
}

@media print {
  @page {
    margin: 16mm;
  }

  html,
  body {
    background-color: #ffffff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }

  .export-document-shell {
    max-width: none;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }

  .markdown-preview-body h1,
  .markdown-preview-body h2,
  .markdown-preview-body h3 {
    break-after: avoid;
    page-break-after: avoid;
  }

  .markdown-preview-body table,
  .markdown-preview-body blockquote,
  .markdown-code-pre,
  .mermaid-preview-card {
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .markdown-code-pre {
    white-space: pre-wrap;
    word-break: break-word;
    overflow-x: visible;
  }

  .mermaid-preview-card {
    overflow: visible;
  }

  .mermaid-svg-container,
  .mermaid-svg-container * {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
}
`.trim();

/** HTMLテキストおよび属性値向けに特殊文字をエスケープする */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripKnownExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex > 0) {
    return fileName.slice(0, dotIndex);
  }
  return fileName;
}

/** ソースファイルパスとフォールバック名からHTML文書タイトルを作成する */
export function buildExportDocumentTitle(
  sourceFilePath: string | null,
  fallbackTitle: string
): string {
  const baseName = getTabBaseFileName(sourceFilePath, fallbackTitle);
  const stripped = stripKnownExtension(baseName).trim();
  return stripped || 'document';
}

/** ソースファイルパスとフォールバック名から指定拡張子の書き出しファイル名を作成する */
export function buildExportFileName(
  sourceFilePath: string | null,
  fallbackTitle: string,
  extension: string
): string {
  const cleanExt = extension.replace(/^\.+/, '');
  return `${buildExportDocumentTitle(sourceFilePath, fallbackTitle)}.${cleanExt}`;
}

/** ソースファイルパスとフォールバック名から書き出し用HTMLファイル名を作成する */
export function buildHtmlFileName(
  sourceFilePath: string | null,
  fallbackTitle: string
): string {
  return buildExportFileName(sourceFilePath, fallbackTitle, 'html');
}

/** ソースファイルパスとフォールバック名から書き出し用PDFファイル名を作成する */
export function buildPdfFileName(
  sourceFilePath: string | null,
  fallbackTitle: string
): string {
  return buildExportFileName(sourceFilePath, fallbackTitle, 'pdf');
}

/** プレビューDOMを複製し、編集用の操作ボタンを除いたHTML文字列を返す */
export function extractCleanPreviewHtml(previewElement: Element | null): string {
  if (!previewElement) {
    return '';
  }
  const cloned = previewElement.cloneNode(true) as Element;
  for (const button of Array.from(
    cloned.querySelectorAll('.mermaid-edit-float-btn, .markdown-code-copy-btn')
  )) {
    button.remove();
  }
  for (const el of Array.from(cloned.querySelectorAll('[data-source-line]'))) {
    el.removeAttribute('data-source-line');
  }
  return cloned.innerHTML;
}

/** 単一ファイルとして閲覧可能なHTMLドキュメント文字列を生成する */
export function buildExportHtmlDocument({
  title,
  lang,
  bodyHtml,
  proseFontFamily,
  editorFontFamily,
}: ExportHtmlDocumentOptions): string {
  const safeLang = lang === 'en' ? 'en' : 'ja';
  const safeTitle = escapeHtml(title.trim() || 'document');
  const safeProseFont = sanitizeCssFontFamilyValue(
    proseFontFamily ?? '',
    DEFAULT_PROSE_FONT_FAMILY
  );
  const safeEditorFont = sanitizeCssFontFamilyValue(
    editorFontFamily ?? '',
    DEFAULT_EDITOR_FONT_FAMILY
  );
  const fontVariablesCss = [
    ':root {',
    `  --font-prose: ${safeProseFont};`,
    `  --font-editor: ${safeEditorFont};`,
    '}',
  ].join('\n');

  return [
    '<!DOCTYPE html>',
    `<html lang="${safeLang}">`,
    '<head>',
    '  <meta charset="UTF-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `  <title>${safeTitle}</title>`,
    '  <style>',
    fontVariablesCss,
    EXPORT_DOCUMENT_STYLES,
    '  </style>',
    '</head>',
    '<body>',
    '  <main class="export-document-shell">',
    '    <article class="markdown-preview-body">',
    bodyHtml,
    '    </article>',
    '  </main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
