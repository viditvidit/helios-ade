# Settings

Project-specific views live in [Projects](Projects), with shared settings rows and headings in [components](components).

[SettingsPage](SettingsPage.tsx) opens as a full-height destination from the left strip and displays app preferences and the panels provided by the [Hub feature](../Hub/README.md). Its sections are pills in a 256px sidebar on the sidebar surface, like the chat list, with the window-controls band and Back/Forward at the top; Command (Control elsewhere) plus 1–9 still jumps to a section. The project sidebar retains its width when you return to Home. Devices and Imports mount when Settings opens and keep their results while the user changes sections.

**General → Sidebar view** selects Project (the default project tree) or Activity (status groups across projects). The preference is stored on this device. In **Devices**, select an icon for **This computer** or expand an SSH device to choose its icon. Computer, laptop, and server icons are saved locally by device ID. Select **Default** to restore the standard icon.

**Appearance → Theme** lets you choose separate **Light theme** and **Dark theme** palettes. The options include High Contrast, Rosé Pine, and Catppuccin. The sun and moon controls beside the Theme heading switch the preview cards between modes. Selecting a palette applies your choice live when that mode is active. An older saved theme supplies both choices until you replace either one. The palettes in [colorThemes](../../shared/colorThemes.ts) override the surface tokens in [theme.css](../../styles/theme.css) and use its shared status, diff, syntax, and chart colors.

**Customize** sets Mode (System, Light, Dark, or Auto), interface font (Geist or System), and Density. Auto uses light from 7 AM and dark from 7 PM by default on this computer’s clock. **Auto schedule** changes both hours and supports schedules that cross midnight. [theme-init.js](../../../public/theme-init.js) restores the mode before the first paint. Spotlight’s mode commands set Mode directly. Its **Change theme…** opens [ThemeSheet](components/ThemeSheet.tsx) for the active mode. Left and Right preview palettes live, Enter keeps the choice, and Escape restores the previous choices.

On first launch on macOS, Helios asks the system for notification permission once; the Desktop notifications switches still control what it sends. **Imports** lists chats added from an agent's history (`importInfo.added`) with **View** and **Import** on the same page; importing (`POST /imports/show`) sets `shown`. Only imported chats (and chats with Helios-run turns) show in the sidebar, Spotlight, and side-chat menus.

**General → Follow-ups during a run** defaults to Queue. Enter and the send button use this preference, with Queue available when the turn cannot accept steering. Command+Enter on macOS or Ctrl+Enter elsewhere selects the opposite action. **Send prompt with** controls the idle composer shortcut.

**Updates** checks managed software when opened and uses one divider per row boundary. Devices shows runtime availability, and Agents links to Updates for installations. A blocked device update offers **Stop processes and update…** with the computer name and consequences. Confirming requests termination of Helios terminal jobs and active agent runs on that computer before the installer rechecks its blockers. The desktop and hub use the local build.

**Browser → Allow localhost in external browser** defaults to off. Enabling it adds an explicit action to open local and forwarded previews in the default browser. Chat links to these addresses continue to open in the workbench.

**Usage** opens the [agent usage page](../Usage/README.md) with the hub client’s cached quota data. The refresh icon checks all accounts on demand.

[ProjectsSettings](Projects/ProjectsSettings.tsx) lists registered projects. Open a project to find folders grouped by computer. **Add project** opens the same project dialog as the sidebar. Choose local folders and browse or enter paths on connected SSH devices in one selection. The sidebar project’s three-dot menu shares the rename and **Add folders** dialogs with Settings. Choose **Project settings** from the same menu to open that project directly. In the project’s **Agents** tab, set its Codex mode, select a computer, then choose an account and model or inherit the app default. Editing the display name keeps the project identity. Removing a registration hides the project and keeps its folders and saved chats.

The [settings sections](sections.ts) also supply destinations for the command palette, which shows matching commands above chats. Type a page name or a theme to navigate or change appearance.

## Shortcuts and notifications

Under **General → Shortcuts**, select a workspace shortcut to record a new binding. Unassign it to leave the action reachable only from the macOS Workspace menu. Reset restores its default. Settings flags conflicts with existing app bindings and other workspace actions. The action names and defaults live in [workspaceShortcuts](../../shared/workspaceShortcuts.ts), including **Navigate back** (`⌘[` / `Ctrl+[`) and **Navigate forward** (`⌘]` / `Ctrl+]`). Fixed app shortcuts such as Command+N, Command+Shift+N (temporary chat), and Command+T are reserved. Command+1 through Command+9 (Control elsewhere, except in a terminal) open the nth chat in the sidebar as listed. Spotlight also lists the workspace actions with their current bindings.

**Toggle split view** uses Command+Backslash on macOS or Control+Backslash elsewhere. It opens Spotlight’s project chat picker or closes the current split. Command+Option+1 and Command+Option+2 (Control+Alt elsewhere) focus the primary and secondary chats. F6 cycles through both panes and the other workspace areas. Command+W closes the split when the secondary chat has focus. In standard Spotlight, Command+Enter (Control+Enter elsewhere) opens the selected eligible chat in split view.

Under **General → Desktop notifications**, opt in to questions and approvals, completed replies, or both. Notifications appear while the desktop window is unfocused. Each is titled with Helios and the agent (for example **Helios · Codex asked a question**), and a reply notification shows the reply as plain text without Markdown or plan tags. On macOS the Dock badge shows the number of chats with pending input.
