# Native desktop shell

Tauri hosts the React renderer and exposes native commands for local workspace operations. [`src/lib.rs`](src/lib.rs) registers the command handlers and stops the managed hub when the app exits. [Managed hub](src/managed_hub.rs) starts the packaged Node and hub, checks readiness, and supplies the loopback token through native IPC. The packaged hub uses port 1422 and `~/.helios/hub-alpha` so it can run alongside the development hub. The hub exits when the app closes its control pipe.

The main window passes file drops to the renderer so the composer can accept attachments through the webview.

On macOS, the [workspace menu](src/workspace_menu.rs) routes Command+T to the right sidebar and Command+W to the focused terminal or workbench. These commands also work when a native browser preview has focus. Command+W falls back to closing the window when neither pane handles it. The Workspace menu dispatches configurable actions to the renderer, including when a native preview has focus.

The renderer updates the macOS Dock badge from pending agent input and uses the native notification plugin for the events enabled in Settings.

[`project.rs`](src/project.rs) and its Git module handle local file previews, search, diffs, branches, and Git actions when the desktop runs without the hub. [`terminal.rs`](src/terminal.rs) manages PTYs and bounded output replay. On macOS, a [detached terminal worker](src/terminal_worker.rs) owns each shell. Hiding the dock or reloading the window reconnects through a private per-user socket. Closing the tab, quitting the desktop, or launching after a force-quit terminates the POSIX terminal sessions and removes their sockets. On quit the desktop also asks the hub to end device shells. [`browser.rs`](src/browser.rs) manages preview webviews, controls page history, and opens external links. It reads the title and a small PNG favicon from the preview context for the active tab. The external URL handler enforces the desktop’s default-off localhost preference. The history reader scopes its commit list to the selected branch. A staged commit can create a branch first and push after the commit succeeds. The connected desktop routes Git mutations and remote operations through the [hub](../hub/README.md).

Start the app from the repository root using the [development setup](../README.md#run-helios-locally).
