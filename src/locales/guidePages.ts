import type { Language } from './types';

export type GuidePageId =
  | 'index'
  | 'markdown-showcase'
  | 'regex-guide'
  | 'mermaid-and-workflow';

export const GUIDE_PAGE_FILE_NAMES: Record<GuidePageId, Record<Language, string>> = {
  index: {
    ja: '使い方ガイド.md',
    en: 'Usage-Guide.md',
  },
  'markdown-showcase': {
    ja: 'Markdown表現ガイド.md',
    en: 'Markdown-Showcase.md',
  },
  'regex-guide': {
    ja: '正規表現・検索ガイド.md',
    en: 'Regex-Search-Guide.md',
  },
  'mermaid-and-workflow': {
    ja: 'Mermaid図・連携ガイド.md',
    en: 'Mermaid-and-Workflow.md',
  },
};

export function resolveBuiltInGuidePageFromHref(href: string): GuidePageId | null {
  const withoutHash = href.trim().split('#')[0] ?? '';
  const withoutQuery = withoutHash.split('?')[0] ?? '';
  const normalized = withoutQuery.replace(/^(?:\.\/|\/)+/, '').toLowerCase();

  switch (normalized) {
    case 'guide.md':
      return 'index';
    case 'markdown-showcase.md':
      return 'markdown-showcase';
    case 'regex-guide.md':
      return 'regex-guide';
    case 'mermaid-and-workflow.md':
      return 'mermaid-and-workflow';
    default:
      return null;
  }
}

export function getGuidePageFileName(pageId: GuidePageId, lang: Language): string {
  return GUIDE_PAGE_FILE_NAMES[pageId][lang];
}

export const GUIDE_MARKDOWN_SHOWCASE_JA = `# 標準・拡張Markdown表現ガイド

[使い方ガイドへ戻る](./guide.md) / [検索・正規表現ガイドへ](./regex-guide.md) / [Mermaid図と連携へ](./mermaid-and-workflow.md)

[TOC]

## 1. 見出しとテキスト装飾

ツールバーのメニューから、見出しH1からH6、太字、斜体、打ち消し線、インラインコード、ハイライト、上付き文字、下付き文字を挿入できます。2ペイン編集では \`Ctrl+B\`、\`Ctrl+I\`、\`Ctrl+E\`、\`Ctrl+K\`、\`Ctrl+Shift+X\` のショートカットで囲みと解除を切り替えられます。

- **太字**、*斜体*、~~打ち消し線~~、\`inlineCode()\`
- ==ハイライト強調==、面積の表現 x^2^、化学式の表現 H~2~O、補足付きの脚注[^1]

### 見出し階層 3 のサンプル

#### 見出し階層 4 のサンプル

##### 見出し階層 5 のサンプル

###### 見出し階層 6 のサンプル

> [!TIP]
> ツールバー右上のアウトラインボタンを開くと、このページ内の全見出し階層が一覧表示され、クリックするだけで編集位置へジャンプできます。

## 2. 数式表示（KaTeX）

文中のインライン数式 $E = mc^2$ と、独立したブロック数式を遅延読込のKaTeXで描画します。

$$
\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}
$$

## 3. GitHub形式のアラート（5種類）

ツールバーの「拡張Markdown記法を挿入」ボタンから5種類のコールアウトを1クリックで追加できます。

> [!NOTE]
> 補足情報や前提条件を伝えるときに使います。

> [!TIP]
> 作業を効率化するヒントやおすすめの操作を記載します。

> [!IMPORTANT]
> 見落とせない重要なルールや仕様上の制約を示します。

> [!WARNING]
> 注意が必要な変更や事前に確認すべき事項を伝えます。

> [!CAUTION]
> 破壊的な操作や危険を伴う手順への注意喚起に使います。

## 4. 安全な折りたたみとコードブロック

<details>
<summary>折りたたみブロック（クリックで展開・スクリプトは実行されません）</summary>

折りたたみの内部でも **強調**、リスト、表、数式などのMarkdownをそのまま記述できます。HTML直書き用の危険なパーサは使わず、\`<details>\` だけを安全な構造へ変換しています。

</details>

言語指定付きのコードブロックにはシンタックスハイライトとコピーボタンが付きます。見た目編集モードではヘッダのプルダウンから言語を切り替えられます。

\`\`\`typescript
interface ExportTarget {
  fileName: string;
  includeMath: boolean;
}

export function buildTargetLabel(target: ExportTarget): string {
  return \`\${target.fileName} (math=\${String(target.includeMath)})\`;
}
\`\`\`

\`\`\`bash
# コード枠内のシャープ行はアウトラインパネルの見出しへ混入しません
npm run build
\`\`\`

---

## 5. 表操作と水平区切り線

2ペイン編集で表の中にカーソルを置くと、編集欄ヘッダに左揃え・中央揃え・右揃え・行追加・列追加・幅整形ボタンが現れます。セル内では \`Tab\` と \`Shift+Tab\` で移動できます。

| 機能 | 記法例 | 出力HTMLでの扱い |
| :--- | :---: | ---: |
| ハイライト | \`==強調==\` | \`<mark>\` |
| 上付き・下付き | \`x^2^\` / \`H~2~O\` | \`<sup>\` / \`<sub>\` |
| 単体HTML出力 | コピーボタン除外 | オフラインMathML対応 |

[^1]: ツールバーの脚注アイコンから連番提案付きで参照と末尾の定義行を同時に追加できます。
`;

export const GUIDE_MARKDOWN_SHOWCASE_EN = `# Standard & Extended Markdown Showcase

[Back to Usage Guide](./guide.md) / [Regex & Search Guide](./regex-guide.md) / [Mermaid & Workflow](./mermaid-and-workflow.md)

[TOC]

## 1. Headings and Inline Formats

Use the toolbar to insert H1 to H6 headings, bold, italic, strikethrough, inline code, highlights, superscript, subscript, and footnotes. In Split Mode, press \`Ctrl+B\`, \`Ctrl+I\`, \`Ctrl+E\`, \`Ctrl+K\`, or \`Ctrl+Shift+X\` to wrap or unwrap selections.

- **Bold**, *Italic*, ~~Strikethrough~~, \`inlineCode()\`
- ==Highlighted text==, square term x^2^, chemical formula H~2~O, and footnote reference[^1]

### Heading Level 3 Sample

#### Heading Level 4 Sample

##### Heading Level 5 Sample

###### Heading Level 6 Sample

> [!TIP]
> Toggle the Outline button in the top-right toolbar to browse all headings across this page and jump straight to any section in either editor mode.

## 2. Math Equations (KaTeX)

Render inline math such as $E = mc^2$ and centered block equations with lazy-loaded KaTeX rendering.

$$
\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}
$$

## 3. GitHub-Style Alerts (All 5 Types)

Insert any of the five callout styles with one click from the Extended Markdown menu in the toolbar.

> [!NOTE]
> Useful background context or prerequisites for readers.

> [!TIP]
> Helpful shortcuts and productivity tips for everyday editing.

> [!IMPORTANT]
> Key rules or requirements users should not miss.

> [!WARNING]
> Actions or behaviors that require extra attention before proceeding.

> [!CAUTION]
> High-risk operations or potentially destructive side effects.

## 4. Safe Collapsible Sections & Code Blocks

<details>
<summary>Expandable details section (scripts stay safely escaped)</summary>

Markdown formatting such as **bold text**, lists, tables, and formulas works inside collapsible blocks. Only \`<details>\` and \`<summary>\` are transformed via AST rules without enabling raw HTML execution.

</details>

Code blocks with a language tag include syntax highlighting and a one-click copy button in both Preview and Visual Mode.

\`\`\`typescript
interface ExportTarget {
  fileName: string;
  includeMath: boolean;
}

export function buildTargetLabel(target: ExportTarget): string {
  return \`\${target.fileName} (math=\${String(target.includeMath)})\`;
}
\`\`\`

\`\`\`bash
# Comments inside fenced code blocks are ignored by the heading outline
npm run build
\`\`\`

---

## 5. Tables & Horizontal Rules

Place your cursor inside any Markdown table in Split Mode to reveal column alignment, row/column insertion, and table auto-formatting controls. Press \`Tab\` or \`Shift+Tab\` to move between cells.

| Feature | Syntax Example | Export Behavior |
| :--- | :---: | ---: |
| Highlight | \`==text==\` | \`<mark>\` |
| Sup / Sub | \`x^2^\` / \`H~2~O\` | \`<sup>\` / \`<sub>\` |
| Standalone HTML | Copy buttons stripped | Offline MathML ready |

[^1]: Use the footnote button in the toolbar to insert both the reference marker and the bottom definition automatically.
`;

export const GUIDE_REGEX_JA = `# 検索・置換と正規表現アシスタントガイド

[使い方ガイドへ戻る](./guide.md) / [Markdown表現ガイドへ](./markdown-showcase.md) / [Mermaid図と連携へ](./mermaid-and-workflow.md)

[TOC]

## 1. エディタ内での検索と置換

\`Ctrl+F\` で検索バー、\`Ctrl+H\` で置換欄を開けます。2ペイン編集モードと見た目編集モードの両方でリアルタイム検索、前後ジャンプ、単一置換、一括置換に対応しています。

| 検索オプション | 役割 |
|---|---|
| \`Aa\` | 大文字と小文字を区別して一致させます |
| \`\\b\` | 単語の境界単位で一致させます |
| \`.*\` | 正規表現モードを有効にします |
| \`m\` | 複数行モードとして \`^\` と \`$\` を各行頭に効かせます |
| \`s\` | ドット記号 \`.\` が改行文字にも一致するようにします |

正規表現モードの置換欄では、\`$1\` や \`$<name>\` によるキャプチャグループ展開、一致全体を示す \`$&\`、リテラルの \`$$\`、および \`\\n\` や \`\\t\` のエスケープ文字を利用できます。

## 2. 正規表現アシスタントの使い方

検索バーにある「正規表現支援」ボタンを押すと、専用の正規表現アシスタントダイアログが開きます。

1. ブロック組み立てタブでは、固定文字列、数字、空白、文字クラス、選択肢、キャプチャグループ、先読み・後読みなどをブロック単位で積み上げて式を生成できます。
2. プリセットから一般的なMarkdown見出し、リンク、日付、ログ日時抽出、URL抽出などを1クリックで読み込めます。
3. 構文解説・注意点タブでは、入力した正規表現をASTレベルで分解し、日本語と英語の両方で意味・落とし穴（貪欲マッチの巻き込みやReDoSの危険性、未エスケープのドットなど）を診断します。
4. パターンの評価と置換プレビューはWeb Worker上でタイムアウト付きで実行されるため、複雑なパターンを試してもエディタ本体が固まりません。

## 3. この文書でそのまま試せる練習用データ

このタブを開いたまま \`Ctrl+F\` または正規表現アシスタント（「現在の文書」モード）を開くと、下のサンプルを対象に検索や置換プレビューを試せます。

\`\`\`text
INFO: 2026-12-01 09:00:00 boot completed
ERROR: 2026-12-01 09:15:42 timeout connecting to cache
WARN: retry scheduled at 2026-12-01 09:16:00
参考リンク: [設計書](./design.md) と [仕様一覧](specs/overview.md)
設定値: "alpha", "beta", "gamma"
\`\`\`
`;

export const GUIDE_REGEX_EN = `# Find, Replace & Regex Assistant Guide

[Back to Usage Guide](./guide.md) / [Markdown Showcase](./markdown-showcase.md) / [Mermaid & Workflow](./mermaid-and-workflow.md)

[TOC]

## 1. In-Editor Find & Replace

Press \`Ctrl+F\` to open the Find bar or \`Ctrl+H\` to expand Replace controls. Real-time highlighting, next/previous navigation, single replace, and replace-all work seamlessly in both Split Mode and Visual Mode.

| Option | Behavior |
|---|---|
| \`Aa\` | Match uppercase and lowercase characters strictly |
| \`\\b\` | Match whole words at word boundaries |
| \`.*\` | Enable ECMAScript regular expression matching |
| \`m\` | Multiline mode so \`^\` and \`$\` match each line |
| \`s\` | DotAll mode so \`.\` also matches newline characters |

In regex mode, replacements expand capture groups such as \`$1\` and \`$<name>\`, full matches via \`$&\`, literal \`$$\`, and escape sequences like \`\\n\` and \`\\t\`.

## 2. Using the Regex Assistant

Click "Regex Assistant" in the Find & Replace bar to build, understand, and test expressions visually.

1. In the Block Builder tab, combine literals, character classes, quantifiers, capture groups, and lookarounds without memorizing syntax.
2. Load built-in presets for Markdown headings, links, YYYY-MM-DD dates, log timestamps, quoted strings, and URLs.
3. Switch to Explain & Pitfalls to inspect an AST breakdown, summary, and pitfall warnings (such as greedy \`.*\` capture, unescaped dots, and nested quantifier ReDoS risks) in English or Japanese.
4. Matching and replacement previews execute inside a timeout-protected Web Worker so heavy backtracking never freezes the editor UI.

## 3. Practice Snippets in This Tab

Keep this tab open, launch \`Ctrl+F\` or the Regex Assistant in Document mode, and test patterns directly against these lines.

\`\`\`text
INFO: 2026-12-01 09:00:00 boot completed
ERROR: 2026-12-01 09:15:42 timeout connecting to cache
WARN: retry scheduled at 2026-12-01 09:16:00
References: [Design Doc](./design.md) and [API Spec](specs/overview.md)
Values: "alpha", "beta", "gamma"
\`\`\`
`;

export const GUIDE_MERMAID_WORKFLOW_JA = `# 33種類のMermaid図と連携・ショートカットガイド

[使い方ガイドへ戻る](./guide.md) / [Markdown表現ガイドへ](./markdown-showcase.md) / [検索・正規表現ガイドへ](./regex-guide.md)

[TOC]

## 1. GUI編集に対応している全33種類のMermaid図

ツールバーの「Mermaid図をGUI作成」から新規作成できるほか、プレビュー上の図をクリックするとGUIエディタが開きます。手書きのMermaidコードも各図表コンバータで読み取れます。

| カテゴリ | 対応している図の種類 |
|---|---|
| フロー・構造 | フローチャート、スイムレーン図、ツリービュー、ブロック図、アーキテクチャ図、C4図、パケット図、エージェントフロー |
| 設計・モデリング | シーケンス図、クラス図、状態遷移図、ER図、要件図、イベントモデリング図、ユースケース図 |
| 計画・思考整理 | ガントチャート、カンバン、タイムライン、ユーザージャーニー図、マインドマップ、ウォードリーマップ、クネビン図 |
| チャート・分析 | 円グラフ、XYチャート、四象限チャート、サンキー図、レーダーチャート、ツリーマップ、ベン図、石川図、レールロード図、Gitグラフ、バージョン情報 |

下のシーケンス図では、カード右上のボタンから参加者やメッセージを追加・編集できます。

\`\`\`mermaid
sequenceDiagram
  actor User as 編集者
  participant Editor as Flow Editor
  participant Preview as プレビュー
  User->>Editor: Markdownと図を入力
  Editor->>Preview: リアルタイム描画と数式変換
  User->>Editor: HTML出力 / クラウド保存
\`\`\`

## 2. ファイル間のMarkdownリンクとクラウド保存

ローカルファイルやOpenCloud上の別ファイルへのリンクを記載すると、2ペインプレビューのクリックまたは見た目編集の \`Ctrl+クリック\`（Macは \`Cmd+クリック\`）でアプリ内の別タブへ開けます。

| リンク形式 | 記述例 |
|---|---|
| 同じフォルダのファイル | \`[設計書](./design.md)\` |
| サブフォルダのファイル | \`[API仕様](specs/api.md)\` |
| 親フォルダのファイル | \`[目次へ戻る](../index.md)\` |
| OpenCloudのSpaceルート基準 | \`[トップ](/docs/index.md)\` |
| OpenCloud WebDAVフルURL | \`[別Spaceメモ](https://cloud.example.com/dav/spaces/<space-id>/memo.md)\` |

設定画面（歯車ボタン）の上部から日本語・英語の表示切替とTabインデント幅（2または4スペース）を変更でき、OpenCloud / WebDAV / カスタムHTTP API連携とAES-256-GCMによるパスフレーズ暗号化保持も設定可能です。

## 3. キーボードショートカット一覧

| 操作 | ショートカット |
|---|---|
| 新規タブを作成 | \`Ctrl+N\`（ブラウザ環境は \`Alt+N\` / \`Ctrl+Alt+N\`） |
| ローカルファイルを開く | \`Ctrl+O\` |
| 上書き保存 / 別名保存 | \`Ctrl+S\` / \`Ctrl+Shift+S\` |
| 印刷またはPDF保存 | \`Ctrl+P\` |
| 検索 / 置換を開く | \`Ctrl+F\` / \`Ctrl+H\` |
| 2ペイン書式（太字・斜体・コード・リンク・打ち消し） | \`Ctrl+B\` / \`Ctrl+I\` / \`Ctrl+E\` / \`Ctrl+K\` / \`Ctrl+Shift+X\` |
| モーダル・メニューを閉じる | \`Escape\` |
`;

export const GUIDE_MERMAID_WORKFLOW_EN = `# 33 Mermaid Diagrams, Sync & Shortcuts Guide

[Back to Usage Guide](./guide.md) / [Markdown Showcase](./markdown-showcase.md) / [Regex & Search Guide](./regex-guide.md)

[TOC]

## 1. All 33 Mermaid Diagram Types with Visual GUI Editors

Create diagrams from "Create Mermaid Diagram" in the toolbar, or click any diagram card to open its interactive canvas and inspector. Hand-written Mermaid code is also parsed back into GUI editors automatically.

| Category | Supported Diagram Types |
|---|---|
| Flow & Architecture | Flowchart, Swimlane, Tree View, Block, Architecture, C4, Packet, Agentflow |
| Software & Systems | Sequence, Class, State, ER, Requirement, Event Modeling, Use Case |
| Planning & Strategy | Gantt, Kanban, Timeline, User Journey, Mindmap, Wardley Map, Cynefin |
| Charts & Analysis | Pie, XY Chart, Quadrant, Sankey, Radar, Treemap, Venn, Ishikawa, Railroad, Git Graph, Info |

Click the edit button on the sequence diagram below to try adding participants or messages visually.

\`\`\`mermaid
sequenceDiagram
  actor User as Author
  participant Editor as Flow Editor
  participant Preview as Live Preview
  User->>Editor: Write Markdown and diagrams
  Editor->>Preview: Render SVG, KaTeX, and alerts
  User->>Editor: Export HTML / Sync to Cloud
\`\`\`

## 2. Document Links, Cloud Sync & Settings

Relative links to other \`.md\` files open inside the editor (click in Preview, or \`Ctrl+Click\` / \`Cmd+Click\` in Visual Mode), switching to the existing tab if already open.

| Link Target | Markdown Example |
|---|---|
| Same folder | \`[Design Doc](./design.md)\` |
| Subfolder | \`[API Spec](specs/api.md)\` |
| Parent folder | \`[Back to Index](../index.md)\` |
| OpenCloud Space root | \`[Top](/docs/index.md)\` |
| OpenCloud full WebDAV URL | \`[Cross-Space Note](https://cloud.example.com/dav/spaces/<space-id>/memo.md)\` |

Open Settings (gear icon) to switch UI language (English / Japanese), pick Tab indentation (2 or 4 spaces), or configure OpenCloud, WebDAV, or custom HTTP API sync with optional AES-256-GCM passphrase-encrypted credential storage.

## 3. Keyboard Shortcuts

| Action | Shortcut |
|---|---|
| New Tab | \`Ctrl+N\` (\`Alt+N\` / \`Ctrl+Alt+N\` in browsers) |
| Open File | \`Ctrl+O\` |
| Save / Save As | \`Ctrl+S\` / \`Ctrl+Shift+S\` |
| Print / Export PDF | \`Ctrl+P\` |
| Find / Replace | \`Ctrl+F\` / \`Ctrl+H\` |
| Split Formatting (Bold, Italic, Code, Link, Strike) | \`Ctrl+B\` / \`Ctrl+I\` / \`Ctrl+E\` / \`Ctrl+K\` / \`Ctrl+Shift+X\` |
| Close Active Modal / Menu | \`Escape\` |
`;
