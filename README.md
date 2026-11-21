# Helios

Helios is a Tauri 2 desktop workspace with React, TanStack Router, and Vite. Open a local project folder to create session tabs and draft prompts. Projects, tabs, and drafts are saved on the device.

## Run locally

Install Node.js 24 or newer, Rust via rustup, and the native Tauri prerequisites for your platform. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

```sh
npm ci
npm run tauri dev
```

Tauri dev starts and connects to the local hub automatically. Stop any manually
started hub before launching Tauri dev so it can use port 1421.

Build a native package with `npm run tauri build`.

## Terminal and browser

Open the terminal from the titlebar or with `` Ctrl+` ``. It runs your local shell in the project folder. The shell stays active when the dock is hidden or you switch sessions. Drag the top edge to resize the dock.

Select **Preview** in the side pane. Enter an HTTP or HTTPS address, a local dev server such as `localhost:3000`, or a search. Each session restores its last address. The preview runs in an isolated Tauri webview.

## Settings

Open Settings from the titlebar or with Cmd+, on macOS and Ctrl+, elsewhere. Helios saves the theme, workspace layout, composer shortcuts, agent defaults, terminal appearance, and browser preferences on the device.

## Connect a runner

### Persistent hub storage

For a standalone hub outside Tauri dev, run the following from the project directory:

```sh
export HELIOS_HUB_TOKEN="$(openssl rand -hex 32)"
echo "$HELIOS_HUB_TOKEN"
npm run hub
```

Copy the printed token into the desktop connection screen and keep the terminal
running. Each time you run these commands, use the newly printed token. The token
stays in memory in the desktop client.
The server listens only on `127.0.0.1:1421`; it is not a public network service.

Use `npm run hub -- --data-dir /absolute/path` to override `~/.helios/hub`.
That directory holds `state.sqlite` and content-addressed files in `artifacts/`.
Projects reference directories; repository contents are not copied into SQLite.
Stop the hub before backing up the entire directory, including SQLite sidecars.

On the first connection to a hub, existing device conversations are imported by
identity. Existing hub threads take precedence. The original device state is kept
under `helios.workspace.pre-hub` in webview storage. Drafts and layout stay local.
Subsequent connections load the hub without reimporting stale device history.
Device-storage mode remains available, but offline changes after that initial
import are not automatically synchronized.

Concurrent stale writes are rejected, preserving the hub and local recovery copy.
After a save failure, reload before making further shared edits. Automatic live
cross-client refresh and agent execution are not yet connected to this storage API.

`npm run check:hub` checks the service types; the usual build checks the renderer.

Implement the `WorkspaceRunner` interface defined in [src/shared/runner.ts](src/shared/runner.ts) and pass the adapter to `createDesktopRouter(runner)` at the mount in [src/main.tsx](src/main.tsx). The adapter receives the project directory, session ID, prompt, mode, and optional model ID. It can expose a model catalog and stream text, tool results, or diffs. Honor its abort signal to support Stop. Device-storage mode starts with the runner disconnected. Connecting to the hub enables the Codex runner; see [Codex runtime setup](hub/README.md) for account sign-in, version requirements, and recovery behavior.

## Source layout

- `src/app` composes the desktop shell, titlebar, and workspace panes.
- `src/features` owns conversations, sessions, settings, the terminal, and the workbench. The workbench owns file viewing, changes, and the browser preview.
- `src/components` contains reusable Helios controls and shared UI primitives. `src/shared` contains preferences and the runner interface. `src/styles` holds global styles and theme tokens.
- `src-tauri/src` implements native project, browser, and terminal operations.

## UI source

Helios uses shadcn/ui for desktop controls.

## Third-party notices

MIT License

Copyright (c) 2019 - 2022 Tauri Programme within The Commons Conservancy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
