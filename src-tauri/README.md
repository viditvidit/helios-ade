# Native desktop shell

Tauri hosts the React renderer and exposes native commands for local workspace operations. [`src/lib.rs`](src/lib.rs) registers the command handlers and stops local terminal processes when the app exits.

The main window passes file drops to the renderer so the composer can accept attachments through the webview.

[`project.rs`](src/project.rs) and its Git module handle local file previews, search, diffs, branches, and Git actions. [`terminal.rs`](src/terminal.rs) manages local shell sessions. [`browser.rs`](src/browser.rs) manages preview webviews and opens external links. The renderer calls these commands for local workspaces and routes remote operations through the [hub](../hub/README.md).

Start the app from the repository root using the [development setup](../README.md#run-helios-locally).
