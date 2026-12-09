import { useEffect, useState } from "react"
import { ownChatWindow } from "./useChatWindows"

export const CHAT_PANE_MIN = 360
export const SPLIT_WORKBENCH_BREAKPOINT = 1280

export type ChatPane = "primary" | "secondary"
export type SplitSide = "left" | "right"
type SplitView = {
  projectId: string
  secondaryId: string
  side: SplitSide
  ratio: number
  activePane: ChatPane
}

const storageKey = `helios:split-view:v1:${ownChatWindow ?? "main"}`

function readSplit(): SplitView | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null")
    if (value && typeof value.projectId === "string" && typeof value.secondaryId === "string" &&
        (value.side === "left" || value.side === "right") &&
        (value.activePane === "primary" || value.activePane === "secondary") &&
        Number.isFinite(value.ratio) && value.ratio > 0 && value.ratio < 1) return value
  } catch { /* Use the default layout when storage is unavailable. */ }
}

export function useSplitView() {
  const [split, setSplit] = useState(readSplit)

  useEffect(() => {
    try {
      if (split) localStorage.setItem(storageKey, JSON.stringify(split))
      else localStorage.removeItem(storageKey)
    } catch { /* Keep the in-memory layout. */ }
  }, [split])

  return [split, setSplit] as const
}
