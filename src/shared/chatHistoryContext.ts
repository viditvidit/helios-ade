import { createContext } from "react"
import type { Session } from "@/features/Sessions"

export type ChatHistoryControls = {
  viewVisible: boolean
  ensureHistory: (id: string) => Promise<Session>
  loadOlder: (id: string) => Promise<Session>
  loadComplete: (id: string) => Promise<Session>
}

export const ChatHistoryContext = createContext<ChatHistoryControls | undefined>(undefined)
