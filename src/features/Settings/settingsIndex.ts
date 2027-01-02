import type { SettingsSection } from "./sections"
import { isMacDesktop } from "@/shared/useMacPreference"

/**
 * Searchable settings shown under their section pill in the Settings sidebar.
 * `anchor` is the DOM id of the setting's control or heading; keep it in sync with the rendered row.
 */
export const settingsIndex: { section: SettingsSection; title: string; anchor: string; keywords?: string }[] = [
  ...(isMacDesktop ? [{ section: "general" as const, title: "Local Web", anchor: "open-local-web", keywords: "open in browser launch code" }] : []),
  { section: "general", title: "Default editor", anchor: "default-editor", keywords: "open in editor vscode cursor" },
  ...(isMacDesktop ? [{ section: "general" as const, title: "Keep Mac awake while Helios is running", anchor: "keep-awake", keywords: "sleep idle battery power" }] : []),
  { section: "general", title: "Open files in", anchor: "file-open-mode", keywords: "edit view read-only" },
  { section: "general", title: "Sidebar view", anchor: "sidebar-view", keywords: "project activity" },
  { section: "general", title: "Temporary chat lifetime", anchor: "temporary-hours", keywords: "expire hours" },
  { section: "general", title: "Send prompt with", anchor: "preference-send", keywords: "enter keyboard" },
  { section: "general", title: "Follow-ups during a run", anchor: "running-message-action", keywords: "queue steer" },
  { section: "general", title: "Allow Parallel Threads", anchor: "allow-parallel-threads", keywords: "compare models attempts worktrees" },
  { section: "general", title: "Visual replies", anchor: "visual-replies", keywords: "charts tables generative ui" },
  { section: "general", title: "Ask model", anchor: "ask-model", keywords: "side chat selection" },
  { section: "general", title: "Background hub", anchor: "settings-background", keywords: "keep Helios running install command cli restart logs" },
  { section: "general", title: "Pull requests", anchor: "settings-pull-requests", keywords: "github merge squash rebase branch" },
  { section: "general", title: "Merge method", anchor: "merge-method", keywords: "squash rebase merge commit pull request" },
  { section: "general", title: "Delete branch after merging", anchor: "delete-merged-branch", keywords: "pull request cleanup" },
  { section: "general", title: "Terminal", anchor: "settings-terminal", keywords: "font size cursor blink scrollback" },
  { section: "general", title: "Terminal cursor style", anchor: "preference-cursor" },
  { section: "general", title: "Terminal scrollback", anchor: "preference-scrollback", keywords: "lines history" },
  { section: "general", title: "Desktop notifications", anchor: "settings-notifications", keywords: "notify questions approvals replies" },
  { section: "general", title: "Shortcuts", anchor: "settings-shortcuts", keywords: "keyboard keys hotkeys" },
  { section: "appearance", title: "Theme", anchor: "settings-color-theme", keywords: "color palette" },
  { section: "appearance", title: "Mode", anchor: "appearance-mode", keywords: "light dark system auto" },
  { section: "appearance", title: "Auto schedule", anchor: "appearance-light-at", keywords: "light dark hours" },
  { section: "appearance", title: "Interface font", anchor: "appearance-font", keywords: "typeface" },
  ...(isMacDesktop ? [{ section: "appearance" as const, title: "High refresh rate", anchor: "appearance-high-refresh-rate", keywords: "ProMotion scrolling 120 Hz 120fps animation battery" }] : []),
  { section: "appearance", title: "Sidebar", anchor: "settings-sidebar", keywords: "customize chat row layout default custom agent model device icon name branch pull request diff count line changes timestamp preview" },
  { section: "appearance", title: "Conversation width", anchor: "appearance-chat-width", keywords: "wide normal" },
  { section: "appearance", title: "Work while running", anchor: "appearance-live-work", keywords: "steps status activity" },
  { section: "appearance", title: "Open images and videos in", anchor: "appearance-reply-media", keywords: "dialog right sidebar attachments screenshots gallery" },
  { section: "browser", title: "Address bar search", anchor: "preference-search", keywords: "google duckduckgo" },
  { section: "browser", title: "Search suggestions", anchor: "preference-search-suggestions", keywords: "autocomplete google duckduckgo address bar" },
  { section: "browser", title: "Remember browser addresses", anchor: "preference-restore", keywords: "restore urls" },
  { section: "browser", title: "Open links in", anchor: "preference-links", keywords: "external default native browser workbench" },
  { section: "agent", title: "Add agent", anchor: "add-agent", keywords: "accounts installed ACP registry custom command" },
  { section: "browser", title: "Allow localhost in external browser", anchor: "preference-external-localhost", keywords: "preview" },
  { section: "browser", title: "Start page", anchor: "browser-home", keywords: "home url" },
  { section: "browser", title: "Profiles", anchor: "browser-profiles", keywords: "cookies logins site data history permissions camera microphone private incognito clear" },
  { section: "usage", title: "Usage display", anchor: "usage-display", keywords: "ring composer limits" },
  { section: "usage", title: "Low-usage notices", anchor: "usage-alerts", keywords: "alerts toast warning" },
  { section: "updates", title: "Update automatically on start", anchor: "auto-update", keywords: "auto update" },
]
