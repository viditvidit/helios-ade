import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { PropsWithChildren } from "react"
import type { DeviceKind } from "./devices"
import type { Mode } from "./runner"
import type { ShortcutOverrides } from "./workspaceShortcuts"
import type { VisualReplies } from "./runtime"
import type { GitHubMergeMethod } from "./github"
import { applyAppearance, colorTheme, type ColorThemeId, type UiFont } from "./colorThemes"
import { defaultSidebarLayout, normalizeSidebarLayout, type SidebarRowLayout, type SidebarView } from "./sidebarLayout"
import { saveShared, watchShared } from "./sharedStorage"
import { useMacPreference } from "./useMacPreference"

export type ChatLifecycle = {
  state: "completed" | "reopened"
  at: number
  manual?: boolean
  mergedHead?: string
  branchHead?: string
}
/** A named browser profile. Its ID names a persistent WebKit data store on this desktop. */
export type BrowserProfile = { id: string; name: string }
export const defaultBrowserProfile = "6d1f3c2a-8b4e-4f0a-9c5d-2e7b1a4f8c30"

export type ChatGitWork = { url?: string; branch: string; directory: string; computerId: string; createdAt: number }

export type Preferences = {
  theme: "system" | "light" | "dark" | "auto"
  /** Hours of the day when Auto mode switches to light and to dark. */
  autoLightAt: number
  autoDarkAt: number
  /** Fallback for modes without their own palette, including preferences saved before per-mode picks. */
  colorTheme: ColorThemeId
  lightColorTheme?: ColorThemeId
  darkColorTheme?: ColorThemeId
  uiFont: UiFont
  density: "comfortable" | "compact"
  chatWidth: "normal" | "wide"
  /** How much of a running turn shows while its work details are collapsed. */
  liveWork: "verbose" | "summary" | "status"
  /** Where selecting an image or video in chat opens it. */
  replyMediaOpenIn: "dialog" | "sidebar"
  sidebarView: SidebarView
  sidebarLayout: SidebarRowLayout
  deviceIcons: Record<string, DeviceKind>
  reviewStartedAt: number
  readReplies: Record<string, number>
  collapsedActivityGroups: string[]
  sidebarVisible: boolean
  expandedProjects: string[]
  temporaryHours: "1" | "3" | "5"
  expiresAt: Record<string, number>
  archivedChats: string[]
  pinnedChats: string[]
  chatLifecycle: Record<string, ChatLifecycle>
  chatGitWork: Record<string, ChatGitWork>
  chatContextVisible?: Record<string, boolean>
  sideChatComputers?: Record<string, string>
  contextVisible: boolean
  sendOn: "ctrlEnter" | "enter"
  runningMessageAction: "queue" | "steer"
  /** Offer Compare in the model picker, which starts parallel attempt chats. Off by default. */
  allowParallelThreads: boolean
  shortcuts: ShortcutOverrides
  notifyForInput: boolean
  notifyForReply: boolean
  /** Toast when an agent's remaining allowance falls to these percentages. */
  /** Install available runtime and agent updates when the hub connects instead of offering them. */
  autoUpdate: boolean
  usageDisplay: "ring" | "percentages" | "off"
  usageAlerts: boolean
  usageWarnAt: number
  usageLowAt: number
  /** The highest level already announced for each limit window: 1 warning, 2 low. */
  usageAlertsSeen: Record<string, 1 | 2>
  visualReplies: VisualReplies
  keepAwake: boolean
  highRefreshRate: boolean
  defaultMode: Mode
  defaultModel?: string
  /** The model Ask uses for its side chat; unset follows the current chat. */
  askModelId?: string
  terminalFont: number
  terminalScrollback: number
  terminalCursor: "block" | "bar" | "underline"
  terminalBlink: boolean
  browserHome: string
  browserSearch: "google" | "duckduckgo" | "off"
  browserDeviceToolbar: boolean
  browserRemember: boolean
  /** Where web links in chat open: the workbench browser, or the system's default browser. */
  browserLinks: "helios" | "external"
  /** Ask the address bar's search engine for suggestions while typing; never in private tabs. */
  browserSearchSuggestions: boolean
  /** Float the chat's composer over the workbench in full view; off until turned on from the workbench. */
  fullViewComposer: boolean
  /** Profiles on this desktop. The first is the default profile and cannot be deleted. */
  browserProfiles: BrowserProfile[]
  /** The profile new browser tabs use in each project; unset projects use the default profile. */
  browserProjectProfiles: Record<string, string>
  fileOpenMode: "edit" | "view"
  /** The merge method a pull request's Merge button starts with, when the repository allows it. */
  mergeMethod: GitHubMergeMethod
  /** Delete a pull request's branch after Helios merges it, unless the repository already does. */
  deleteMergedBranch: boolean
}

const defaults: Preferences = {
  theme: "system",
  autoLightAt: 7,
  autoDarkAt: 19,
  colorTheme: "helios",
  uiFont: "geist",
  density: "comfortable",
  chatWidth: "normal",
  liveWork: "summary",
  replyMediaOpenIn: "dialog",
  sidebarView: "project",
  sidebarLayout: defaultSidebarLayout,
  deviceIcons: {},
  reviewStartedAt: Date.now(),
  readReplies: {},
  collapsedActivityGroups: [],
  sidebarVisible: true,
  expandedProjects: [],
  temporaryHours: "1", expiresAt: {}, archivedChats: [],
  pinnedChats: [],
  chatLifecycle: {},
  chatGitWork: {},
  contextVisible: true,
  sendOn: "ctrlEnter",
  runningMessageAction: "queue",
  allowParallelThreads: false,
  shortcuts: {},
  notifyForInput: false,
  notifyForReply: false,
  autoUpdate: false,
  usageDisplay: "ring",
  usageAlerts: true,
  usageWarnAt: 30,
  usageLowAt: 15,
  usageAlertsSeen: {},
  visualReplies: "prefer",
  keepAwake: true,
  highRefreshRate: true,
  defaultMode: "plan",
  terminalFont: 12,
  terminalScrollback: 3000,
  terminalCursor: "block",
  terminalBlink: false,
  browserHome: "",
  browserSearch: "google",
  browserDeviceToolbar: false,
  browserRemember: true,
  browserLinks: "external",
  mergeMethod: "merge",
  deleteMergedBranch: false,
  browserSearchSuggestions: false,
  fullViewComposer: false,
  browserProfiles: [{ id: defaultBrowserProfile, name: "Default" }],
  browserProjectProfiles: {},
  fileOpenMode: "edit",
}

const storageKey = "helios.preferences.v1"

function minuteOfDay() {
  const now = new Date()
  return now.getHours() * 60 + now.getMinutes()
}

/** Dark from the dark hour until the light hour, including schedules that wrap past midnight. */
function scheduledDark(minute: number, lightAt: number, darkAt: number) {
  const light = lightAt * 60, dark = darkAt * 60
  return light < dark ? minute < light || minute >= dark : minute >= dark && minute < light
}
const colorQuery = "(prefers-color-scheme: dark)"

export function selectedColorTheme(preferences: Preferences, dark: boolean): ColorThemeId {
  const override = dark ? preferences.darkColorTheme : preferences.lightColorTheme
  return colorTheme(override ?? preferences.colorTheme).id
}

function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null")
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      const { palette: _previousPalette, corners: _previousCorners, ...preferences } = saved
      const groups = preferences.collapsedActivityGroups
      if (Array.isArray(groups) && groups.includes("Needs Input")) {
        preferences.collapsedActivityGroups = groups.map(group => group === "Needs Input" ? "Needs Attention" : group)
      }
      return { ...defaults, ...preferences, sidebarLayout: normalizeSidebarLayout(preferences.sidebarLayout, preferences.sidebarView === "activity" ? "activity" : "project") }
    }
  } catch {
    // The workspace still opens if preference storage is unavailable.
  }
  return defaults
}

type PreferencesValue = {
  preferences: Preferences
  dark: boolean
  colorThemeId: ColorThemeId
  storageError: boolean
  keepAwakeError?: string
  highRefreshRateError?: string
  update: (patch: Partial<Preferences> | ((current: Preferences) => Partial<Preferences>)) => void
  reset: () => void
}

export type WorkspacePreferences = Omit<Preferences, "sidebarVisible" | "chatContextVisible" | "contextVisible">
type WorkspacePreferencesValue = Omit<PreferencesValue, "preferences"> & { preferences: WorkspacePreferences }

type PreferencesStore = {
  snapshot: PreferencesValue
  workspaceSnapshot: WorkspacePreferencesValue
  listeners: Set<() => void>
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => PreferencesValue
  getWorkspaceSnapshot: () => WorkspacePreferencesValue
}

function sameWorkspacePreferences(a: PreferencesValue, b: PreferencesValue) {
  if (a.dark !== b.dark || a.colorThemeId !== b.colorThemeId || a.storageError !== b.storageError ||
    a.keepAwakeError !== b.keepAwakeError || a.highRefreshRateError !== b.highRefreshRateError ||
    a.update !== b.update || a.reset !== b.reset) return false
  const pa = a.preferences, pb = b.preferences
  if (pa === pb) return true
  const keys = new Set([...Object.keys(pa), ...Object.keys(pb)])
  for (const key of keys) {
    if (key === "sidebarVisible" || key === "chatContextVisible" || key === "contextVisible") continue
    if (pa[key as keyof Preferences] !== pb[key as keyof Preferences]) return false
  }
  return true
}

const PreferencesContext = createContext<PreferencesStore | null>(null)

export function PreferencesProvider({ children }: PropsWithChildren) {
  const [preferences, setPreferences] = useState(readPreferences)
  const keepAwakeError = useMacPreference("set_keep_awake", preferences.keepAwake)
  const highRefreshRateError = useMacPreference("set_high_refresh_rate", preferences.highRefreshRate)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(colorQuery).matches)
  const [storageError, setStorageError] = useState(false)
  const [minute, setMinute] = useState(minuteOfDay)
  const dark = preferences.theme === "dark" || (preferences.theme === "system" && systemDark)
    || (preferences.theme === "auto" && scheduledDark(minute, preferences.autoLightAt, preferences.autoDarkAt))
  const colorThemeId = selectedColorTheme(preferences, dark)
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
    root.dataset.chatWidth = preferences.chatWidth
    applyAppearance(root, { themeId: colorThemeId, dark, font: preferences.uiFont })
  }, [dark, preferences.density, preferences.chatWidth, colorThemeId, preferences.uiFont])

  useEffect(() => {
    if (preferences.theme !== "auto") return
    setMinute(minuteOfDay())
    const timer = window.setInterval(() => setMinute(minuteOfDay()), 60_000)
    return () => window.clearInterval(timer)
  }, [preferences.theme])

  useEffect(() => {
    const scheme = window.matchMedia(colorQuery)
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    scheme.addEventListener("change", onChange)
    return () => scheme.removeEventListener("change", onChange)
  }, [])

  const saved = useRef<Preferences>(undefined)
  useEffect(() => {
    if (saved.current === preferences) return
    try {
      saved.current = saveShared(storageKey, saved.current, preferences, readPreferences)
      if (saved.current !== preferences) setPreferences(saved.current)
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }, [preferences])
  useEffect(() => watchShared(storageKey, () => {
    saved.current = readPreferences()
    setPreferences(saved.current)
  }), [])

  const reset = useCallback(() => {
    setPreferences(current => ({ ...defaults, reviewStartedAt: current.reviewStartedAt, readReplies: current.readReplies }))
  }, [])
  const value = useMemo<PreferencesValue>(() => ({
    preferences, dark, colorThemeId, storageError, keepAwakeError, highRefreshRateError, update, reset,
  }), [preferences, dark, colorThemeId, storageError, keepAwakeError, highRefreshRateError, update, reset])
  // A stable store lets selective consumers skip unrelated preference updates (such as sidebar toggles).
  const storeRef = useRef<PreferencesStore>(null)
  if (!storeRef.current) {
    const listeners = new Set<() => void>()
    const store: PreferencesStore = {
      snapshot: value,
      workspaceSnapshot: value,
      listeners,
      subscribe(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      getSnapshot() { return store.snapshot },
      getWorkspaceSnapshot() { return store.workspaceSnapshot },
    }
    storeRef.current = store
  }
  const store = storeRef.current
  useLayoutEffect(() => {
    if (store.snapshot === value) return
    const prev = store.snapshot
    store.snapshot = value
    if (!sameWorkspacePreferences(prev, value)) store.workspaceSnapshot = value
    for (const listener of store.listeners) listener()
  }, [store, value])

  return (
    <PreferencesContext.Provider value={store}>{children}</PreferencesContext.Provider>
  )
}

export function usePreference<T>(select: (state: PreferencesValue) => T): T {
  const store = useContext(PreferencesContext)
  if (!store) throw new Error("PreferencesProvider is required.")
  return useSyncExternalStore(store.subscribe, () => select(store.getSnapshot()))
}

/** Preferences excluding sidebar and workbench visibility, so toggling either pane never re-renders unrelated subtrees. */
export function useWorkspacePreferences(): WorkspacePreferencesValue {
  const store = useContext(PreferencesContext)
  if (!store) throw new Error("PreferencesProvider is required.")
  return useSyncExternalStore(store.subscribe, store.getWorkspaceSnapshot)
}

/** Reads the latest preferences synchronously inside event handlers without subscribing to updates. */
export function useReadPreferences() {
  const store = useContext(PreferencesContext)
  if (!store) throw new Error("PreferencesProvider is required.")
  return useCallback(() => store.getSnapshot().preferences, [store])
}

export function usePreferences() {
  return usePreference(state => state)
}
