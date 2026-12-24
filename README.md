# Mermaid Flow Editor

**English** | [日本語](README.ja.md)

A GUI-based editor for Markdown documents and 33 types of Mermaid diagrams. Available as a lightweight Windows desktop app (Go / Wails), a legacy desktop app (Electron), a browser-accessible Docker app, and a Chrome extension on the [Chrome Web Store](https://chromewebstore.google.com/detail/mermaid-flow-editor/acglgnfjffdmajcdkhcdgjpbdpfmgcek).

For detailed feature and architecture documentation, see the [Feature and Design Specification (Japanese)](docs/SPECIFICATION.md).

## Key Features

| Category | Capabilities |
|---|---|
| Dual editing modes | Switch between scroll-synced **Split Edit** (two-pane Markdown + preview) and **Visual Edit** (WYSIWYG), where math expressions and alerts can be edited directly |
| Multi-tab & file drop | Manage multiple files in tabs and open new tabs by dropping `.md`, `.markdown`, or `.txt` files (desktop builds also open double-clicked files in a new tab of the running window) |
| Duplicate filename numbering | Automatically distinguishes multiple open files with the same name using numbered suffixes such as `sample (2).md` |
| Markdown formatting, tables & rectangular selection | Headings, clear formatting (`Ctrl+\`), Notion/Excel-style table controls with `<br>` cell line breaks, plus rectangular (column) selection (copy, cut, column paste) and automatic list continuation on Enter in Split Edit |
| Extended Markdown & outline | KaTeX math, all 5 GitHub alerts, collapsible `<details>` blocks, syntax-highlighted code blocks with copy buttons, `[TOC]` table of contents, heading outline, highlight, superscript, and subscript in both Preview and Visual Edit |
| Search, replace & regex assistant | Plain-text and regex search/replace (including backreferences like `$1`), `\n\t` escape mode with `\t`/`\n` insertion chips, and a regex assistant with a GUI builder, explainer, and safe tester |
| GUI editing for 33 Mermaid diagram types | Supports Flowchart, Swimlane, Tree, Kanban, Pie Chart, XY Chart, Architecture, Mindmap, Quadrant, Sequence, Class, State, ER, Gantt, C4, Git Graph, Timeline, Block, Railroad, Ishikawa, User Journey, Treemap, Venn, Wardley Map, Cynefin, Requirement, Packet, Event Modeling, Sankey, Radar Chart, Info, Agent Flow, and Use Case diagrams, with automatic flowchart handle routing |
| Unified File menu & exports | Consolidates New, Open, Save, Save As, Export HTML, Export PDF, and Print under the **File** menu |
| Encrypted cloud sync | Configure OpenCloud, WebDAV, or custom HTTP APIs in Settings for subfolder browsing, Save As, and passphrase-encrypted credential storage (AES-256-GCM) |
| Built-in guide, settings & fonts | Open Settings from the top-right toolbar button to switch UI language (English/Japanese), change Tab indent width, choose separate fonts for editor and prose (applied to HTML/PDF exports), and configure cloud storage; open the built-in user guide in a new tab from the Help button |
| Responsive mobile UI | Defaults to Visual Edit on narrow mobile screens, with a top pane switcher and a tab list sheet for comfortable navigation |
| Platform-aware save & print | Supports native Windows dialogs (Wails / Electron), in-browser overwrite save, file download, PDF export, and printing |

## Tech Stack

| Area | Technologies |
|---|---|
| Desktop runtime (lightweight) | Go, Wails v2, Windows WebView2 |
| Desktop runtime (legacy) | Electron, electron-builder |
| UI & build | React, TypeScript, Vite |
| Visual editor (WYSIWYG) | @milkdown/kit |
| Diagram GUI canvas | @xyflow/react |
| Rendering, parsing, math & icons | mermaid, react-markdown, remark-gfm, remark-math, rehype-katex, rehype-highlight, katex, @eslint-community/regexpp, lucide-react |
| Testing | node:test, Vitest, Testing Library, jsdom, Go testing |

## Setup & Running Locally

With Node.js installed, run the following commands in order:

```bash
# Install dependencies
npm install

# Start in development mode
npm run dev

# Run unit and UI integration tests
npm test

# Type-check and run the production build
npm run build
```

When reproducing the environment on another machine, use `npm install` or `npm ci`.

### Building the Lightweight Windows Desktop App (Go / Wails)

To build the standalone Windows 11 executable (~20 MB), install Go (the version specified in [wails/go.mod](wails/go.mod)) and the Wails CLI. The app uses the built-in Windows WebView2 runtime.

```bash
# Install Wails CLI
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.2

# Run Go backend unit tests
npm run test:wails

# Build the lightweight desktop app
npm run build:wails
```

You can also run `wailsbuild.bat` at the repository root to perform the same build. The compiled binary is written to `wails/build/bin/mermaid-markdown-editor.exe`.

To open `.md` and `.markdown` files by double-clicking them, run `wails/register-file-association.bat`. It registers entries under the per-user registry (`HKCU`), so administrator privileges are not required. To undo the association, run `wails/unregister-file-association.bat`. When using the portable distribution ZIP, it associates files directly with the executable in the same folder. Double-clicking another `.md` file while the app is already running opens it in a new tab of the existing window via single-instance handoff.

### Building the Legacy Windows Desktop App (Electron)

To build the legacy Electron installer, run the following command. Depending on your environment, you may be prompted to approve Electron's install scripts; if so, run `npm install-scripts approve electron` and install again.

```bash
# Build the Windows installer
npm run dist
```

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + N` / `Alt + N` | Create a new tab (in regular browser tabs, use `Alt+N` or `Ctrl+Alt+N`) |
| `Ctrl + O` | Open a Markdown file |
| `Ctrl + S` | Save (also syncs to cloud storage when configured) |
| `Ctrl + Shift + S` | Save As |
| `Ctrl + P` | Print or save as PDF |
| `Ctrl + F` / `Ctrl + H` | Open Find bar / open with Replace expanded |
| `Ctrl + B` / `I` / `E` / `K` / `Shift + X` | Toggle bold, italic, inline code, link, or strikethrough in Split Edit |
| `Ctrl + \` | Clear formatting |
| `Alt + Drag` / `Alt + Shift + Arrow` | Rectangular selection in Split Edit (use `Ctrl+C`/`X`/`V` to copy, cut, or column-paste; in rectangular mode, plain drag or `Shift+Arrow` also works) |
| `Escape` | Close open menus, modals, the tab list sheet, or rectangular selection |

## Installing as a Chrome Extension

You can install the official release directly from the [Chrome Web Store](https://chromewebstore.google.com/detail/mermaid-flow-editor/acglgnfjffdmajcdkhcdgjpbdpfmgcek). After adding it, click the extension icon in the Chrome toolbar to launch the editor in a dedicated tab.

### Manual Installation from a Local Build

To test local changes in your browser, build and load the unpacked Chrome extension package:

```bash
# Build the Chrome extension package
npm run build:extension
```

To also produce the store submission ZIP file in one step, run `extensionbuild.bat` at the repository root. When finished, `mermaid-flow-editor-extension.zip` (containing `manifest.json`) is generated in the root directory, and the unpacked files are written to `dist-extension`. Open `chrome://extensions` in Chrome, enable **Developer mode** in the top-right corner, click **Load unpacked**, and select the `dist-extension` folder. Click the toolbar icon to open the editor in its own tab.

### Version Management & Automated Windows Releases

The version number for both the Windows apps and the Chrome extension is managed centrally in `package.json` at the repository root. During builds, `chrome/build-extension.ts` and `wails/sync-frontend.mjs` automatically read `version` from `package.json` and update `dist-extension/manifest.json` and `wails/wails.json`, respectively. Running `npm run build:extension`, `extensionbuild.bat`, `npm run build:wails`, or `wailsbuild.bat` embeds the latest version automatically.

GitHub automated releases detect version changes. When you bump `version` in `package.json` (for example, to `1.2.0`) and push to the `main` branch, `.github/workflows/release-windows.yml` runs. If no `v<version>` tag exists yet, GitHub Actions builds all three artifacts—the Wails portable ZIP (`mermaid-markdown-editor-wails-v<version>-windows-amd64.zip`, bundling the executable and both file-association scripts), the legacy Electron installer, and the Chrome extension ZIP—then creates the tag and publishes a GitHub Release automatically.

## Running with Docker (Raspberry Pi Supported)

You can deploy the editor as a static web app inside a Docker container. Because the image is based on `node:22-alpine` and `nginx:1.27-alpine`, it builds and runs on both desktop PCs (`x86_64`) and Raspberry Pi (`ARM64` / `ARMv7`).

To avoid collisions with common services and development ports (`3000`, `8080`, `9000`, etc.), the default exposed port is `18420`.

```bash
# Build and start the container in the background
docker compose up -d --build
```

Once running, open `http://<server-ip>:18420` in your browser. To use a different port, set the `APP_PORT` environment variable:

```bash
APP_PORT=18421 docker compose up -d
```

### Deploying with Dockge (Prebuilt Image)

Pushing to the `main` branch triggers GitHub Actions to publish `linux/amd64` and `linux/arm64` images to GitHub Container Registry (GHCR). When managing the container with Dockge, paste the following into a new stack:

```yaml
services:
  mermaid-editor:
    image: ghcr.io/galdlore/mermaid-flow-editor:latest
    container_name: mermaid-flow-editor
    ports:
      - "18420:80"
    restart: unless-stopped
```
