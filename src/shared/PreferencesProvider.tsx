import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from "react"
import type { PropsWithChildren } from "react"
import type { Mode } from "./runner"
import { gitHubInboxViews, type GitHubInboxView, type GitHubMergeMethod } from "./github"

export type Preferences = {
  theme: "system" | "light" | "dark"
  density: "comfortable" | "compact"
  sidebarVisible: boolean
  expandedProjects: string[]
  temporaryHours: "1" | "3" | "5"
  expiresAt: Record<string, number>
  archivedChats: string[]
  pinnedChats: string[]
  chatContextVisible?: Record<string, boolean>
  sideChatComputers?: Record<string, string>
  contextVisible: boolean
  showAgentNativeThreads: boolean
  sendOn: "ctrlEnter" | "enter"
  runningMessageAction: "queue" | "steer"
  defaultMode: Mode
  defaultModel?: string
  terminalFont: number
  terminalScrollback: number
  terminalCursor: "block" | "bar" | "underline"
  terminalBlink: boolean
  browserHome: string
  browserSearch: "google" | "duckduckgo" | "off"
  browserRemember: boolean
  pullRequestView: GitHubInboxView
  gitWorktreeForPullRequests: boolean
  gitDraftPullRequests: boolean
  gitMergeMethod: "default" | GitHubMergeMethod
}

const defaults: Preferences = {
  theme: "system",
  density: "comfortable",
  sidebarVisible: true,
  expandedProjects: [],
  temporaryHours: "1", expiresAt: {}, archivedChats: [],
  pinnedChats: [],
  contextVisible: true,
  showAgentNativeThreads: false,
  sendOn: "ctrlEnter",
  runningMessageAction: "queue",
  defaultMode: "plan",
  terminalFont: 12,
  terminalScrollback: 3000,
  terminalCursor: "block",
  terminalBlink: false,
  browserHome: "",
  browserSearch: "google",
  browserRemember: true,
  pullRequestView: "review-status",
  gitWorktreeForPullRequests: true,
  gitDraftPullRequests: false,
  gitMergeMethod: "default",
}

const storageKey = "helios.preferences.v1"
const colorQuery = "(prefers-color-scheme: dark)"

function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null")
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      const { palette: _previousPalette, ...preferences } = saved
      return { ...defaults, ...preferences,
        pullRequestView: gitHubInboxViews.find(view => view.value === preferences.pullRequestView)?.value ?? defaults.pullRequestView,
      }
    }
  } catch {
    // The workspace still opens if preference storage is unavailable.
  }
  return defaults
}

const PreferencesContext = createContext<{
  preferences: Preferences
  dark: boolean
  storageError: boolean
  update: (patch: Partial<Preferences> | ((current: Preferences) => Partial<Preferences>)) => void
  reset: () => void
} | null>(null)

export function PreferencesProvider({ children }: PropsWithChildren) {
  const [preferences, setPreferences] = useState(readPreferences)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(colorQuery).matches)
  const [storageError, setStorageError] = useState(false)
  const dark = preferences.theme === "dark" || (preferences.theme === "system" && systemDark)
  const update = useCallback((patch: Partial<Preferences> | ((current: Preferences) => Partial<Preferences>)) => {
    setPreferences(current => {
      const next = typeof patch === "function" ? patch(current) : patch
      return next === current ? current : { ...current, ...next }
    })
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle("dark", dark)
    root.dataset.density = preferences.density
  }, [dark, preferences.density])

  useEffect(() => {
    const scheme = window.matchMedia(colorQuery)
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    scheme.addEventListener("change", onChange)
    return () => scheme.removeEventListener("change", onChange)
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences))
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }, [preferences])

  return (
    <PreferencesContext.Provider value={{
      preferences, dark, storageError,
      update,
      reset: () => setPreferences(defaults),
    }}>{children}</PreferencesContext.Provider>
  )
}

export function usePreferences() {
  const context = useContext(PreferencesContext)
  if (!context) throw new Error("PreferencesProvider is required.")
  return context
}
