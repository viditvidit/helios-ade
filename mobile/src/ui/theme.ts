import type { Accent } from "@helios/shared/generativeUiSchemas"
import { useColorScheme } from "react-native"

// Same values as the desktop's src/styles/theme.css.
const light = {
  background: "#ffffff",
  foreground: "#171717",
  card: "#fafafa",
  secondary: "#f2f2f2",
  muted: "#555555",
  border: "#dddddd",
  attention: "#b04900",
  attentionBackground: "#f7ede6",
  success: "#146438",
  successBackground: "#e6f5ea",
  destructive: "#a4232e",
  destructiveBackground: "#fceaec",
  additions: "#006c38",
  deletions: "#c21b37",
  syntax: { keyword: "#862599", string: "#00703c", literal: "#9c4200", name: "#0854b5" },
  mark: "#4f7bc8",
  fileMention: "#0854b5",
  folderMention: "#8a6000",
  deviceMention: "#08766b",
  skillMention: "#773cb0",
  scratchpadMention: "#9c2d6e",
  chart: {
    indigo: "#5b5bf0",
    pink: "#e0408a",
    cyan: "#0891b2",
    violet: "#a347e0",
    teal: "#0f9f8a",
  } as Record<Accent, string>,
}

const dark: Theme = {
  background: "#0a0a0a",
  foreground: "#ededed",
  card: "#171717",
  secondary: "#202020",
  muted: "#a3a3a3",
  border: "#292929",
  attention: "#f1c658",
  attentionBackground: "#2a2412",
  success: "#83d9a2",
  successBackground: "#122d1e",
  destructive: "#ffa0a0",
  destructiveBackground: "#351a1c",
  additions: "#43e88a",
  deletions: "#ff757d",
  syntax: { keyword: "#e6a4ff", string: "#65e19a", literal: "#ffad57", name: "#77bbff" },
  mark: "#759fe4",
  fileMention: "#77bbff",
  folderMention: "#e9bd57",
  deviceMention: "#6ad5bc",
  skillMention: "#c8a5ff",
  scratchpadMention: "#f48fb1",
  chart: {
    indigo: "#8f8cff",
    pink: "#ff7ab8",
    cyan: "#3ec7e8",
    violet: "#cf8bff",
    teal: "#4fd1bd",
  },
}

export type Theme = typeof light
/** For surfaces that are dark in both modes, such as the Dynamic Island. */
export const darkTheme = dark
export const useTheme = (): Theme => useColorScheme() === "dark" ? dark : light
