import type { SessionEdit } from "./workspaceState"

/** Appends text to a chat's draft and puts the composer caret after it, the way generative UI actions join the draft. */
export function appendToChatDraft(edit: (update: SessionEdit) => void, chatId: string, text: string, separator = "\n\n") {
  edit(current => ({ draft: current.draft.trim() ? `${current.draft.trimEnd()}${separator}${text}` : text }))
  // The composer shows the new draft a frame later. Focus it then and put the caret after the added text.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const field = document.querySelector<HTMLElement>(`[data-chat-id="${CSS.escape(chatId)}"] [role="textbox"]`)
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
