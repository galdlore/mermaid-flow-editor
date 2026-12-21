# Mermaid Flow Editor 機能および設計仕様書

## 1. システム概要

Mermaid Flow Editorは、Markdown文書の編集と33種類のMermaid図のGUI作成を1つの画面に統合したエディタアプリケーションです。単一のReactおよびTypeScriptコードベースから、4つの配布形態と外部埋め込みモードを構築できます。

| 実行環境 | 基盤技術 | 特徴と用途 |
|---|---|---|
| Windowsデスクトップアプリ（軽量版） | Go / Wails v2 + Windows WebView2 (`wails/`) | 単体実行ファイル（約20MB）で動作し、`src/utils/wailsBridge.ts`経由でOS標準ダイアログ、直接保存、Go側HTTP・WebDAV通信、`SingleInstanceLock`による別タブ起動に対応しています |
| Windowsデスクトップアプリ（従来版） | Electron (`electron-builder` / NSIS) | OS標準のファイル選択ダイアログ、直接上書き保存、PDF書き出し、`remote:request`IPC経由の通信に対応しています |
| Webアプリケーション | Docker (`node:22-alpine` / `nginx:1.27-alpine`) | ARM64環境を含むサーバで静的配信し、PCやスマートフォンから利用できます |
| Chrome拡張機能 | Manifest V3 (`chrome/build-extension.ts`) | 専用タブで起動し、クラウド接続時は`optional_host_permissions`で対象オリジンのみ許可を求めます |
| 外部アプリ埋め込みモード | iframe通信 (`src/hooks/useEmbedBridge.ts`) | ホストアプリからの文書読み込みと保存通知に対応します（詳細は[EMBED_INTEGRATION.md](EMBED_INTEGRATION.md)に記載） |

## 2. 編集モードと画面仕様

### 2.1 デスクトップ表示（画面幅 769px 以上）

ツールバーのモード切替ボタンから、2ペイン編集モードと見た目編集モードを切り替えられます。選択したモードは`localStorage`の`mermaid-flow-editor:editor-mode`に保持され、初回アクセス時は2ペイン編集が選ばれます。

| モード名 | 画面構成 | 主な操作と補助機能 |
|---|---|---|
| 2ペイン編集モード (`split`) | 左側にMarkdown入力欄、右側にライブプレビューを表示 | 書式ショートカットと書式クリア（`Ctrl+\`）、矩形選択モード、左右スクロール同期、表編集補助バーとTabセル移動、セル内`<br>`改行、リスト自動継続、Tabインデントを利用できます |
| 見た目編集モード (`wysiwyg`) | `@milkdown/kit`による単一ペインのWYSIWYGエディタを表示 | 見出しや拡張Markdown（数式・アラート・折りたたみ・`[TOC]`等）の直接編集とライブ描画、Notion・Excel風の表操作とセル内改行、ブロックメニュー、スラッシュコマンド、リンク編集ポップオーバーに対応します |

### 2.2 モバイル表示（画面幅 768px 以下）

狭い画面で編集領域を確保するため、2ペイン並列表示をせず上部タブによる単一ペイン切替を行います。初回アクセス時の表示は見た目編集モードとなり、上部のスイッチから「見た目編集」「編集」「プレビュー」を切り替えられます。ファイル名ボタンから開くタブ一覧シートを用意し、アウトラインパネルを開いた場合はエディタ上部に縦積みで配置します。

### 2.3 ツールバー構成と遅延読込

`src/components/Toolbar.tsx`は「ファイル」メニューに基本操作（新規、開く、保存、別名保存）、クラウド操作（開く、保存、別名保存）、出力（HTML出力、PDF出力、印刷）をまとめています。編集操作ボタンとしては見出しH1〜H3とH4〜H6ドロップダウン、太字、斜体、打ち消し線、インラインコード、書式クリア（`Ctrl+\`）、リンク、クラウド文書リンク、画像挿入、箇条書き、番号付きリスト、タスクリスト、引用、言語指定付きコードブロック、脚注、水平区切り線、拡張Markdownメニュー、表挿入、Mermaid新規作成、矩形選択モード切替を配置しました。

ツールバー右端の補助エリアでは開いているタブ一覧ボタン、見出しアウトライン切替、検索・置換ボタン、設定ボタン、使い方ガイドボタンを提供します。表示言語の英語・日本語切替、Tabインデント幅、フォント設定、クラウド保存設定は`SettingsModal`内で一元管理する構成です。

初期読み込みを軽量化するため、`MermaidModal`、`SettingsModal`、`CloudBrowserModal`、`RegexAssistantModal`、`WysiwygEditor`、`MarkdownPreviewPane`は`React.lazy`で遅延読み込みしています。各モーダルは`ModalErrorBoundary`で囲み、読み込みや描画のエラー発生時に画面全体が停止しないよう保護します。

### 2.4 2ペイン編集の補助機能

2ペイン編集のテキストエリアでは、入力や編集の効率を高める補助機能を組み込んでいます。

`src/utils/markdownTabIndent.ts`は、設定画面で選んだ2または4スペース幅によるTabインデント増減を単一行と複数選択行の両方に適用します。`src/utils/markdownListContinue.ts`は、箇条書き、タスクリスト、番号付きリストで`Enter`を押したときに次行へ記号や連番を補完し、後続の番号付きリストを自動で振り直します。空のリスト行で`Enter`を押すとリストを抜けて後続を`1.`から振り直し、コードフェンス内やIME変換中は発動しない仕様です。

書式ショートカットとして`Ctrl+B`（太字）、`Ctrl+I`（斜体）、`Ctrl+E`（インラインコード）、`Ctrl+K`（リンク）、`Ctrl+Shift+X`（打ち消し線）を実装しました。同じ記号で囲まれた状態から再度実行すると記号を外すトグル動作を行い、`Ctrl+K`実行時にURLを選択していた場合はそのURLをリンク先として自動設定します。さらに`src/utils/markdownClearFormatting.ts`により、`Ctrl+\`やツールバーの書式クリアボタンで選択範囲のMarkdown装飾をまとめて解除できます。

表編集では`src/utils/markdownTableHelper.ts`により、カーソルがMarkdown表内にある間だけ編集欄ヘッダに左揃え・中央揃え・右揃え・行追加・列追加・整形ボタンを表示します。セル内の`Tab`と`Shift+Tab`による前後セル移動や末尾からの新規行追加、さらに`src/utils/remarkTableCellBr.ts`を通じた表セル内`<br>`改行のプレビューおよびHTML書き出し表示にも対応します。

スクロール位置は`src/utils/splitScrollSync.ts`が折り返し行数を計算し、プレビューヘッダーのトグルが有効な間は左右ペインを連動して追従させます。

矩形選択（カラム選択）は`src/utils/rectangularSelection.ts`と`src/components/MarkdownEditor.tsx`が担います。ツールバーや分割ヘッダーの矩形選択ボタン、`Alt+ドラッグ`、`Alt+Shift+矢印`（矩形選択モード中は通常のドラッグと`Shift+矢印`）で矩形範囲を指定できます。背景レイヤーで矩形範囲をハイライトしつつ`N行 × M桁`バッジを表示し、全角文字・タブ幅・サロゲートペア・CRLFを保った矩形コピー（`Ctrl+C`またはコピーボタン）、切り取り（`Ctrl+X`）、削除、複数行の列貼り付けを行えます。

### 2.5 見た目編集モード（WYSIWYG）の仕様

実装は`src/components/WysiwygEditor.tsx`および`src/components/wysiwyg/`配下のモジュールが担います。Milkdownのプラグイン構成は`commonmark`、`gfm`、`history`、`listener`、`block`、`cursor`に加え、カスタムNodeViewプラグイン、拡張Markdownプラグイン、検索装飾プラグイン、リンク操作プラグイン、表操作プラグイン、スラッシュメニュープラグインです。

| 補助モジュール | 主な役割 |
|---|---|
| `src/components/wysiwyg/extendedMarkdown.ts` | KaTeXインライン・ブロック数式のライブ描画とクリック編集ポップオーバー、GitHub形式アラート5種、折りたたみブロック、目次`[TOC]`、ハイライト・上付き・下付き文字のMilkdownスキーマと入力規則・直列化を担います |
| `src/components/wysiwyg/mermaidNodeView.ts` | `mermaid`コードブロックをGUI編集ボタン付きSVGカードとして表示し、通常コードブロックには言語選択プルダウンとコピーボタンを配置します |
| `src/components/wysiwyg/WysiwygBlockMenus.tsx` | 行頭の「+」メニューや「/」入力から標準ブロック、H4〜H6、脚注、区切り線、Mermaid図を挿入でき、左端ハンドルから移動・複製・削除を実行します |
| `src/components/wysiwyg/WysiwygTableControls.tsx` | 表へのホバーおよびカーソル移動に連動してNotion風の行・列操作メニュー（挿入・複製・削除・列配置変更）を表示し、Excel風の`Tab`/`Enter`セル移動と`Ctrl+Enter`/`Alt+Enter`（`<br>`）によるセル内改行にも対応します |
| `src/components/wysiwyg/WysiwygLinkPopover.tsx` | リンククリック時にプレビュー・編集・リンク解除ポップオーバーを開き、`Ctrl+クリック`で別タブまたは外部ブラウザを開きます |
| `src/components/wysiwyg/editorCommands.ts` | ツールバーやアウトラインパネルからの見出しジャンプ（`scrollToHeading`）、書式クリア（`Ctrl+\`）、数式や拡張ブロック挿入（`insertExtendedBlock`）を実行します |

WYSIWYGと2ペイン編集の往復でMarkdown構文が壊れないよう、`remarkGFMPlugin`に`singleTilde: false`を指定して下付き文字の誤変換を防いでいます。また、`src/utils/remarkExtendedMarkdown.ts`の`extendedMarkdownTextRemarkHandler`により、`[TOC]`マーカーやGitHubアラートの`[!NOTE]`記法、単一チルダへ不要なバックスラッシュが付く現象を抑止しています。外部値の再読込による不要な`isDirty`化も抑止済みです。

## 3. 標準・拡張Markdownおよびアウトライン仕様

### 3.1 標準Markdown挿入機能

`Toolbar.tsx`と`MarkdownEditor.tsx`および`src/utils/markdownFootnotes.ts`により、見出しH4〜H6、インラインコード、画像、言語指定付きコードブロック、脚注（`[^1]`）、水平区切り線をメニューから挿入できます。水平区切り線は前後の空行を自動調整し、直前の行がSetext見出しとして誤解釈される現象を防ぎます。

画像挿入ポップオーバーは外部URL、相対パス、および2MB以下のローカル画像ファイル（PNG、JPEG、GIF、WEBPのData URL化）を受け付けます。`validateImageSrc`によって`javascript:`などの危険なスキーム、制御文字、`//`始まりのプロトコル相対URL、およびスクリプトを含みうるSVGのData URLを拒否する設計です。

### 3.2 拡張Markdown描画とアウトライン

`src/components/MarkdownPreviewPane.tsx`は`react-markdown`上で次のプラグインを組み合わせ、2ペインプレビューと書き出しHTMLを描画します。また、見た目編集モードでも`src/components/wysiwyg/extendedMarkdown.ts`および`src/utils/remarkTableCellBr.ts`により同等の拡張記法の表示と直接編集に対応しています。

| 機能 | 記法・UI | 実装モジュールと安全な処理方針 |
|---|---|---|
| 数式表示 | `$...$` / `$$...$$` | `remark-math`と`rehype-katex`を用い、`katex/dist/katex.min.css`はプレビューと見た目編集の双方で遅延読み込みします |
| GitHub形式アラート | `> [!NOTE]` 等5種 | `remarkGithubAlerts`がNOTE、TIP、IMPORTANT、WARNING、CAUTIONを検出し、`div.markdown-alert`へ変換します |
| 安全な折りたたみ | `<details><summary>` | `remarkSafeDetails`が`rehype-raw`を使わずにASTレベルで変換し、`onclick`等の任意属性や`<script>`は実行せず文字列化します |
| コードハイライトとコピー | 言語付きコード枠 | `rehype-highlight`に`plainText: ['mermaid']`と`detect: false`を設定し、Mermaid描画を保護したままコピーボタンを提供します |
| 目次自動生成とアウトライン | `[TOC]` と見出し一覧 | `remarkTocAndHeadingIds`が見出しID付与と目次生成を担い、`src/components/OutlinePanel.tsx`から両編集モードの見出し位置へ移動します |
| インライン装飾 | `==強調==` / `^上付き^` / `~下付き~` | `remarkExtendedInline`と`[remarkGfm, { singleTilde: false }]`を併用し、`~~取り消し線~~`や脚注`[^1]`と衝突しないよう解析します |
| 表セル内改行 | `<br>` | `src/utils/remarkTableCellBr.ts`によりプレビューやHTML出力で表セル内の`<br>`を改行として描画します |

見出し抽出を担当する`src/utils/markdownOutline.ts`は、コードフェンス内の`#`行を除外し、重複見出しには`-1`、`-2`の連番を付与します。CRLFとLFが混在する文書でも行単位でバイト位置を計算するため、2ペイン編集欄での選択位置がずれません。

## 4. 検索・置換および正規表現アシスタント仕様

### 4.1 エディタ内検索・置換

`src/components/FindReplaceBar.tsx`は`Ctrl+F`（検索）および`Ctrl+H`（置換展開）でエディタ上部に開きます。`src/utils/searchReplace.ts`が検索エンジンを提供し、2ペイン編集だけでなく`src/components/wysiwyg/searchPlugin.ts`を通じて見た目編集モード内のリアルタイムハイライト、前後移動、単一置換、一括置換にも対応します。

検索オプションとして大文字小文字の区別、単語単位、正規表現モード、複数行モード（`m`）、ドット改行一致（`s`）に加え、`\n\t`エスケープモード（`useEscape`）を切り替えられます。`\n\t`モードは正規表現モードとは排他で動作し、`expandEscapeSequences`により`\t`、`\n`、`\r`、`\\`だけを展開しつつ正規表現メタ文字や`$1`は文字どおり扱います。検索欄と置換欄の横には`\t`および`\n`のクイック挿入チップを配置し、見た目編集モードで置換するときはコードブロック外の`\n`をProseMirrorの`hardbreak`ノードへ変換します。正規表現置換時は`$1`や`$<name>`などのキャプチャグループ、`$&`、`$$`、`\n`、`\t`を展開でき、2ペイン一括置換直後はテーブル判定状態も更新します。

### 4.2 正規表現アシスタント

検索バーの専用ボタンから`src/components/RegexAssistantModal.tsx`を開くと、正規表現の組み立て・構文解説・動作テストを1つの画面で行えます。

`src/utils/regex/builder.ts`と`presets.ts`がアンカーや数量子などを選ぶGUIビルダーとプリセット集を担当します。`explainer.ts`は`@eslint-community/regexpp`のASTパーサを用いて入力パターンのトークン分解解説と落とし穴警告（空白や全角スペース混入、意図しない貪欲一致など）を日本語および英語で提示します。パターンテストと置換プレビューは`src/utils/regex/tester.ts`および静的モジュールWeb Worker（`regexWorker.ts`）上で実行され、バックトラッキング等で時間がかかる場合はタイムアウトで強制終了してメインUIのフリーズを防ぎます。Blob URLやインラインスクリプトを使わないため、Chrome拡張機能とNginxの厳格なCSP下でもそのまま動作します。

## 5. 複数タブ管理とドキュメントリンク仕様

タブ制御の純粋ロジックは`src/utils/documentTabs.ts`、UIは`src/components/TabBar.tsx`が担当します。各タブは`id`、`filePath`、`content`、`isDirty`、`remoteFileName`、`isGuide`を保持し、`localStorage`（`mermaid-flow-editor:tabs-v1`）へ350msデバウンス付きで永続化されます。ページ離脱時は`beforeunload`と`pagehide`で即時保存し、旧キー`mermaid-flow-editor:draft`からの移行にも対応します。ツールバーからは内蔵の使い方ガイド（`src/locales/guidePages.ts`）も別タブとして開けます。

開いているタブ間で表示名が重複した場合は`computeTabDisplayTitles`により`(2)`、`(3)`の番号を拡張子直前へ付与します。`.md`、`.markdown`、`.txt`のドロップは複数ファイル同時受付に対応し、Chromium系ブラウザでは上書き保存用ハンドルも引き継ぎます。デスクトップ版ではWailsの`SingleInstanceLock`（`wails/main.go`、`wails/app.go`、`wails/launch_args.go`）とElectronの`second-instance`処理により、起動済みウィンドウがある状態で別の`.md`や`.markdown`ファイルをダブルクリックしても既存ウィンドウの新規タブとして開きます。また、`src/hooks/useMarkdownLinkNavigation.ts`と`src/utils/markdownLinks.ts`により、プレビューや見た目編集でローカルやクラウド上の相対Markdownリンクをクリックすると対応ファイルを探して別タブで開きます。

## 6. ローカル入出力・HTML/PDF出力・フォント設定・クラウド保存・セキュリティ設計

入出力処理は`src/utils/fileAdapter.ts`と`src/utils/htmlExport.ts`、フォント管理は`src/utils/fontSettings.ts`、リモート保存は`src/utils/remoteStorage.ts`と`src/hooks/useCloudStorage.ts`が担います。

| 操作 | Wails（軽量デスクトップ）環境 | Electron（従来版）環境 | ブラウザ / Chrome拡張環境 |
|---|---|---|---|
| ローカル開く・保存・別名保存 | `wailsBridge.ts`経由のGo側OSダイアログと直接書込 | `window.electronAPI`経由のOSダイアログと許可パス書込 | File System Access API（未対応時はinput/Blobフォールバック） |
| HTML出力 | Go側保存ダイアログ経由で単体HTML保存 | 保存ダイアログ経由で単体HTML保存 | File System Access APIまたはダウンロード保存 |
| PDF出力・印刷 | WebView2の`window.print()`と`@media print`でPDF保存 | `printToPDF`で直接PDF書込（印刷は`window.print()`） | `window.print()`と`@media print`スタイルでPDF保存 |
| クラウド開く・一覧・フォルダ作成・保存 | Goバックエンド経由のHTTP/WebDAV通信 | `remote:request`IPCでメインプロセスからHTTP/WebDAV通信 | `fetch()`＋Chrome拡張時は`optional_host_permissions`の動的取得 |

`extractCleanPreviewHtml`（`htmlExport.ts`）はプレビューDOMから`.mermaid-edit-float-btn`と`.markdown-code-copy-btn`を取り除いたうえで、アラート、折りたたみ、シンタックスハイライト用CSSを埋め込んだ単体HTMLを生成します。書き出しHTMLでは外部フォントファイルへ依存しないよう`.katex-html`を非表示にし、KaTeXが同梱する`.katex-mathml`を用いてオフラインでも標準ブラウザ上で数式が描画される仕組みです。

### 6.1 フォント設定

`src/utils/fontSettings.ts`は「エディタ・コード用」と「本文・プレビュー・見た目編集用」のフォント設定を管理し、`localStorage`の`mermaid-flow-editor:font-settings`へ保存します。設定画面では組み込みプリセットと端末内のカスタムフォント名を個別に選択でき、プレビュー確認に加えて本文用フォントを`htmlExport.ts`のHTML出力や印刷・PDF出力へも反映します。

### 6.2 クラウド設定と認証情報の暗号化

OpenCloud/Nextcloud等のWebDAV（`PROPFIND`一覧、`GET`読込、`PUT`保存、`MKCOL`フォルダ作成）と汎用HTTP API（`PUT`/`POST`）に対応しています。認証情報は初期状態ではメモリ上のみに保持し、永続化を選んだ場合だけ`src/utils/secretCrypto.ts`でユーザー入力パスフレーズからPBKDF2-SHA256（210,000回反復）とAES-256-GCMで暗号化して`mermaid-flow-editor:remote-secret-v1`へ保存します。非同期保存の完了時は保存開始時点と現在の本文が一致する場合だけ`isDirty`を`false`へ戻し、保存中の追記内容が未保存状態から外れるのを防ぎます。

### 6.3 セキュリティ対策

Electronでは`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`を有効化し、`remote:request`IPCでも`http:`/`https:`URL、許可メソッド、10MB上限を検証します。Markdown描画では`rehype-raw`を使用せず、`<script>`等の生HTMLはそのままテキストとしてエスケープします。画像URLは`http(s):`またはラスター画像Data URLのみを許可し、Mermaid描画は`src/utils/mermaidRender.ts`で`securityLevel: 'strict'`と`DOMParser`サニタイズ、最大64件のLRUキャッシュを適用します。CSPは`script-src 'self'`（Chrome拡張）、`object-src 'none'`、`form-action 'none'`、`frame-ancestors 'none'`（Nginx側）を設定し、正規表現テスト用Web Workerを含めて動的コード評価を排除しています。

## 7. Mermaid図 GUIエディタ仕様

文書内の```` ```mermaid ````ブロックは`src/utils/markdownMermaidBlocks.ts`でCommonMarkフェンス規則に沿って抽出・置換されます。GUIの座標や設定メタデータは`src/utils/mermaidEnvelope.ts`を通じて`%% @gui-state: <JSON>`コメント行へ保持しつつ、コメントなしの手書きMermaidコードも各コンバータが解析します。フローチャートでは`src/utils/flowchart/edgeHandles.ts`と`src/components/MermaidCanvas.tsx`がノードの位置関係に応じてエッジの接続ハンドルを自動ルーティングします。

対応している図の種類は、フローチャート、スイムレーン図（`swimlane-beta`）、ツリービュー（`treeView-beta`）、カンバン、円グラフ、XYチャート（`xychart-beta`）、アーキテクチャ図（`architecture-beta`）、マインドマップ、四象限チャート、シーケンス図、クラス図、状態遷移図、ER図、ガントチャート、C4図（`C4Context`等）、Gitグラフ（`gitGraph`）、タイムライン（`timeline`）、ブロック図（`block-beta`）、レールロード図（`railroad-beta`等4方言）、石川図（`ishikawa-beta`）、ユーザージャーニー図（`journey`）、ツリーマップ（`treemap-beta`）、ベン図（`venn-beta`）、ウォードリーマップ（`wardley-beta`）、クネビン図（`cynefin-beta`）、要件図（`requirementDiagram`）、パケット図（`packet-beta`）、イベントモデリング図（`eventmodeling`）、サンキー図（`sankey-beta`）、レーダーチャート（`radar-beta`）、バージョン情報（`info`）、エージェントフロー（`agentflow` / `agentflow-beta`）、ユースケース図（`usecase`）の全33種類です。

## 8. ショートカット・テストおよびCI/CD仕様

### 8.1 キーボードショートカット

グローバルショートカット（`src/hooks/useGlobalShortcuts.ts`）と2ペイン編集内ショートカットは次のとおりです。

| キー操作 | 動作内容 |
|---|---|
| `Ctrl + N` / `Alt + N` | 新規タブを作成（ブラウザ環境では`Alt+N`または`Ctrl+Alt+N`も使用可能） |
| `Ctrl + O` | ローカルのMarkdownファイルを開く |
| `Ctrl + S` / `Ctrl + Shift + S` | 上書き保存 / 名前を付けて保存 |
| `Ctrl + P` | 印刷またはPDF書き出し |
| `Ctrl + F` / `Ctrl + H` | 検索バーを開く / 置換欄を展開して開く |
| `Ctrl + B` / `I` / `E` / `K` / `Shift + X` | 2ペイン編集での太字・斜体・インラインコード・リンク・打ち消し線の挿入と解除 |
| `Ctrl + \` | 選択範囲またはカーソル位置の書式をクリア |
| `Alt + ドラッグ` / `Alt + Shift + 矢印` | 2ペイン編集での矩形選択（矩形選択モード中は通常のドラッグや`Shift + 矢印`、選択中は`Ctrl + C`/`X`/`V`でコピー・切り取り・列貼り付け） |
| `Tab` / `Enter` / `Shift・Ctrl・Alt + Enter` / `Ctrl + Shift + Enter` | 見た目編集の表内で次セルへ移動 / 次行の先頭列へ移動 / セル内改行 / 表の下に段落を追加 |
| `Escape` | 開いているモーダル、ドロップダウンメニュー、タブ一覧シート、矩形選択を閉じる・解除 |

### 8.2 ローカルコマンドとGitHub Actions

| コマンド | 処理内容 |
|---|---|
| `npm run dev` | Vite開発サーバとElectronアプリを同時起動します |
| `npm test` | `npm run test:unit`（`node --test "src/utils/*.test.ts"`）と`npm run test:ui`（`vitest run`）を連続実行します |
| `npm run test:wails` | `wails/`配下のGoテスト（`go test ./...`）を実行します |
| `npm run build` | 型検査（`tsc --noEmit`）、Electronコンパイル（`compile:electron`）、Vite本番ビルドを実行します |
| `npm run build:wails` | 型検査・Viteビルドのあとフロント資産を同期し、`wails/build/bin/mermaid-markdown-editor.exe`を生成します |
| `npm run dist` | `npm run build`のあと`electron-builder --publish never`で`release/`へNSISインストーラを出力します |
| `npm run build:extension` | Chrome拡張機能用にビルドし、`dist-extension/manifest.json`へバージョンと`optional_host_permissions`を反映します |

GitHub Actionsでは`.github/workflows/ci.yml`（`test-and-build`でのテスト・Electron/Vite・Chrome拡張ビルド検証、および`wails-windows-build`での`npm run test:wails`・`npm run build:wails`検証）、`docker-publish.yml`（`linux/amd64`と`linux/arm64`コンテナイメージのGHCR公開）、`release-windows.yml`（`package.json`のバージョン更新を契機としたWailsポータブルZIP・Electronインストーラ・Chrome拡張ZIPのGitHub Release公開）を運用しています。

## 9. ディレクトリ構成

| パス | 役割 |
|---|---|
| `src/components/` | UIコンポーネント群（ツールバー、タブバー、設定モーダル、クラウドブラウザ、検索置換バー、正規表現モーダル、アウトラインパネル、各エディタ、33種類の図用キャンバス・インスペクタ、`ModalErrorBoundary`、`wysiwyg/`サブモジュール） |
| `src/diagrams/` | 33種類の図表プラグイン・個別データ型定義・遅延読み込みレジストリ |
| `src/hooks/` | 状態・操作フック群（`useDocumentTabs`, `useLocalFileActions`, `useCloudStorage`, `useCloudDocumentActions`, `useMarkdownLinkNavigation`, `useEmbedBridge`, `useGlobalShortcuts`） |
| `src/styles/` | 分割CSS群（`base-editor.css`, `wysiwyg-editor.css`, `find-replace.css`, `modal-dialogs.css`, `modals.css`, `diagrams.css`, `diagrams/*.css`, `responsive-print.css`） |
| `src/utils/` | Markdown解析・補助（`remarkExtendedMarkdown.ts`, `remarkTableCellBr.ts`, `markdownOutline.ts`, `markdownTableHelper.ts`, `markdownClearFormatting.ts`, `splitScrollSync.ts`, `rectangularSelection.ts`, `markdownFootnotes.ts`, `codeLanguages.ts`, `searchReplace.ts`）、正規表現エンジン（`regex/`）、フォント設定（`fontSettings.ts`）、Wails連携（`wailsBridge.ts`）、33種類の図コンバータ・ルーティング（`flowchart/edgeHandles.ts`）、クラウド・暗号化・ファイル出力・単体テスト群 |
| `src/locales/` | 日本語（`ja.ts`, `ja/*.ts`）・英語（`en.ts`, `en/*.ts`）・使い方ガイドおよびヘルプテンプレート（`guidePages.ts`, `templates.ts`）・型定義（`types.ts`, `types/*.ts`） |
| `src/types/` | 33種類の図データモデル統合型およびファイルI/O・Electron API型定義（`editor.ts`） |
| `src/test/` | Vitest用jsdomセットアップ（`setupVitest.ts`） |
| `wails/` | Go / Wails軽量デスクトップ版のメイン・単一インスタンス引数解析（`main.go`, `app.go`, `launch_args.go`）・同期/ビルドスクリプト・Windows関連付けバッチ |
| `electron/` | Electronメインプロセス（`main.ts`）およびプリロード（`preload.ts`） |
| `chrome/` | Chrome拡張機能のバックグラウンドスクリプト（`background.ts`）およびビルドスクリプト（`build-extension.ts`） |
| `docker/` | 静的配信用Nginx設定ファイル（`nginx.conf`） |
| `docs/` | 仕様書（`SPECIFICATION.md`）、埋め込み統合仕様（`EMBED_INTEGRATION.md`）、プライバシーポリシー（`privacy.html`）、ストア紹介テキスト（`STORE_LISTING_EN.md`, `STORE_LISTING_JA.md`） |
