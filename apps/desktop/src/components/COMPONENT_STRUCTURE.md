# Component Structure

This folder contains the React renderer UI for the desktop app. Keep Electron main-process code in `src/main` and preload code in `src/preload`; this document only covers renderer components.

## Directory Map

```txt
src/components/
  ui/          generic shadcn/base UI primitives
  shell/       shared app-frame components
  features/   product-specific visual editor UI
```

## `ui/`

Use `ui/` for generic, reusable primitives generated or maintained through shadcn-style conventions.

Examples:

- `button.tsx`
- `dialog.tsx`
- `input.tsx`
- `resizable.tsx`
- `sidebar.tsx`
- `tooltip.tsx`

Rules:

- Keep these components product-agnostic.
- Do not put visual-editor business logic here.
- Do not hard-code feature names like browser, layers, model, project, prompt, or patch.
- Prefer small primitive APIs that can be reused across multiple features.

Good fit:

```txt
Button
Input
Dialog
ResizablePanel
Tooltip
Separator
```

Bad fit:

```txt
LayersPanel
ModelPicker
PromptComposer
BrowserCanvas
InspectorPanel
```

## `shell/`

Use `shell/` for shared application-frame components that define the desktop editor layout but are not tied to one feature.

Examples to place here:

- `AppShell.tsx`
- `Titlebar.tsx`
- `ActivityBar.tsx`
- `StatusBar.tsx`
- `Panel.tsx`
- `PanelHeader.tsx`
- `Toolbar.tsx`

Rules:

- Shell components can compose `ui/` primitives.
- Shell components should not know how browser inspection, model routing, or patching works.
- They may accept slots, children, or simple props so features can render inside them.

## `features/`

Use `features/` for product-specific UI. This is where most custom UI for the visual editor should live.

Current intended feature folders:

```txt
features/
  browser/     embedded Chromium preview controls and canvas host UI
  inspector/   selected-element details, layout, typography, style controls
  layers/      Figma-like layer tree and selection outline list
  models/      model/provider picker and model settings
  projects/    open project, dev-server status, target URL controls
  prompt/      point-and-prompt composer, patch preview, apply/undo UI
```

### `features/browser/`

Owns UI around the embedded browser surface.

Examples:

- `BrowserCanvas.tsx`
- `BrowserToolbar.tsx`
- `BrowserAddressBar.tsx`
- `SelectModeButton.tsx`
- `useBrowserBounds.ts`

Notes:

- The real Chromium surface is managed by Electron `WebContentsView` in `src/main`.
- React should render the surrounding chrome and measure the available bounds.
- Send bounds and commands to Electron through the preload IPC API.

### `features/inspector/`

Owns the right-side editor controls for the selected element.

Examples:

- `InspectorPanel.tsx`
- `SelectionSummary.tsx`
- `LayoutInspector.tsx`
- `TypographyInspector.tsx`
- `StyleInspector.tsx`

### `features/layers/`

Owns the left-side Figma-like tree of elements/components.

Examples:

- `LayersPanel.tsx`
- `LayerTree.tsx`
- `LayerRow.tsx`

### `features/models/`

Owns model/provider selection UI.

Examples:

- `ModelPicker.tsx`
- `ProviderSettings.tsx`

### `features/projects/`

Owns target project and dev-server UI.

Examples:

- `ProjectPicker.tsx`
- `DevServerStatus.tsx`
- `TargetUrlInput.tsx`

### `features/prompt/`

Owns prompt-based editing UI and patch review UI.

Examples:

- `PromptPanel.tsx`
- `PromptComposer.tsx`
- `PatchPreview.tsx`
- `ApplyPatchButton.tsx`

## Import Direction

Keep imports flowing from generic to specific:

```txt
features/* -> shell/* -> ui/*
features/* -> ui/*
shell/*    -> ui/*
```

Avoid reverse imports:

```txt
ui/*       -> features/*
ui/*       -> shell/*
shell/*    -> features/*
```

This keeps primitives reusable and prevents feature logic from leaking into the shared design system.

## Where New Components Should Go

Use this decision rule:

1. If it is a generic primitive, put it in `ui/`.
2. If it frames the whole app layout, put it in `shell/`.
3. If it belongs to a product workflow, put it in the relevant `features/*` folder.
4. If two features need the same small component, move only the shared generic part to `shell/` or `ui/`; keep feature behavior inside the feature folder.

## Naming

- Use PascalCase for React component files: `InspectorPanel.tsx`.
- Use camelCase or `use*` names for hooks: `useBrowserBounds.ts`.
- Keep folders lowercase and domain-based: `browser`, `inspector`, `layers`.

## Future Option

If the app grows, `src/components/features` can be promoted to top-level `src/features`. Until then, keep using the current structure so imports match the existing project.
