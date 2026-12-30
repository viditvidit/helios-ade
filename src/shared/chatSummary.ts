import { previewText, proseParagraph } from "./previewText.ts"
import { gitHubRefsInText, type GitHubRef } from "./github.ts"
import { visibleConversationTurns } from "./conversationHistory.ts"
import type { SavedTurn } from "./hub.ts"
import { proposedPlanTag, type RunView } from "./runtime.ts"

type SummaryTurn = SavedTurn & { pendingAdmission?: true }
/** A summary keeps the files changed last; raise this if larger chats need exact counts. */
export const maxChangedPaths = 500

export type ChatSummary = {
  hasHistory: boolean
  hasFileChanges?: boolean
  /** Files the chat's turns changed, relative to its checkout or absolute in another folder. */
  changedPaths?: string[]
  lastTurn?: Omit<SummaryTurn, "parts" | "prompt" | "fileChanges" | "images" | "attachments" | "media" | "steers" | "commands"> & { hasReply: boolean; changedFiles: number; hasProposedPlan?: boolean }
  preview: string
  lastAcceptedPromptAt?: number
  notification: string
  ancestry: Pick<SavedTurn, "id" | "continuationOf" | "startedAt" | "participantName" | "providerKind">[]
  branch?: string
  branchTurn?: string
  pullRequests: string[]
  githubRefs: { runId: string; ref: GitHubRef }[]
  computerId?: string
  directory?: string
  runBranch?: string
}

type TurnFacts = { branch?: string; pullRequests: string[]; githubRefs: GitHubRef[] }
// Turn objects are immutable in renderer state. Cached facts avoid rescanning old tool output while a new turn streams.
const factsByTurn = new WeakMap<SummaryTurn, TurnFacts>()
export function turnFacts(turn: SummaryTurn): TurnFacts {
  const cached = factsByTurn.get(turn)
  if (cached) return cached
  let branch: string | undefined
  const pullRequests: string[] = []
  for (const part of turn.parts) {
    if (part.type !== "tool") continue
    for (const match of part.output.matchAll(/^(?:On branch ([^\s]+)|Switched to (?:a new )?branch '([^']+)'|## ([^\s]+?)\.\.\.[^\s]+)(?:\s|$|\.\.\.)/gm)) branch = match[1] ?? match[2] ?? match[3]
    if (part.status !== "failed" && /\bgh\s+pr\s+(?:create|edit|ready|merge|close|reopen|comment|review)\b/.test([part.name, ...(part.action?.targets ?? [])].join(" "))) {
      for (const match of part.output.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\b/gi)) pullRequests.push(match[0])
    }
  }
  const text = turn.parts.flatMap(part => part.type === "text" ? [part.text] : []).join("\n")
  const result = { branch, pullRequests, githubRefs: [...gitHubRefsInText(text, true), ...gitHubRefsInText(turn.prompt, false)] }
  factsByTurn.set(turn, result)
  return result
}

/** Derive the same compact metadata on the hub and for loaded renderer histories. */
export function summarizeThread(thread: { turns: readonly SummaryTurn[] }, runs: readonly Pick<RunView, "id" | "hostId" | "executionDirectory" | "projectDirectory" | "branch">[] = []): ChatSummary {
  const turns = thread.turns
  const last = turns.at(-1)
  let preview = ""
  if (last) {
    for (let index = last.parts.length - 1; index >= 0; index--) {
      const part = last.parts[index]
      if (part.type !== "text" || part.phase === "reasoning" || !part.text.trim()) continue
      preview = proseParagraph(part.text)
      if (preview) break
    }
    preview ||= last.prompt
  }
  let branch: string | undefined, branchTurn: string | undefined
  for (const turn of turns) {
    const found = turnFacts(turn).branch
    if (found) { branch = found; branchTurn = turn.id }
  }
  const pullRequests = new Set<string>()
  for (const turn of visibleConversationTurns(turns.filter(turn => !turn.replacesTurnId || !turn.pendingAdmission))) {
    for (const url of turnFacts(turn).pullRequests) { pullRequests.delete(url); pullRequests.add(url) }
  }
  const githubRefs = [...turns].reverse().flatMap(turn => turnFacts(turn).githubRefs.map(ref => ({ runId: turn.id, ref })))
  const run = [...runs].reverse().find(run => run.id === last?.id)
  const lastTurn = last && (() => {
    const { parts, prompt: _prompt, fileChanges, images: _images, attachments: _attachments, media: _media, steers: _steers, commands: _commands, ...metadata } = last
    const hasProposedPlan = parts.some(part => part.type === "text" && !part.phase && part.text.search(proposedPlanTag) !== -1)
    return { ...metadata, hasReply: parts.some(part => part.type === "text" && part.phase !== "reasoning" && Boolean(part.text.trim())), changedFiles: fileChanges?.length ?? 0, hasProposedPlan: hasProposedPlan || undefined }
  })()
  // Plain text, so the system notification shows no Markdown, links' paths, or plan tags.
  const notification = previewText(last?.parts.flatMap(part => part.type === "text" && !part.phase ? [part.text.replace(/```(?:openui(?:-lang)?|mermaid|html-preview|svg-preview)[\s\S]*?```/g, "").trim()] : []).filter(Boolean).at(-1) ?? "").slice(0, 300)
  let lastAcceptedPromptAt: number | undefined
  for (let index = turns.length - 1; index >= 0; index--) {
    const turn = turns[index]
    if (!turn.continuationOf && !turn.pendingAdmission && (turn.runState || (turn.finishedAt && !turn.error && !turn.stopped))) {
      lastAcceptedPromptAt = turn.startedAt
      break
    }
  }
  const changedPaths = new Set<string>()
  for (let index = turns.length - 1; index >= 0 && changedPaths.size < maxChangedPaths; index--) {
    for (const file of turns[index].fileChanges ?? []) if (changedPaths.size < maxChangedPaths) changedPaths.add(file.path)
  }
  const hasFileChanges = turns.some(turn => !!turn.fileChanges?.length) || undefined
  return { hasHistory: turns.length > 0, hasFileChanges, changedPaths: changedPaths.size ? [...changedPaths] : undefined, lastTurn, lastAcceptedPromptAt, preview: preview.slice(0, 2048), notification, ancestry: turns.map(({ id, continuationOf, startedAt, participantName, providerKind }) => ({ id, continuationOf, startedAt, participantName, providerKind })), branch, branchTurn, pullRequests: [...pullRequests], githubRefs, computerId: run?.hostId, directory: run?.executionDirectory ?? run?.projectDirectory, runBranch: run?.branch }
}
