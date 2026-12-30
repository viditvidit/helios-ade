import type { SessionEdit } from "./workspaceState"

function chatPrompt(chatId: string) {
  const chat = `[data-chat-id="${CSS.escape(chatId)}"]`
  return Array.from(document.querySelectorAll<HTMLElement>(`${chat} [role="textbox"][aria-label="Prompt"]`))
    .find(field => field.closest("[data-chat-id]")?.matches(chat))
}

export function addReferenceToChatDraft(edit: (update: SessionEdit) => void, chatId: string, text: string, separator?: string) {
  const field = chatPrompt(chatId)
  if (field && !field.dispatchEvent(new CustomEvent("helios-insert-reference", { detail: text, cancelable: true }))) return
  appendToChatDraft(edit, chatId, `${text} `, separator)
}

/** Appends text to a chat's draft and puts the composer caret after it, the way generative UI actions join the draft. */
export function appendToChatDraft(edit: (update: SessionEdit) => void, chatId: string, text: string, separator = "\n\n") {
  edit(current => ({ draft: current.draft.trim() ? `${current.draft.trimEnd()}${separator}${text}` : text }))
  // The composer shows the new draft a frame later. Focus it then and put the caret after the added text.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const field = chatPrompt(chatId)
    if (!field) return
    field.focus({ preventScroll: true })
    const range = document.createRange()
    range.selectNodeContents(field)
    range.collapse(false)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    field.scrollTop = field.scrollHeight
  }))
}
