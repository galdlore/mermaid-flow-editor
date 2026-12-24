# Mermaid Flow Editor

[English](README.md) | **日本語**

GUI操作でMarkdown文書と33種類のMermaid図を編集できるエディタです。Windows向け軽量デスクトップアプリ（Go / Wails）および従来版（Electron）、ブラウザから使えるDocker版、[Chromeウェブストア](https://chromewebstore.google.com/detail/mermaid-flow-editor/acglgnfjffdmajcdkhcdgjpbdpfmgcek)で公開中のChrome拡張機能版として利用できます。

詳しい機能と設計の仕様は[機能および設計仕様書](docs/SPECIFICATION.md)にまとめています。

## 主な機能

| 機能分類 | できること |
|---|---|
| 2つの編集モード切替 | スクロール同期に対応した「2ペイン編集」と、数式やアラートもそのまま直接編集できる「見た目編集（WYSIWYG）」を切り替えられます |
| 複数タブとファイルドロップ | 複数ファイルをタブで切り替えでき、`.md`や`.markdown`や`.txt`のドロップで新しいタブを開けます（デスクトップ版は起動中に別ファイルをダブルクリックしても別タブで開きます） |
| 同名ファイルの連番整理 | 同じ名前のファイルを複数開いたときは、`sample (2).md`のように自動で番号を付けて区別します |
| Markdown書式と表・矩形選択 | 見出し、書式クリア（`Ctrl+\`）、表のNotion・Excel風操作と`<br>`セル内改行に加え、2ペイン編集では矩形選択（コピー・切り取り・列貼り付け）やEnterリスト自動継続に対応します |
| 拡張Markdownとアウトライン | KaTeX数式、GitHubアラート5種、折りたたみ、コードハイライトとコピーボタン、`[TOC]`目次と見出しアウトライン、ハイライト・上付き・下付きをプレビューと見た目編集の両方で扱えます |
| 検索・置換と正規表現支援 | 通常検索と正規表現検索（`$1`等の参照置換）に加え、`\n\t`エスケープモードと`\t`/`\n`挿入チップ、GUIビルダー・解説・安全なテスト機能付きの正規表現アシスタントを備えています |
| 33種類のMermaid図GUI編集 | フローチャート、スイムレーン、ツリー、カンバン、円グラフ、XYチャート、構成図、マインドマップ、四象限、シーケンス、クラス、状態遷移、ER、ガント、C4、Gitグラフ、タイムライン、ブロック、レールロード、石川図、ユーザージャーニー、ツリーマップ、ベン図、ウォードリーマップ、クネビン図、要件図、パケット図、イベントモデリング、サンキー、レーダーチャート、バージョン情報、エージェントフロー、ユースケース図に対応し、フローチャートは接続先を自動調整します |
| ファイルメニュー統合と各種出力 | 新規・開く・保存・別名保存・HTML出力・PDF出力・印刷を「ファイル」メニューへ整理して格納しています |
| 暗号化対応クラウド読み書き | 設定画面からOpenCloudやWebDAV、カスタムHTTP APIを登録し、サブフォルダ閲覧、別名保存、パスフレーズ暗号化保持（AES-256-GCM）を行えます |
| 使い方ガイドと設定・フォント | ツールバー右上の設定ボタンから日英表示切替、Tabインデント幅、エディタ用と本文用の個別フォント（HTML・PDF出力反映）、保存先設定を開け、ヘルプボタンから内蔵の使い方ガイドを別タブで開けます |
| モバイル向けレスポンシブUI | スマホ画面では「見た目編集」を初期表示とし、上部の切替欄とタブ一覧シートで快適に操作できます |
| 環境別の保存と印刷 | Windowsネイティブダイアログ（Wails / Electron）、ブラウザの上書き保存、ダウンロード保存、PDF書き出し・印刷に対応します |

## 採用している技術

| 領域 | 使用技術 |
|---|---|
| デスクトップ基盤（軽量版） | Go, Wails v2, Windows WebView2 |
| デスクトップ基盤（従来版） | Electron, electron-builder |
| 画面とビルド | React, TypeScript, Vite |
| 見た目編集（WYSIWYG） | @milkdown/kit |
| 図形と接続のGUI | @xyflow/react |
| 描画・解析・数式・アイコン | mermaid, react-markdown, remark-gfm, remark-math, rehype-katex, rehype-highlight, katex, @eslint-community/regexpp, lucide-react |
| テスト基盤 | node:test, Vitest, Testing Library, jsdom, Go testing |

## セットアップと起動手順

Node.jsがインストールされた環境で、以下のコマンドを順番に実行してください。

```bash
# 依存パッケージのインストール
npm install

# 開発モードでの起動
npm run dev

# 単体テストとUI結合テストの実行
npm test

# 型検査と本番ビルドの実行
npm run build
```

別PCでクローンした環境を再現する場合は、`npm install`または`npm ci`を使用してください。

### Windows向け軽量デスクトップ版（Go / Wails）のビルド手順

Windows 11向けの単体実行ファイル（約20MB）を作成する場合は、Go（[wails/go.mod](wails/go.mod)に記載のバージョン）をインストールしたうえで、Wails CLIを導入してください。ビルドにはWindows標準のWebView2ランタイムを利用します。

```bash
# Wails CLIのインストール
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.2

# Goバックエンドの単体テストを実行
npm run test:wails

# 軽量デスクトップ版のビルド
npm run build:wails
```

ルートの`wailsbuild.bat`を実行しても同じビルドを行えます。完了すると`wails/build/bin/mermaid-markdown-editor.exe`が出力されます。

`.md`や`.markdown`ファイルをダブルクリックで開けるようにしたい場合は、`wails/register-file-association.bat`を実行してください。ユーザー単位のレジストリ（`HKCU`）へ登録するため管理者権限は不要です。解除するときは`wails/unregister-file-association.bat`を実行します。ポータブル配布ZIPを展開した場合は、同じフォルダ内の実行ファイルへそのまま関連付けられます。アプリをすでに開いている状態で別の`.md`ファイルをダブルクリックした場合も、単一インスタンス連携により既存ウィンドウの新しいタブで開きます。

### Windows向け従来版（Electron）のビルド手順

従来のElectron版インストーラを作成する場合は、次のコマンドを実行してください。環境によってはインストール時にElectronの実行スクリプト承認を求められる場合があるため、その際は`npm install-scripts approve electron`を実行したあと再度インストールを行ってください。

```bash
# Windows向けインストーラの作成
npm run dist
```

## ショートカットキー

| キー操作 | 実行される動作 |
|---|---|
| `Ctrl + N` / `Alt + N` | 新規タブを作成する（通常ブラウザタブでは`Alt+N`または`Ctrl+Alt+N`） |
| `Ctrl + O` | Markdownファイルを開く |
| `Ctrl + S` | 上書き保存する（設定時はクラウドへも同期保存） |
| `Ctrl + Shift + S` | 名前を付けて保存する |
| `Ctrl + P` | 印刷またはPDFとして保存する |
| `Ctrl + F` / `Ctrl + H` | 検索バーを開く / 置換欄を展開して開く |
| `Ctrl + B` / `I` / `E` / `K` / `Shift + X` | 2ペイン編集で太字・斜体・インラインコード・リンク・打ち消し線を切り替える |
| `Ctrl + \` | 書式をクリアする |
| `Alt + ドラッグ` / `Alt + Shift + 矢印` | 2ペイン編集で矩形選択する（選択中は`Ctrl+C`/`X`/`V`でコピー・切り取り・列貼り付け、矩形モード時はドラッグや`Shift+矢印`のみでも選択可能） |
| `Escape` | 開いているメニュー、モーダル、タブ一覧シート、矩形選択を閉じる |

## Chrome拡張機能としての導入手順

公式の公開ページとして[Chromeウェブストア](https://chromewebstore.google.com/detail/mermaid-flow-editor/acglgnfjffdmajcdkhcdgjpbdpfmgcek)から直接インストールできます。追加したあとは、Chromeのツールバーにある拡張機能アイコンを押すと専用タブでエディタ画面が立ち上がります。

### ローカルビルドからの手動導入

開発中の変更を手元のブラウザで試す場合は、Chrome拡張機能パッケージをローカルでビルドして読み込むこともできます。

```bash
# Chrome拡張機能パッケージの作成
npm run build:extension
```

ストアへ提出するZIPファイルまで一括で作成したい場合は、ルートにある`extensionbuild.bat`を実行してください。処理が終わると直下に`manifest.json`を含む`mermaid-flow-editor-extension.zip`が出力されます。コマンドが成功すると、`dist-extension`フォルダへも必要なファイル一式が出力されます。次にChromeのアドレスバーへ`chrome://extensions`と入力して拡張機能管理画面を開いてください。画面右上のデベロッパーモードを有効にしたあと、「パッケージ化されていない拡張機能を読み込む」から`dist-extension`フォルダを選ぶと導入が完了します。ツールバーの拡張機能アイコンを押すと、専用タブでエディタ画面が立ち上がります。

### バージョン管理とWindows版の自動リリース手順

Windows版アプリとChrome拡張機能のバージョンは、プロジェクト直下の`package.json`で一元管理します。`chrome/build-extension.ts`と`wails/sync-frontend.mjs`はビルド時に`package.json`の`version`を自動で読み込み、`dist-extension/manifest.json`と`wails/wails.json`へそれぞれ反映します。`npm run build:extension`や`extensionbuild.bat`、`npm run build:wails`や`wailsbuild.bat`を実行すると、最新の番号が組み込まれます。

GitHub上での自動リリースは、バージョン差分検知方式を採用しています。`package.json`の`version`を新しい番号（例として`1.2.0`）へ書き換えて`main`ブランチへプッシュすると、`.github/workflows/release-windows.yml`が起動します。既存のタグに`v<バージョン>`が存在しない場合、GitHub Actions上でWails版ポータブルZIP（`mermaid-markdown-editor-wails-v<バージョン>-windows-amd64.zip`、実行ファイル本体と関連付けバッチ2本を同梱）、従来版Electronインストーラ、Chrome拡張機能ZIPの3種類をビルドし、タグ作成とGitHub Releaseへの公開まで自動で進みます。

## Docker（Raspberry Piサーバ対応）での起動手順

Webブラウザから利用できる静的配信版として、Dockerコンテナで起動できます。`node:22-alpine`と`nginx:1.27-alpine`をベースにしているため、PC（x86_64）だけでなくRaspberry Pi（ARM64 / ARMv7）でもそのままビルドと実行が可能です。

他の一般的なサービスや開発用ポート（3000、8080、9000など）と重複しにくいよう、初期設定の公開ポートには`18420`を割り当てています。

```bash
# コンテナのビルドとバックグラウンド起動
docker compose up -d --build
```

起動後はブラウザから`http://<サーバのIPアドレス>:18420`へアクセスしてください。公開ポートを変更したい場合は、環境変数`APP_PORT`を指定して起動します。

```bash
APP_PORT=18421 docker compose up -d
```

### Dockge（事前ビルド済みイメージ）での起動手順

GitHub Actionsにより、`main`ブランチへプッシュすると`linux/amd64`および`linux/arm64`向けのイメージがGitHub Container Registry（GHCR）へ公開されます。Dockgeで管理する場合は、新しいスタックの作成画面へ以下の内容を入力してください。

```yaml
services:
  mermaid-editor:
    image: ghcr.io/galdlore/mermaid-flow-editor:latest
    container_name: mermaid-flow-editor
    ports:
      - "18420:80"
    restart: unless-stopped
```
