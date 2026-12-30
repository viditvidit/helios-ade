import AsyncStorage from "@react-native-async-storage/async-storage"
import { useSyncExternalStore } from "react"

export type Grouping = "activity" | "projects"
const key = "helios.grouping"

let current: Grouping = "activity"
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
      if (saved === "projects" && current !== "projects") {
        current = "projects"
        emit()
      }
    }, () => { /* Keep Activity. */ })
  }
  return () => { listeners.delete(listener) }
}

function setGrouping(next: Grouping) {
  if (next === current) return
  current = next
  emit()
  AsyncStorage.setItem(key, next).catch(() => { /* The choice still holds until the app closes. */ })
}

/** The list view chosen on this phone, synchronized across Inbox and Settings. */
export function useGrouping() {
  const grouping = useSyncExternalStore(subscribe, () => current, () => current)
  return [grouping, setGrouping] as const
}
