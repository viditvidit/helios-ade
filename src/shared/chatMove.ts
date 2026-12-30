/** Largest move, counted before compression: missing commits, changed files and eligible untracked files. */
export const moveLimit = 100 * 1024 * 1024
export const moveId = /^move-[a-z0-9-]{8,64}$/

export type ChatMoveState = "capturing" | "sending" | "unpacking" | "done" | "failed" | "uncertain"
export type ChatMoveView = { id: string; threadId: string; modelId: string; sourceId: string; destinationId: string; state: ChatMoveState; error?: string; startedAt: number }
export const moveRunning = (state: ChatMoveState) => state === "capturing" || state === "sending" || state === "unpacking"

export interface ChatMoveAccess {
  views: () => readonly ChatMoveView[]
  start: (threadId: string, destinationId: string, modelId: string) => Promise<{ missingEnvironment: string[] }>
  /** Reads the destination's receipt for a move with an unknown outcome. Nothing is sent again. */
  check: (id: string) => Promise<void>
  keepOriginal: (id: string) => Promise<void>
  dismiss: (id: string) => Promise<void>
}
