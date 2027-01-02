import AsyncStorage from "@react-native-async-storage/async-storage"
import { useSyncExternalStore } from "react"

export const groupingOptions = [
  { value: "activity", label: "Activity", detail: "Group chats by status" },
  { value: "projects", label: "Projects", detail: "Group chats by project" },
] as const
export const sortOptions = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "title", label: "Title A–Z" },
] as const

type Grouping = typeof groupingOptions[number]["value"]
export type ChatSort = typeof sortOptions[number]["value"]
type View = { grouping: Grouping; sort: ChatSort; compact: boolean; expanded: Record<string, boolean> }

const key = "helios.grouping"
const defaults: View = { grouping: "activity", sort: "newest", compact: false, expanded: {} }
let current = defaults
let hydrated = false
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!hydrated) {
    hydrated = true
    AsyncStorage.getItem(key).then(saved => {
      if (!saved || current !== defaults) return
      // Earlier versions stored just the grouping name.
      const view = saved.startsWith("{") ? JSON.parse(saved) : { grouping: saved }
      current = {
        grouping: groupingOptions.find(item => item.value === view.grouping)?.value ?? defaults.grouping,
        sort: sortOptions.find(item => item.value === view.sort)?.value ?? defaults.sort,
        compact: view.compact === true,
        expanded: view.expanded ?? {},
      }
      emit()
    }).catch(() => { /* Keep the defaults. */ })
  }
  return () => { listeners.delete(listener) }
}

export function setInboxView(change: Partial<View>) {
  current = { ...current, ...change }
  emit()
  AsyncStorage.setItem(key, JSON.stringify(current)).catch(() => { /* Keep the choice for this session. */ })
}

export function setExpanded(ids: string[], open: boolean) {
  const expanded = { ...current.expanded }
  for (const id of ids) expanded[id] = open
  setInboxView({ expanded })
}

export function useCompactRows() {
  return useSyncExternalStore(subscribe, () => current.compact, () => defaults.compact)
}

export function useInboxView() {
  return useSyncExternalStore(subscribe, () => current, () => current)
}
