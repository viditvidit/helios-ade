export const workspaceShortcuts = {
  files: { label: "Quick open file", key: "mod+p" },
  contents: { label: "Search project files", key: "mod+alt+f" },
  model: { label: "Select model and account", key: "mod+shift+m" },
  computer: { label: "Select computer", key: "mod+shift+h" },
  attention: { label: "Next needs attention", key: "" },
  splitView: { label: "Toggle split view", key: "mod+\\" },
  focusPrimaryPane: { label: "Focus primary chat pane", key: "mod+alt+1" },
  focusSecondaryPane: { label: "Focus secondary chat pane", key: "mod+alt+2" },
  focusNext: { label: "Focus next workspace area", key: "f6" },
  find: { label: "Find in focused pane", key: "mod+f" },
  permissions: { label: "Select chat permissions", key: "mod+shift+a" },
  fullView: { label: "Toggle sidebar full view", key: "mod+shift+f" },
  theme: { label: "Change theme", key: "mod+shift+t" },
  navigateBack: { label: "Navigate back", key: "mod+[" },
  navigateForward: { label: "Navigate forward", key: "mod+]" },
} as const

export type WorkspaceShortcut = keyof typeof workspaceShortcuts
export const workspaceShortcutIds = Object.keys(workspaceShortcuts) as WorkspaceShortcut[]
export type ShortcutOverrides = Partial<Record<WorkspaceShortcut, string>>

export function shortcutKey(id: WorkspaceShortcut, overrides: ShortcutOverrides) {
  return overrides[id] ?? workspaceShortcuts[id].key
}

export function eventShortcut(event: KeyboardEvent, mac: boolean) {
  const key = (event.altKey ? /^(?:Key|Digit)([A-Z0-9])$/.exec(event.code)?.[1] ?? event.key : event.key).toLowerCase()
  const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if ((!primary && (event.metaKey || event.ctrlKey)) ||
    (!/^f(?:[1-9]|1[0-2])$/.test(key) && !(primary && /^[a-z0-9,\\[\]]$/.test(key)))) return ""
  return [primary && "mod", event.altKey && "alt", event.shiftKey && "shift", key].filter(Boolean).join("+")
}

export function shortcutLabel(key: string, mac: boolean) {
  return key ? key.split("+").map(part =>
    ({ mod: mac ? "⌘" : "Ctrl", alt: mac ? "⌥" : "Alt", shift: mac ? "⇧" : "Shift" })[part] ?? part.toUpperCase(),
  ).join(mac ? "" : "+") : "Unassigned"
}

export const reservedShortcuts = new Set([
  "mod+0", "mod+shift+r", "mod+alt+i", "mod+,", "mod+b", "mod+alt+b", "mod+k", "mod+shift+o", "mod+j", "mod+n", "mod+shift+n", "mod+t", "mod+w",
  "mod+q", "mod+c", "mod+x", "mod+v", "mod+a", "mod+z", "mod+shift+z", "mod+y", "mod+h", "mod+m",
  ...Array.from({ length: 9 }, (_, index) => `mod+${index + 1}`),
])

export function macMenuShortcut(key: string) {
  return key.split("+").map(part =>
    ({ mod: "Cmd", alt: "Alt", shift: "Shift", ",": "Comma", "\\": "Backslash", "[": "BracketLeft", "]": "BracketRight" })[part] ?? part.toUpperCase(),
  ).join("+")
}
