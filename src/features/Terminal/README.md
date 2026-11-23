# Terminal

[TerminalPane](TerminalPane.tsx) renders the terminal dock with xterm. Open the dock from the title bar or press `Control + backtick` to open the dock. **New terminal tab** starts a separate shell on the current checkout. The rounded terminal surface is visible while the shell attaches. Switching tabs or hiding the dock keeps the other shells running. Each tab's close button ends its shell; the device icon identifies the computer on hover.

The [native shell](../../../src-tauri/README.md) owns local processes. The [hub](../../../hub/README.md) coordinates terminals on remote workspaces.
