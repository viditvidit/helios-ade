# Terminal

[TerminalPane](TerminalPane.tsx) renders the chat’s terminal dock with xterm. Open the dock from the title bar or press `Control + backtick`. The first shell opens on the selected checkout. In multi-folder projects, [New terminal tab](TerminalSourceMenu.tsx) offers the available folders by computer, including the active worktree. Each tab keeps its original computer and checkout. It shows the computer and updates its directory when the shell reports one through OSC 7. Hover a tab for the full path. With the shell focused on macOS, Command+K clears the display, Option+Delete deletes a word, Option+Left or Right moves across words, and Command+Delete or Command+Left or Right edits or navigates the current line. Switching tabs or computers and hiding the dock keep the shells running. Each tab’s close button ends that shell.

The [native shell](../../../src-tauri/README.md) owns local processes. The [hub](../../../hub/README.md) coordinates terminals on remote workspaces.
