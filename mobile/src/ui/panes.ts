import AsyncStorage from "@react-native-async-storage/async-storage"
import { useSyncExternalStore } from "react"
import { useWindowDimensions } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

export const sidebarWidth = 300
/** Both sides of an open iPhone Duo and an iPad are longer than this. A phone on its side is not. */
const wideFrom = 600
/** The narrowest pane that holds a chat beside its workbench. */
const splitFrom = 560
const key = "helios.sidebar"

let open = true
let hydrated = false
const listeners = new Set<() => void>()
const emit = () => { for (const listener of listeners) listener() }

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!hydrated) {
    hydrated = true
    AsyncStorage.getItem(key).then(saved => {
      if (saved === "closed" && open) { open = false; emit() }
    }, () => { /* Keep it open. */ })
  }
  return () => { listeners.delete(listener) }
}

export function setSidebar(next: boolean) {
  if (next === open) return
  open = next
  emit()
  AsyncStorage.setItem(key, next ? "open" : "closed").catch(() => { /* The choice still holds until the app closes. */ })
}

/** How the window is divided. It follows the window's size, so folding, rotating and multitasking all update it. */
export function usePanes() {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const sidebarOpen = useSyncExternalStore(subscribe, () => open, () => open)
  const wide = Math.min(width, height) >= wideFrom
  const sidebar = wide && sidebarOpen
  const usable = width - insets.left - insets.right
  const detailWidth = sidebar ? usable - sidebarWidth : usable
  return {
    /** Room for a sidebar. */
    wide,
    sidebar,
    detailWidth,
    /** The workbench fits beside the chat. */
    split: wide && detailWidth >= splitFrom,
    /** It would fit if the sidebar closed. */
    splitNeedsSidebar: sidebar && detailWidth < splitFrom && usable >= splitFrom,
  }
}
