/** Largest move, counted before compression: missing commits, changed files and selected untracked files. */
export const moveLimit = 100 * 1024 * 1024
export const moveId = /^move-[a-z0-9-]{8,64}$/

/** `stamp` identifies the file's state on disk at review time, so a later edit stops the move. */
export type MoveFile = { path: string; size: number; stamp: string }
export type SourceReview = {
  directory: string
  branch?: string
  base: string
  /** The destination already has a commit this checkout descends from. */
  shared: boolean
  /** Newest first, capped for display. `commitCount` is the full number. */
  commits: { hash: string; subject: string }[]
  commitCount: number
  commitBytes: number
  changed: (MoveFile & { status: "added" | "modified" | "deleted" })[]
  untracked: MoveFile[]
  /** Files that never leave the source computer. */
  stays: { path: string; reason: string }[]
  refusal?: string
}

/** Bytes the move would carry, before compression. */
export function moveSize(review: SourceReview, selected: string[]) {
  const chosen = new Set(selected)
  return review.commitBytes + [...review.changed, ...review.untracked.filter(({ path }) => chosen.has(path))].reduce((total, { size }) => total + size, 0)
}

type MovePlace = { computerId: string; directory: string; branch?: string }
export type ChatMoveReview = { id: string; threadId: string; source: MovePlace; destination: MovePlace; review: SourceReview
  /** Project folders on the source computer that the chat could also edit. Their changes stay there. */
  otherFolders: string[]
  /** Environment names saved for the source folder but not for the destination. Values are never copied. */
  missingEnvironment: string[] }
/** The destination has no checkout of this repository yet. */
export type MoveNeedsCheckout = { needsCheckout: true; reason: string }
export type ChatMoveState = "capturing" | "sending" | "unpacking" | "done" | "failed" | "uncertain"
export type ChatMoveView = { id: string; threadId: string; modelId: string; sourceId: string; destinationId: string; state: ChatMoveState; error?: string; startedAt: number }
export const moveRunning = (state: ChatMoveState) => state === "capturing" || state === "sending" || state === "unpacking"

export interface ChatMoveAccess {
  views: () => readonly ChatMoveView[]
  review: (threadId: string, destinationId: string) => Promise<ChatMoveReview | MoveNeedsCheckout>
  start: (id: string, modelId: string, untracked: string[]) => Promise<void>
  /** Reads the destination's receipt for a move with an unknown outcome. Nothing is sent again. */
  check: (id: string) => Promise<void>
  dismiss: (id: string) => Promise<void>
}
