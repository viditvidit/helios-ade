export type EditableFile = { text: string; hash: string }
export type FileEditDraft = { base: EditableFile; text: string; saving?: boolean; error?: string; conflict?: boolean; saved?: boolean }

// Keep unsaved text in memory when the user leaves the chat or workbench.
const drafts = new Map<string, FileEditDraft>()
const changes = new EventTarget()
let dirtyRevision = 0

export const fileEditDraft = (tabId: string) => drafts.get(tabId)
export const fileEditDirty = (draft?: FileEditDraft) => !!draft && draft.text !== draft.base.text
export const fileEditDirtyRevision = () => dirtyRevision

export function setFileEditDraft(tabId: string, draft?: FileEditDraft) {
  const wasDirty = fileEditDirty(drafts.get(tabId))
  if (draft) drafts.set(tabId, draft)
  else drafts.delete(tabId)
  if (wasDirty !== fileEditDirty(draft)) {
    dirtyRevision++
    changes.dispatchEvent(new Event("dirty"))
  }
  changes.dispatchEvent(new Event(tabId))
}

export function subscribeFileEdits(listener: () => void, tabId = "dirty") {
  changes.addEventListener(tabId, listener)
  return () => changes.removeEventListener(tabId, listener)
}
