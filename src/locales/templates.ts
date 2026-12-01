import type { Language } from './types';
import {
  getGuidePageFileName,
  GUIDE_MARKDOWN_SHOWCASE_EN,
  GUIDE_MARKDOWN_SHOWCASE_JA,
  GUIDE_MERMAID_WORKFLOW_EN,
  GUIDE_MERMAID_WORKFLOW_JA,
  GUIDE_PAGE_FILE_NAMES,
  GUIDE_REGEX_EN,
  GUIDE_REGEX_JA,
  resolveBuiltInGuidePageFromHref,
  type GuidePageId,
} from './guidePages';

export type { GuidePageId } from './guidePages';
export {
  getGuidePageFileName,
  GUIDE_PAGE_FILE_NAMES,
  resolveBuiltInGuidePageFromHref,
} from './guidePages';

export const APP_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim().length > 0
    ? __APP_VERSION__.trim()
    : 'dev';

export const INITIAL_MARKDOWN_JA = `# Mermaid Flow Editor 使い方ガイド (v${APP_VERSION})

Mermaid Flow Editorは、Markdown文書と33種類のMermaid図をGUI操作で作成・編集できる複数タブ対応エディタです。ツールバー右上の「？」ボタンからいつでもこのガイドを開き直せます。

[TOC]

## 1. ガイドページ一覧（リンクをクリックして別タブで体験）

機能別の詳しい解説やデモ用サンプルは、用途ごとのガイドページへ分けています。リンクをクリックするとアプリ内の別タブでそのまま開けます。

> [!TIP]
> 2ペインプレビューでは通常のクリック、見た目編集モードでは \`Ctrl+クリック\`（Macは \`Cmd+クリック\`）を押すとリンク先を新しいタブで開けます。

| ガイドページ | 試せる内容 |
|---|---|
| [標準・拡張Markdown表現ガイド](./markdown-showcase.md) | H1〜H6、KaTeX数式、GitHub形式アラート5種、折りたたみ、ハイライト、コードコピー、表編集バー、脚注 |
| [検索・置換と正規表現アシスタント](./regex-guide.md) | Ctrl+F/Ctrl+Hによる検索置換、正規表現GUIビルダー、日英AST構文解説、安全なテスト実行 |
| [33種類のMermaid図と連携ガイド](./mermaid-and-workflow.md) | 全33種類の図表一覧、シーケンス図サンプル、WebDAV・OpenCloud同期、全ショートカット一覧 |

## 2. 2つの編集モードと最新機能

ツールバーから「見た目編集」と「2ペイン編集」をいつでも切り替えられます。

1. **見た目編集モード**: 記号を手書きせずに見出しや表を入力できます。行頭の「+」や「/」から要素を追加し、表セル選択時は行・列の操作ハンドルも現れます。
2. **2ペイン編集モード**: \`Ctrl+B/I/E/K/Shift+X\` による書式トグル、リストのEnter自動継続、\`Tab\` による表セル移動と整形バーを利用できます。
3. **アウトラインと設定**: ツールバー右上のアウトラインボタンで見出し階層へ即座に移動でき、歯車ボタンの設定画面上部から日本語と英語を切り替えられます。

## 3. Mermaid図をGUIで組み立てる

下の図の右上にある「この図をGUIで編集」ボタンを押すか、ツールバーの「Mermaid図をGUI作成」から専用エディタを開けます。

\`\`\`mermaid
flowchart TD
  node_1(["開始"])
  style node_1 fill:#eff6ff,stroke:#475569,color:#0f172a
  node_2{"編集方法を選ぶ"}
  node_3["見た目編集で作成"]
  style node_3 fill:#f0fdf4,stroke:#475569,color:#0f172a
  node_4["2ペインで調整"]
  style node_4 fill:#fefce8,stroke:#475569,color:#0f172a
  node_1 -->|"GUI中心"| node_2
  node_2 -->|"記号なし"| node_3
  node_2 -->|"原文も確認"| node_4
%% @gui-state: {"direction":"TD","nodes":[{"id":"node_1","label":"開始","shape":"stadium","color":"#eff6ff","position":{"x":180,"y":30}},{"id":"node_2","label":"編集方法を選ぶ","shape":"diamond","color":"#ffffff","position":{"x":185,"y":145}},{"id":"node_3","label":"見た目編集で作成","shape":"rect","color":"#f0fdf4","position":{"x":40,"y":290}},{"id":"node_4","label":"2ペインで調整","shape":"rect","color":"#fefce8","position":{"x":310,"y":290}}],"edges":[{"id":"edge_1","source":"node_1","target":"node_2","label":"GUI中心","lineType":"arrow"},{"id":"edge_2","source":"node_2","target":"node_3","label":"記号なし","lineType":"arrow"},{"id":"edge_3","source":"node_2","target":"node_4","label":"原文も確認","lineType":"arrow"}]}
\`\`\`

## 4. クリックで試せるチェックリスト

見た目編集モードでは、下のチェックボックスをクリックするだけで状態を切り替えられます。

- [x] 「ファイル」メニューから新規・開く・保存・単体HTML出力（数式対応）・PDF出力を試す
- [ ] 上の各ガイドページへのリンクをクリックし、複数タブと相対リンク遷移を体験する
- [ ] ツールバーの「拡張Markdown記法」やアウトラインボタン、\`Ctrl+F\` の検索・正規表現アシスタントを試す
- [ ] 設定画面（歯車ボタン）から英語・日本語の切替や暗号化対応OpenCloud・WebDAV保存を設定する
`;

export const INITIAL_MARKDOWN_EN = `# Mermaid Flow Editor Usage Guide (v${APP_VERSION})

Mermaid Flow Editor is a multi-tab editor for writing Markdown documents and building 33 types of Mermaid diagrams visually. Click the "?" button in the top-right toolbar anytime to reopen this guide.

[TOC]

## 1. Multi-Page Guide Directory (Try In-App Document Links)

Detailed walkthroughs and interactive examples are split across dedicated pages. Click any link below to open that guide in a new tab right inside the app.

> [!TIP]
> Click links directly in Split Preview, or hold \`Ctrl+Click\` (\`Cmd+Click\` on macOS) in Visual Mode to open linked guide tabs.

| Guide Page | What You Can Try |
|---|---|
| [Standard & Extended Markdown Showcase](./markdown-showcase.md) | H1–H6, KaTeX math, all 5 GitHub alerts, collapsible blocks, highlights, code copy, table helper, footnotes |
| [Find, Replace & Regex Assistant](./regex-guide.md) | Ctrl+F/Ctrl+H search and replace, visual regex builder, bilingual AST explanations, safe Worker test runner |
| [33 Mermaid Diagrams & Workflow Guide](./mermaid-and-workflow.md) | Full 33-diagram list, sequence diagram example, OpenCloud/WebDAV sync, keyboard shortcuts |

## 2. Dual Editing Modes & Highlights

Switch freely between Visual Mode and 2-Pane Split Mode from the toolbar.

1. **Visual Mode**: Edit formatted text directly without typing raw syntax. Use "+" or "/" at any line start to insert blocks, and manage table rows/columns with floating handles.
2. **2-Pane Split Mode**: Use \`Ctrl+B/I/E/K/Shift+X\` unwrap-capable shortcuts, automatic list continuation, \`Tab\` table cell navigation, and the inline table alignment/format bar.
3. **Outline & Settings**: Toggle the Outline button in the top-right to jump to headings across either mode, or open Settings (gear icon) to switch between English and Japanese.

## 3. Build Mermaid Diagrams Visually

Click "Edit Diagram in GUI" on the diagram card below or "Create Mermaid Diagram" in the toolbar to launch the visual builder.

\`\`\`mermaid
flowchart TD
  node_1(["Start"])
  style node_1 fill:#eff6ff,stroke:#475569,color:#0f172a
  node_2{"Choose Mode"}
  node_3["Write in Visual GUI"]
  style node_3 fill:#f0fdf4,stroke:#475569,color:#0f172a
  node_4["Refine in Split Mode"]
  style node_4 fill:#fefce8,stroke:#475569,color:#0f172a
  node_1 -->|"Flexible"| node_2
  node_2 -->|"No syntax"| node_3
  node_2 -->|"Raw Markdown"| node_4
%% @gui-state: {"direction":"TD","nodes":[{"id":"node_1","label":"Start","shape":"stadium","color":"#eff6ff","position":{"x":180,"y":30}},{"id":"node_2","label":"Choose Mode","shape":"diamond","color":"#ffffff","position":{"x":185,"y":145}},{"id":"node_3","label":"Write in Visual GUI","shape":"rect","color":"#f0fdf4","position":{"x":40,"y":290}},{"id":"node_4","label":"Refine in Split Mode","shape":"rect","color":"#fefce8","position":{"x":310,"y":290}}],"edges":[{"id":"edge_1","source":"node_1","target":"node_2","label":"Flexible","lineType":"arrow"},{"id":"edge_2","source":"node_2","target":"node_3","label":"No syntax","lineType":"arrow"},{"id":"edge_3","source":"node_2","target":"node_4","label":"Raw Markdown","lineType":"arrow"}]}
\`\`\`

## 4. Quick Start Checklist

In Visual Mode, click any checkbox below to toggle its state.

- [x] Use the File menu for New, Open, Save, standalone HTML export (with offline math), and PDF export
- [ ] Click the guide links above to experience multi-tab in-app Markdown navigation
- [ ] Try the Extended Markdown menu, Heading Outline panel, and \`Ctrl+F\` Regex Assistant
- [ ] Open Settings (gear icon) to switch UI language or set up AES-256-GCM encrypted OpenCloud / WebDAV sync
`;

export function getGuidePageContent(pageId: GuidePageId, lang: Language): string {
  switch (pageId) {
    case 'markdown-showcase':
      return lang === 'ja' ? GUIDE_MARKDOWN_SHOWCASE_JA : GUIDE_MARKDOWN_SHOWCASE_EN;
    case 'regex-guide':
      return lang === 'ja' ? GUIDE_REGEX_JA : GUIDE_REGEX_EN;
    case 'mermaid-and-workflow':
      return lang === 'ja' ? GUIDE_MERMAID_WORKFLOW_JA : GUIDE_MERMAID_WORKFLOW_EN;
    case 'index':
    default:
      return lang === 'ja' ? INITIAL_MARKDOWN_JA : INITIAL_MARKDOWN_EN;
  }
}

export function getInitialMarkdownByLang(lang: Language): string {
  return getGuidePageContent('index', lang);
}

const ALL_GUIDE_PAGE_IDS: readonly GuidePageId[] = [
  'index',
  'markdown-showcase',
  'regex-guide',
  'mermaid-and-workflow',
];

export function isBuiltInGuideContent(content: string): boolean {
  return ALL_GUIDE_PAGE_IDS.some(
    (pageId) =>
      content === getGuidePageContent(pageId, 'ja') ||
      content === getGuidePageContent(pageId, 'en')
  );
}
