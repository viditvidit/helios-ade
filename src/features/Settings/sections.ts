export const settingsSections = [
  { id: "general", title: "General", description: "Manage workspace preferences, terminal, and keyboard shortcuts." },
  { id: "appearance", title: "Appearance", description: "Choose a color theme and set light, dark, or auto mode, font, and density." },
  { id: "agent", title: "Agents", description: "Manage agent accounts on each computer." },
  { id: "devices", title: "Devices", description: "Connect phones and manage remote computers." },
  { id: "imports", title: "Imports", description: "Bring existing coding-agent conversations into your workspace." },
  { id: "browser", title: "Browser", description: "Set preferences for the embedded preview." },
  { id: "project", title: "Projects", description: "Manage projects and their folders." },
  { id: "usage", title: "Usage", description: "See what’s left in each agent’s usage windows and when they reset." },
  { id: "worktrees", title: "Worktrees", description: "Review worktrees across all projects. Removing a worktree keeps its branch." },
  { id: "updates", title: "Updates", description: "Check device runtimes and Helios-managed agents on each computer." },
] as const

export type SettingsSection = typeof settingsSections[number]["id"]
