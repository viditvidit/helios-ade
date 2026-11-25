export const settingsSections = [
  { id: "general", title: "General", description: "Manage workspace preferences, appearance, terminal, and keyboard shortcuts." },
  { id: "agent", title: "Agents", description: "Manage agent accounts on each computer." },
  { id: "devices", title: "Devices", description: "Connect and manage remote computers." },
  { id: "connections", title: "Connections", description: "Manage your connection to the Helios hub." },
  { id: "imports", title: "Imports", description: "Bring existing coding-agent conversations into your workspace." },
  { id: "browser", title: "Browser", description: "Set preferences for the embedded preview." },
  { id: "git", title: "Git", description: "Choose how Helios opens, creates, and merges pull requests." },
  { id: "project", title: "Projects", description: "Manage projects and their folders." },
  { id: "usage", title: "Usage", description: "See what’s left in each agent’s usage windows and when they reset." },
  { id: "updates", title: "Updates", description: "Check device runtimes and Helios-managed agents on each computer." },
] as const

export type SettingsSection = typeof settingsSections[number]["id"]
