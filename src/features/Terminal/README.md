# Terminal

[TerminalPane](TerminalPane.tsx) renders the terminal dock with xterm. Open the dock from the title bar or press `Control + backtick` to open the dock. **New terminal tab** starts a separate shell on the current checkout. Tabs show the checkout name and update when the shell reports its working directory through OSC 7. Hover a tab for the full path. With the shell focused on macOS, Command+K clears the display, Option+Delete deletes a word, Option+Left or Right moves across words, and Command+Delete or Command+Left or Right edits or navigates the current line. The rounded terminal surface is visible while the shell attaches. Switching tabs or hiding the dock keeps the other shells running. Each tab's close button ends its shell; the device icon identifies the computer on hover.

The [native shell](../../../src-tauri/README.md) owns local processes. The [hub](../../../hub/README.md) coordinates terminals on remote workspaces.
