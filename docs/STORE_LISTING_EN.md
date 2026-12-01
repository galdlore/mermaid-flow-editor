# Chrome Web Store Listing (English)

Copy each section below directly into the Chrome Web Store Developer Dashboard.

## App Name

```text
Mermaid Flow Editor
```

## Short Description (Summary, max 132 characters)

```text
Visual WYSIWYG & Split Markdown editor with 33 Mermaid GUI builders, regex assistant, KaTeX math, outline, and HTML/PDF export.
```

## Detailed Description

```text
Mermaid Flow Editor is a local-first Markdown and Mermaid diagram editor that runs directly in a dedicated browser tab. Switch smoothly between a visual WYSIWYG editor and a 2-pane Markdown split view with live preview while editing technical docs, specs, and diagrams visually.

[Dual Editing Modes & Multi-Tab Workspace]
- Visual Mode (WYSIWYG): Edit headings, lists, task checklists, tables, inline code, images, and footnotes directly. Use the "+" block menu, "/" slash menu, or drag-and-drop block handle to add, reorder, duplicate, or delete blocks.
- 2-Pane Split Mode: Write Markdown source on the left and view synchronized rendering on the right. Includes Ctrl+B/I/E/K/Shift+X formatting shortcuts with unwrap toggling, automatic list continuation, Tab indentation (2 or 4 spaces), and a table helper bar for column alignment, row/column insertion, cell Tab navigation, and auto-formatting.
- Multi-Tab & Drag-and-Drop: Work across multiple documents with duplicate filename numbering and local draft persistence. Drop .md, .markdown, or .txt files onto the window to open them in new tabs.

[GUI Builders for 33 Mermaid Diagram Types]
Create new diagrams or click any rendered Mermaid block to reopen its visual GUI editor without memorizing Mermaid syntax:
- Flow & Architecture: Flowchart, Swimlane, Block, Architecture, C4, Tree View, Packet, Agentflow
- Software & System Design: Sequence, Class, State, ER, Requirement, Event Modeling, Use Case
- Planning & Strategy: Gantt, Kanban, Timeline, User Journey, Mindmap, Wardley Map, Cynefin
- Charts & Analysis: Pie, XY Chart, Quadrant, Sankey, Radar, Treemap, Venn, Ishikawa (Fishbone), Railroad, Git Graph, Info

[Find & Replace with Built-in Regex Assistant]
- Search and replace in both Visual Mode and Split Mode with case-sensitive, whole-word, multiline, dotAll, and regex capture group ($1, $<name>) support.
- Launch the interactive Regex Assistant to build patterns visually, inspect token-by-token explanations and pitfall warnings, choose common presets, and test matches or replacements safely inside a sandboxed Web Worker.

[Standard & Extended Markdown Support]
- Standard Markdown: H1 to H6 headings, inline code, URL/local image insertion (up to 2 MB local files), fenced code blocks with language picker, horizontal rules, and footnotes ([^1]).
- Extended Markdown:
  - KaTeX Math: Inline ($...$) and block ($$...$$) mathematical formulas.
  - GitHub-Style Alerts: NOTE, TIP, IMPORTANT, WARNING, and CAUTION callouts.
  - Safe Collapsible Sections: <details> and <summary> blocks rendered safely without executing raw scripts.
  - Syntax Highlighting & Copy Button: Highlighted code blocks with a 1-click copy button in both Preview and Visual Mode.
  - Auto TOC & Outline Panel: Insert [TOC] for an automatic table of contents, or toggle the interactive Outline sidebar to jump to headings across either editor mode.
  - Inline Extensions: ==highlight==, ^superscript^, and ~subscript~.

[Export, Localization & Optional Cloud Sync]
- Export clean standalone HTML files (with offline math support), export PDFs, or print via Ctrl+P.
- English and Japanese UI switcher inside Settings.
- Optional Cloud Storage: Connect your own OpenCloud, WebDAV, or custom HTTP API endpoint from Settings to browse folders, open files, link cloud documents, and save with optional AES-256-GCM passphrase-encrypted credential persistence.

[Privacy First & Offline Ready]
By default, Mermaid Flow Editor collects zero telemetry, makes zero external requests, and processes every document and diagram locally on your device. Optional host permissions are requested only when you explicitly configure and access a remote WebDAV or HTTP API endpoint.
```

## Store Listing Metadata & Review Notes

- Category: Productivity (or Developer Tools)
- Language: English (United States)
- Single Purpose Description (for CWS submission form):

```text
Mermaid Flow Editor is a standalone browser-based Markdown and Mermaid diagram editor that lets users write, visually edit, preview, and export Markdown documents and Mermaid diagrams locally.
```

- Permission Justification (`optional_host_permissions`: `https://*/*`, `http://*/*`):

```text
This extension does not request broad host permissions on installation. Optional host permissions are requested only at runtime for the specific origin that a user explicitly enters in Settings to connect their own WebDAV, OpenCloud, or custom HTTP API storage endpoint. If the user never configures remote cloud sync, no network requests are made.
```

## Suggested Screenshot Captions (5 Slots)

1. `Visual WYSIWYG and 2-pane split Markdown editing with live KaTeX math and GitHub alerts.`
2. `Interactive GUI canvas and inspector for 33 Mermaid diagram types.`
3. `Built-in Regex Assistant with visual pattern builder, explanations, and safe Worker testing.`
4. `Heading Outline panel, auto [TOC], syntax-highlighted code blocks, and collapsible sections.`
5. `Export standalone HTML or PDF locally, with optional AES-256-GCM encrypted WebDAV sync.`
