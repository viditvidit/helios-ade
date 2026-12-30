import type { ChatAttachment } from "@/shared/chatAttachments"

export type ComposerSendOn = "ctrlEnter" | "enter"

export type ComposerEnterKey = {
  key: string
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  isComposing?: boolean
  keyCode?: number
}

export type ComposerEnterState = {
  mac: boolean
  sendOn: ComposerSendOn
  empty: boolean
  sideChat: boolean
  running: boolean
  comparing: boolean
  canSend: boolean
  canSubmit: boolean
  hasCommandSubmit: boolean
}

export type ComposerEnterAction =
  | "submit"
  | "temporary"
  | "background"
  | "alternateFollowUp"
  | "newline"

export function resolveComposerEnter(event: ComposerEnterKey, state: ComposerEnterState): ComposerEnterAction {
  const composing = event.isComposing || event.keyCode === 229
  if (event.key !== "Enter" || composing) return "newline"
  const modified = event.metaKey || event.ctrlKey
  const primaryModifier = state.mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  const canLaunchNewChat = state.empty && !state.sideChat && !state.running && !state.comparing &&
    state.canSend && state.canSubmit && !state.hasCommandSubmit

  if (event.shiftKey) {
    return modified && !event.altKey && canLaunchNewChat ? "temporary" : "newline"
  }
  if (canLaunchNewChat) {
    const backgroundChord = state.sendOn === "enter"
      ? primaryModifier && !event.altKey
      : primaryModifier && event.altKey
    if (backgroundChord) return "background"
  }
  if (event.altKey) return "newline"
  if (state.running && modified && !state.comparing) {
    return primaryModifier ? "alternateFollowUp" : "newline"
  }
  if (!state.running && (state.sendOn === "ctrlEnter" ? !modified : modified)) return "newline"
  return state.canSubmit ? "submit" : "newline"
}

export function isEditSubmitEnter(event: ComposerEnterKey, sendOn: ComposerSendOn): boolean {
  const composing = event.isComposing || event.keyCode === 229
  if (event.key !== "Enter" || event.altKey || event.shiftKey || composing) return false
  const modified = event.metaKey || event.ctrlKey
  return sendOn === "ctrlEnter" ? modified : !modified
}

export function sameAttachments(a?: readonly ChatAttachment[], b?: readonly ChatAttachment[]): boolean {
  const left = a ?? []
  const right = b ?? []
  if (left.length !== right.length) return false
  return left.every((file, index) => {
    const other = right[index]
    return file.hash === other.hash && file.name === other.name && file.mimeType === other.mimeType && file.size === other.size
  })
}
