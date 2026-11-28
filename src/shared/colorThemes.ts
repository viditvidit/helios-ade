/** Color themes override the surface tokens in styles/theme.css. Status, diff, syntax, and chart colors stay shared. */
export type ThemeTokens = {
  background: string
  foreground: string
  card: string
  settingsSurface: string
  primary: string
  primaryForeground: string
  secondary: string
  mutedForeground: string
  accent: string
  border: string
  input: string
  ring: string
  sidebar: string
  terminalSurface: string
  terminalSelection: string
}

export type ColorTheme = {
  id: string
  name: string
  description: string
  light: ThemeTokens
  dark: ThemeTokens
}

const tokenProperties: Record<keyof ThemeTokens, string> = {
  background: "--background",
  foreground: "--foreground",
  card: "--card",
  settingsSurface: "--settings-surface",
  primary: "--primary",
  primaryForeground: "--primary-foreground",
  secondary: "--secondary",
  mutedForeground: "--muted-foreground",
  accent: "--accent",
  border: "--border",
  input: "--input",
  ring: "--ring",
  sidebar: "--sidebar",
  terminalSurface: "--terminal-surface",
  terminalSelection: "--terminal-selection",
}

export const colorThemes = [
  {
    id: "helios", name: "Helios", description: "Neutral monochrome",
    light: { background: "#ffffff", foreground: "#171717", card: "#ffffff", settingsSurface: "#fafafa", primary: "#171717", primaryForeground: "#ffffff", secondary: "#f2f2f2", mutedForeground: "#555555", accent: "#ebebeb", border: "#dddddd", input: "#c9c9c9", ring: "#303030", sidebar: "#fafafa", terminalSurface: "#ededed", terminalSelection: "#d3d3d3" },
    dark: { background: "#0a0a0a", foreground: "#ededed", card: "#171717", settingsSurface: "#171717", primary: "#ededed", primaryForeground: "#171717", secondary: "#202020", mutedForeground: "#a3a3a3", accent: "#292929", border: "#292929", input: "#393939", ring: "#cccccc", sidebar: "#111111", terminalSurface: "#070707", terminalSelection: "#292929" },
  },
  {
    id: "parchment", name: "Parchment", description: "Warm editor paper, like Cursor",
    light: { background: "#f7f7f4", foreground: "#26251e", card: "#fbfbf8", settingsSurface: "#f2f1ed", primary: "#26251e", primaryForeground: "#f7f7f4", secondary: "#ebeae5", mutedForeground: "#64635d", accent: "#e6e5e0", border: "#e0dfd9", input: "#cdcdc9", ring: "#26251e", sidebar: "#f2f1ed", terminalSurface: "#efeee9", terminalSelection: "#d9d7cf" },
    dark: { background: "#14130f", foreground: "#edece6", card: "#1d1c17", settingsSurface: "#1d1c17", primary: "#edece6", primaryForeground: "#14130f", secondary: "#25241e", mutedForeground: "#a8a69c", accent: "#2e2d26", border: "#2e2d26", input: "#3d3c33", ring: "#cfcdc2", sidebar: "#100f0c", terminalSurface: "#0c0b08", terminalSelection: "#3a382f" },
  },
  {
    id: "eggshell", name: "Eggshell", description: "Soft paper and ink, like ElevenLabs",
    light: { background: "#fdfcfc", foreground: "#000000", card: "#fdfcfc", settingsSurface: "#f5f3f1", primary: "#000000", primaryForeground: "#fdfcfc", secondary: "#f5f3f1", mutedForeground: "#625d56", accent: "#ebe8e4", border: "#ebe8e4", input: "#d6d1cb", ring: "#44403b", sidebar: "#f5f3f1", terminalSurface: "#f5f3f1", terminalSelection: "#e2ded8" },
    dark: { background: "#0c0b0a", foreground: "#f5f3f1", card: "#161514", settingsSurface: "#161514", primary: "#fdfcfc", primaryForeground: "#0c0b0a", secondary: "#1e1c1a", mutedForeground: "#a59f97", accent: "#282522", border: "#262321", input: "#36322e", ring: "#d6d1cb", sidebar: "#0f0e0d", terminalSurface: "#080706", terminalSelection: "#2f2b28" },
  },
  {
    id: "indigo", name: "Indigo", description: "Cool grays with an indigo accent",
    light: { background: "#fcfcfd", foreground: "#1b1c22", card: "#ffffff", settingsSurface: "#f7f7f9", primary: "#5e6ad2", primaryForeground: "#ffffff", secondary: "#f0f1f4", mutedForeground: "#5b5e6a", accent: "#e8e9ee", border: "#e1e2e8", input: "#cdd0d9", ring: "#5e6ad2", sidebar: "#f5f5f8", terminalSurface: "#eef0f3", terminalSelection: "#d6d9f3" },
    dark: { background: "#08090a", foreground: "#e6e7ea", card: "#141518", settingsSurface: "#141518", primary: "#7c85e8", primaryForeground: "#0b0c10", secondary: "#1c1d21", mutedForeground: "#9a9ca6", accent: "#232429", border: "#23252a", input: "#33353c", ring: "#8a92f0", sidebar: "#0e0f11", terminalSurface: "#050506", terminalSelection: "#2a2e52" },
  },
  {
    id: "fjord", name: "Fjord", description: "Arctic blue-grays, like Nord",
    light: { background: "#eceff4", foreground: "#2e3440", card: "#f6f7fa", settingsSurface: "#e5e9f0", primary: "#4c6a92", primaryForeground: "#ffffff", secondary: "#e5e9f0", mutedForeground: "#4c566a", accent: "#d8dee9", border: "#d3d9e3", input: "#bcc4d2", ring: "#5e81ac", sidebar: "#e5e9f0", terminalSurface: "#e5e9f0", terminalSelection: "#c9d3e2" },
    dark: { background: "#2e3440", foreground: "#eceff4", card: "#3b4252", settingsSurface: "#3b4252", primary: "#88c0d0", primaryForeground: "#2e3440", secondary: "#3b4252", mutedForeground: "#b0b9c8", accent: "#434c5e", border: "#434c5e", input: "#4c566a", ring: "#88c0d0", sidebar: "#292e39", terminalSurface: "#272c36", terminalSelection: "#4c566a" },
  },
  {
    id: "ayu", name: "Ayu", description: "Bright, simple, and warm orange",
    light: { background: "#fcfcfc", foreground: "#3f4449", card: "#ffffff", settingsSurface: "#f3f4f5", primary: "#b35c00", primaryForeground: "#ffffff", secondary: "#eef0f2", mutedForeground: "#63696f", accent: "#e7eaed", border: "#e4e7ea", input: "#cfd3d8", ring: "#fa8d3e", sidebar: "#f3f4f5", terminalSurface: "#f3f4f5", terminalSelection: "#f8dcbf" },
    dark: { background: "#0b0e14", foreground: "#bfbdb6", card: "#11151c", settingsSurface: "#11151c", primary: "#e6b450", primaryForeground: "#0b0e14", secondary: "#151a22", mutedForeground: "#8b9098", accent: "#1b212b", border: "#1b212b", input: "#2a313c", ring: "#e6b450", sidebar: "#0d1017", terminalSurface: "#07090d", terminalSelection: "#273747" },
  },
  {
    id: "github", name: "GitHub", description: "Familiar Primer grays and blue",
    light: { background: "#ffffff", foreground: "#1f2328", card: "#ffffff", settingsSurface: "#f6f8fa", primary: "#0969da", primaryForeground: "#ffffff", secondary: "#eff1f3", mutedForeground: "#59636e", accent: "#e6eaef", border: "#d8dee4", input: "#c4ccd5", ring: "#0969da", sidebar: "#f6f8fa", terminalSurface: "#f6f8fa", terminalSelection: "#cfe6fb" },
    dark: { background: "#0d1117", foreground: "#e6edf3", card: "#151b23", settingsSurface: "#151b23", primary: "#4493f8", primaryForeground: "#0d1117", secondary: "#161b22", mutedForeground: "#9198a1", accent: "#212830", border: "#262c36", input: "#3d444d", ring: "#4493f8", sidebar: "#010409", terminalSurface: "#010409", terminalSelection: "#1f3a5f" },
  },
  {
    id: "tokyo", name: "Tokyo Night", description: "Deep navy with neon blues",
    light: { background: "#e6e7ed", foreground: "#343b58", card: "#f0f1f5", settingsSurface: "#dfe1e9", primary: "#34548a", primaryForeground: "#ffffff", secondary: "#dadde7", mutedForeground: "#4c5478", accent: "#d2d6e2", border: "#ced2de", input: "#b6bccd", ring: "#2e7de9", sidebar: "#dfe1e9", terminalSurface: "#dfe1e9", terminalSelection: "#c4cbe3" },
    dark: { background: "#1a1b26", foreground: "#c0caf5", card: "#1f2335", settingsSurface: "#1f2335", primary: "#7aa2f7", primaryForeground: "#1a1b26", secondary: "#24283b", mutedForeground: "#9aa5ce", accent: "#292e42", border: "#292e42", input: "#3b4261", ring: "#7aa2f7", sidebar: "#16161e", terminalSurface: "#13131a", terminalSelection: "#33467c" },
  },
  {
    id: "gruvbox", name: "Gruvbox", description: "Retro, earthy, and high-contrast",
    light: { background: "#fbf1c7", foreground: "#3c3836", card: "#f9f5d7", settingsSurface: "#f2e5bc", primary: "#af3a03", primaryForeground: "#fbf1c7", secondary: "#ebdbb2", mutedForeground: "#5f5650", accent: "#e5d5ad", border: "#e0d0a8", input: "#d5c4a1", ring: "#d65d0e", sidebar: "#f2e5bc", terminalSurface: "#f2e5bc", terminalSelection: "#d5c4a1" },
    dark: { background: "#282828", foreground: "#ebdbb2", card: "#32302f", settingsSurface: "#32302f", primary: "#fabd2f", primaryForeground: "#282828", secondary: "#3c3836", mutedForeground: "#bdae93", accent: "#45403d", border: "#3c3836", input: "#504945", ring: "#fe8019", sidebar: "#1d2021", terminalSurface: "#1d2021", terminalSelection: "#504945" },
  },
] as const satisfies readonly ColorTheme[]

export type ColorThemeId = typeof colorThemes[number]["id"]
export type UiFont = "geist" | "system"

const fontStacks: Record<UiFont, string | null> = {
  geist: null,
  system: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif',
}

export function colorTheme(id: string): ColorTheme {
  return colorThemes.find(theme => theme.id === id) ?? colorThemes[0]
}

/** Writes the theme over the stylesheet defaults. Helios with the Geist font leaves the stylesheet untouched. */
export function applyAppearance(root: HTMLElement, { themeId, dark, font }: { themeId: string; dark: boolean; font: UiFont }) {
  const theme = colorTheme(themeId)
  const tokens = theme.id === "helios" ? null : theme[dark ? "dark" : "light"]
  for (const [key, property] of Object.entries(tokenProperties) as [keyof ThemeTokens, string][]) {
    if (tokens) root.style.setProperty(property, tokens[key])
    else root.style.removeProperty(property)
  }
  const stack = fontStacks[font]
  if (stack) root.style.setProperty("--app-font-sans", stack)
  else root.style.removeProperty("--app-font-sans")
  root.dataset.colorTheme = theme.id
}
