# Codex Agent Guide: Visual Browser Editor

This document is the working brief for Codex sessions on the desktop visual browser editor. Use it to keep future implementation aligned.

## Product Goal

Build a desktop app similar in spirit to Cursor's browser visual editor:

- A Figma-like editor shell with sidebars and inspector panels.
- A real Chromium-based browser preview inside the app.
- Users can click elements in the preview to inspect and edit them.
- The app maps selected DOM elements back to React/Next source code.
- Any supported model can propose source-code patches.
- Users review, apply, and undo generated patches.

## Chosen Stack

- Desktop shell: Electron.
- Frontend renderer: React + Vite + Tailwind.
- UI primitives: shadcn-style components in `src/components/ui`.
- Browser surface: Electron `WebContentsView`.
- Browser inspection: Chrome DevTools Protocol through `webContents.debugger`.
- Backend: Python + FastAPI.
- Python environment: `uv`.
- Realtime channel: WebSocket between renderer/Electron and FastAPI.
- Code analysis: source maps, TypeScript/TSX AST tools, and later tree-sitter.
- Model routing: provider abstraction, likely LiteLLM first.

## Directory Ownership

```txt
apps/desktop/
  src/main/        Electron main process
  src/preload/     safe IPC bridge
  src/renderer/    React renderer app if using strict electron-vite layout
  src/components/  renderer UI components if using current Vite-style layout

backend/
  app/api/         FastAPI routes and WebSocket endpoints
  app/agents/      model orchestration and patch planning
  app/browser/     browser selection schemas and DOM snapshots
  app/code/        source mapping, AST lookup, and patch application
  app/models/      provider adapters
  app/projects/    target project runner and dev server detection
  app/storage/     SQLite/settings persistence

packages/
  protocol/        shared generated TypeScript types
  visual-runtime/  optional React/Vite/Next instrumentation package

examples/
  next-target/     sample app to test source mapping and edits
```

## Frontend Component Conventions

Keep generic UI separate from product features:

```txt
src/components/ui/
  Generic primitives only: Button, Dialog, Input, Tooltip, Resizable, Sidebar.

src/components/shell/
  App frame: AppShell, Titlebar, ActivityBar, StatusBar, Panel, PanelHeader.

src/components/features/
  Product-specific editor UI.
```

Planned feature folders:

```txt
features/browser/
  BrowserCanvas
  BrowserToolbar
  BrowserAddressBar
  SelectModeButton
  useBrowserBounds

features/layers/
  LayersPanel
  LayerTree
  LayerRow

features/inspector/
  InspectorPanel
  SelectionSummary
  LayoutInspector
  TypographyInspector
  StyleInspector

features/prompt/
  PromptPanel
  PromptComposer
  PatchPreview
  ApplyPatchButton

features/models/
  ModelPicker
  ProviderSettings

features/projects/
  ProjectPicker
  TargetUrlInput
  DevServerStatus
```

Import direction should stay generic-to-specific:

```txt
features/* -> shell/* -> ui/*
features/* -> ui/*
shell/*    -> ui/*
```

Avoid:

```txt
ui/*    -> features/*
shell/* -> features/*
```

## Planned Features

### 1. Desktop App Shell

Purpose:

- Provide the visual editor frame.
- Own panel layout, toolbar, sidebars, status bar, and command surfaces.

Expected UI:

- Left activity rail.
- Left layers/project sidebar.
- Center browser canvas.
- Right inspector.
- Bottom or right prompt/patch panel.
- Status bar for dev server, selection mode, and model state.

### 2. Embedded Browser Preview

Purpose:

- Load a local target app such as `http://localhost:3000`.
- Display it as a real Chromium page inside the Electron window.

Implementation:

- Create an Electron `WebContentsView` in `src/main`.
- React renderer measures the canvas bounds.
- Renderer sends bounds to main process through preload IPC.
- Main process calls `preview.setBounds(...)`.

Important:

- Do not use an iframe for the core browser surface.
- Do not expose Node APIs to the preview page.
- Keep preview `contextIsolation`, `sandbox`, and `nodeIntegration: false`.

### 3. Chrome DevTools Protocol Selection

Purpose:

- Let the user click an element in the preview.
- Inspect DOM node, box model, attributes, and computed styles.
- Highlight selected nodes.

Implementation:

- Attach to `preview.webContents.debugger`.
- Enable `DOM`, `CSS`, `Overlay`, `Runtime`, and `Page`.
- Inject a click-capture script for select mode.
- Use `DOM.getNodeForLocation` for click hit-testing.
- Use `DOM.describeNode`, `DOM.getBoxModel`, and `CSS.getComputedStyleForNode`.
- Send selection payload to the renderer sidebar.

Milestone:

- Click element in preview.
- Element gets overlay highlight.
- Inspector shows node name, attributes, dimensions, and key styles.

### 4. Project Runner

Purpose:

- Open a local React/Next app.
- Start or connect to its dev server.
- Load the target URL in the embedded browser.

Implementation:

- Backend detects package manager and scripts.
- Initial support: npm projects with `dev` script.
- Later support: pnpm, yarn, bun.
- Store project root and target URL in settings.

### 5. Source Mapping

Purpose:

- Map selected DOM elements back to source files.

Initial approach:

- Add dev-only instrumentation for target React/Vite/Next apps.
- Inject attributes such as:

```html
data-ve-component="Button"
data-ve-source="src/components/Button.tsx:24:5"
data-ve-id="stable-id"
```

Later approach:

- Combine React fiber inspection, source maps, and AST lookup.
- Support TSX, JSX, CSS modules, global CSS, and Tailwind class edits.

### 6. Inspector Controls

Purpose:

- Provide visual controls for common style/layout changes.

Initial controls:

- Text content.
- Width/height display.
- Margin and padding.
- Font size, weight, line height.
- Color and background color.
- Flex direction, alignment, gap.
- Border radius and border color.

Behavior:

- Runtime preview changes can be temporary.
- Durable changes must become source-code patches.

### 7. Prompt-Based Editing

Purpose:

- Let users select an element and ask for a change in natural language.

Flow:

```txt
selection + prompt
  -> backend agent
  -> relevant source files
  -> patch proposal
  -> user review
  -> apply patch
  -> hot reload preview
```

Patch proposals should include:

- Summary.
- Changed files.
- Unified diff.
- Confidence.
- Validation command.
- Undo handle.

### 8. Model Provider System

Purpose:

- Let users choose any model/provider.

Initial providers:

- OpenAI-compatible providers through LiteLLM.
- OpenAI direct adapter if needed.
- Anthropic direct adapter if needed.
- Ollama/local adapter later.

Frontend:

- Model picker.
- Provider settings.
- API key status only, never raw secrets in renderer state.

Backend:

- Provider registry.
- Streaming responses.
- Tool-call wrapper for inspect/read/patch operations.

### 9. Patch Application and Undo

Purpose:

- Apply model-generated edits safely.

Implementation:

- Backend owns filesystem writes.
- Generate unified diffs.
- Apply patches only after user approval.
- Use git status before and after.
- Create an undo checkpoint before applying.

Rules:

- Never silently overwrite user changes.
- Show dirty-file warnings.
- Keep patch scope tied to selected element and prompt.

### 10. Backend API

Planned endpoints:

```txt
GET  /health
GET  /projects/current
POST /projects/open
POST /projects/run-dev-server
POST /browser/selection
POST /agent/propose-patch
POST /patches/apply
POST /patches/undo
GET  /models/providers
POST /models/test-provider
WS   /events
```

The renderer should prefer typed wrappers around these calls instead of raw `fetch` calls inside components.

## Implementation Milestones

### Milestone 1: Shell

- Electron window opens.
- React app renders app shell.
- Sidebars and panels are resizable.
- No browser inspection yet.

### Milestone 2: Browser Canvas

- Main process creates `WebContentsView`.
- Preview loads a configurable URL.
- Renderer can resize the browser bounds.

### Milestone 3: Selection

- Select mode toggles on/off.
- Click in preview returns DOM metadata.
- Overlay highlights selected element.
- Inspector displays selection details.

### Milestone 4: Project Runner

- User selects a target project.
- Backend starts dev server.
- Browser preview loads the dev URL.

### Milestone 5: Source Mapping

- Instrument sample React app.
- Selected element maps to source file and line.
- Inspector shows source location.

### Milestone 6: Patch Proposal

- Prompt composer sends selection and prompt.
- Backend reads relevant files.
- Model returns patch proposal.
- Renderer shows diff preview.

### Milestone 7: Apply and Undo

- User applies patch.
- Target app hot reloads.
- User can undo applied patch.

## Codex Session Instructions

When starting a new Codex session:

1. Read this file first.
2. Inspect the actual current folder tree before editing.
3. Keep Electron code in `src/main`.
4. Keep preload IPC in `src/preload`.
5. Keep React UI components under the established component convention.
6. Use `src/components/ui` only for generic primitives.
7. Put product UI in `src/components/features`.
8. Prefer small focused components over one large `App.tsx`.
9. Run build/typecheck after meaningful changes.
10. Do not add model calls before selection and source mapping work.

Recommended first implementation order:

```txt
App shell
Browser canvas bounds IPC
WebContentsView preview
CDP attach
Click selection
Inspector display
Source mapping
Patch proposal
Patch application
```

## Current Defaults

- Use npm for frontend package management.
- Use uv for Python package management.
- Use React + Vite for the desktop renderer.
- Use Electron, not Tauri, for v1 because Chromium/CDP support is central.
- Use FastAPI for backend orchestration.
- Treat Next.js apps as edit targets, not the desktop shell framework.
