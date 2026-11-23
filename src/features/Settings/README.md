# Settings

[SettingsPage](SettingsPage.tsx) displays app preferences and the panels provided by the [Hub feature](../Hub/README.md). It shares the workspace title bar color, and the project sidebar retains its width when you return to the workspace. Devices, Connections, and Imports mount when Settings opens and keep their results while the user changes tabs. The Appearance control uses icons for System, Light, and Dark.

**General → Show agent-native threads** defaults to off. Enable it to show linked source-only chats in the sidebar, Spotlight, and side-chat menus. Chats with Helios-run turns stay visible.

**Usage** opens the [agent usage page](../Usage/README.md) with the hub client’s cached quota data. The refresh icon checks all accounts on demand.

[ProjectsSettings](ProjectsSettings.tsx) lists registered projects. Open a project to find folders grouped by computer. **Add project** opens the same project dialog as the sidebar. Choose local folders and browse or enter paths on connected SSH devices in one selection. The sidebar project’s three-dot menu shares the rename and **Add folders** dialogs with Settings. Choose **Project settings** from the same menu to open that project directly. In the project’s **Agents** tab, set its Codex mode, select a computer, then choose an account and model or inherit the app default. Editing the display name keeps the project identity. Removing a registration hides the project and keeps its folders and saved chats.

The [settings sections](sections.ts) also supply destinations for the command palette, which shows matching commands above chats. Type a page name or a theme to navigate or change appearance.
