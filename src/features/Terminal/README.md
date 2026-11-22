# Terminal

[TerminalPane](TerminalPane.tsx) renders the terminal dock with xterm. Open the dock from the title bar or press `Control + backtick` to attach to the session's shell and stream output. Input and resize requests use the active workspace. Hiding the dock leaves the shell available when the user returns.

The [native shell](../../../src-tauri/README.md) owns local processes. The [hub](../../../hub/README.md) coordinates terminals on remote workspaces.
