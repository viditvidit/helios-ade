import type { SavedThread, SavedTurn } from "./hub.ts"

export function nativeChatTitle(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 200) || undefined : undefined
}

type TitleTurn = Pick<SavedTurn, "prompt" | "attachments" | "nativeTitle">

export function promptTitle(turn: TitleTurn) {
  return (turn.prompt || turn.attachments?.[0]?.name || "").replace(/\s+/g, " ").slice(0, 80)
}

export function agentChatTitle(chat: Pick<SavedThread, "title" | "automaticTitle" | "importInfo">, turns: TitleTurn[]) {
  if (chat.importInfo || chat.automaticTitle === false || !turns.length) return
  // Older chats only stored the displayed title. Preserve names that differ from the original prompt.
  if (chat.automaticTitle === undefined && chat.title !== promptTitle(turns[0])) return
  const title = turns.find(turn => turn.nativeTitle)?.nativeTitle
  if (title && (chat.title !== title || chat.automaticTitle !== true)) return { title, automaticTitle: true }
}
