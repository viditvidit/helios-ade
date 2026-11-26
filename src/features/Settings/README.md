# Settings

Project-specific views live in [Projects](Projects), with shared settings rows and headings in [components](components).

[SettingsPage](SettingsPage.tsx) displays app preferences and the panels provided by the [Hub feature](../Hub/README.md). It shares the workspace title bar color, and the project sidebar retains its width when you return to the workspace. Devices, Connections, and Imports mount when Settings opens and keep their results while the user changes tabs. The Appearance control uses icons for System, Light, and Dark.

**General → Show agent-native threads** defaults to off. Enable it to show linked source-only chats in the sidebar, Spotlight, and side-chat menus. Chats with Helios-run turns stay visible.

**General → Follow-ups during a run** defaults to Queue. Enter and the send button use this preference, with Queue available when the turn cannot accept steering. Command+Enter on macOS or Ctrl+Enter elsewhere selects the opposite action. **Send prompt with** controls the idle composer shortcut.

**Git** stores the desktop’s [pull request inbox view](../GitHub/README.md) and defaults for new PR worktrees, draft publication, and merge method. **Review status** is the initial view. The worktree, draft, and merge controls can be changed for each action. Git preference dropdowns keep a visible border at rest and use the same inset option spacing as the GitHub workspace.

**Updates** checks managed software when opened and uses one divider per row boundary. Devices shows runtime availability, and Agents links to Updates for installations. A blocked device update offers **Stop processes and update…** with the computer name and consequences. Confirming requests termination of Helios terminal jobs and active agent runs on that computer before the installer rechecks its blockers. The desktop and hub use the local build.

**Browser → Allow localhost in external browser** defaults to off. Enabling it adds an explicit action to open local and forwarded previews in the default browser. Chat links to these addresses continue to open in the workbench.

**Usage** opens the [agent usage page](../Usage/README.md) with the hub client’s cached quota data. The refresh icon checks all accounts on demand.

[ProjectsSettings](Projects/ProjectsSettings.tsx) lists registered projects. Open a project to find folders grouped by computer. **Add project** opens the same project dialog as the sidebar. Choose local folders and browse or enter paths on connected SSH devices in one selection. The sidebar project’s three-dot menu shares the rename and **Add folders** dialogs with Settings. Choose **Project settings** from the same menu to open that project directly. In the project’s **Agents** tab, set its Codex mode, select a computer, then choose an account and model or inherit the app default. Editing the display name keeps the project identity. Removing a registration hides the project and keeps its folders and saved chats.

The [settings sections](sections.ts) also supply destinations for the command palette, which shows matching commands above chats. Type a page name or a theme to navigate or change appearance.
