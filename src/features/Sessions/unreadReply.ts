import type { Preferences } from "@/shared/PreferencesProvider"
import type { Turn } from "./workspaceState"
import type { ChatSummary } from "@/shared/chatSummary"

export type ReplyReadState = Pick<Preferences, "reviewStartedAt" | "readReplies">

export function unreadSummaryAt(chatId: string, turn: ChatSummary["lastTurn"], state: ReplyReadState) {
  if (!turn || turn.pendingAdmission || turn.stopped || turn.error || (turn.runState && turn.runState !== "completed")) return
  if (!turn.runState && !turn.changedFiles && !turn.hasReply) return
  const finished = turn.finishedAt ?? turn.startedAt
  if (finished && finished > (state.readReplies[chatId] ?? state.reviewStartedAt)) return finished
}

export function unreadReplyAt(chatId: string, turn: Turn | undefined, state: ReplyReadState) {
  if (!turn || turn.pendingAdmission || turn.stopped || turn.error || (turn.runState && turn.runState !== "completed")) return
  if (!turn.runState && !turn.fileChanges?.length && !turn.parts.some(part => part.type === "text" && part.phase !== "reasoning" && part.text.trim())) return
  const finished = turn.finishedAt ?? turn.startedAt
  if (finished && finished > (state.readReplies[chatId] ?? state.reviewStartedAt)) return finished
}
