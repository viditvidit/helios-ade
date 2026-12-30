import { useColorScheme } from "react-native"

// Same values as the desktop's src/styles/theme.css.
const light = {
  background: "#ffffff", foreground: "#171717", card: "#fafafa", secondary: "#f2f2f2", muted: "#555555", border: "#dddddd",
  attention: "#b04900", success: "#146438", destructive: "#a4232e", additions: "#006c38", deletions: "#c21b37", mark: "#4f7bc8",
}
const dark: Theme = {
  background: "#0a0a0a", foreground: "#ededed", card: "#171717", secondary: "#202020", muted: "#a3a3a3", border: "#292929",
  attention: "#f1c658", success: "#83d9a2", destructive: "#ffa0a0", additions: "#43e88a", deletions: "#ff757d", mark: "#759fe4",
}

export type Theme = typeof light
export const useTheme = (): Theme => useColorScheme() === "dark" ? dark : light
