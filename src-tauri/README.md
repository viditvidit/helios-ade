# Native desktop shell

Tauri hosts the React renderer and exposes native commands for local workspace operations. [`src/lib.rs`](src/lib.rs) registers the command handlers and stops the managed hub when the app exits. [Managed hub](src/managed_hub.rs) starts the packaged Node and hub, checks readiness, and supplies the loopback token through native IPC. The packaged hub uses port 1422 and `~/.helios/hub-alpha` so it can run alongside the development hub. The hub exits when the app closes its control pipe.

The main window passes file drops to the renderer so the composer can accept attachments through the webview.

On macOS, the [workspace menu](src/workspace_menu.rs) routes Command+T to the right sidebar and Command+W to the focused terminal or workbench. These commands also work when a native browser preview has focus. Command+W falls back to closing the window when neither pane handles it.

[`project.rs`](src/project.rs) and its Git module handle local file previews, search, diffs, branches, and Git actions when the desktop runs without the hub. [`terminal.rs`](src/terminal.rs) manages PTYs and bounded output replay. On macOS, a [detached terminal worker](src/terminal_worker.rs) owns each shell. The desktop reconnects through a private per-user socket on relaunch. Closing the tab terminates the POSIX terminal session and removes the socket. [`browser.rs`](src/browser.rs) manages preview webviews, controls page history, and opens external links. It reads the title and a small PNG favicon from the preview context for the active tab. The connected desktop routes Git mutations and remote operations through the [hub](../hub/README.md).

The macOS [HTML output viewer](src/html_output.m) mounts a separate WebKit view when the user opens a published reply. The viewer uses a nonpersistent store, sandboxed page, and request blocking. The bridge checks WebKit’s private network and peer connection controls before attaching the view. If those controls are unavailable, the card shows its text summary and a viewing error. The view has no Tauri command bridge. The renderer owns the card, viewport geometry, and close behavior. Command+W closes the HTML viewer when it has native focus.

Start the app from the repository root using the [development setup](../README.md#run-helios-locally).
