import assert from "node:assert/strict"
import test from "node:test"
import { isEditSubmitEnter, resolveComposerEnter, sameAttachments } from "./composerShortcuts.ts"

const baseKey = {
  key: "Enter",
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  isComposing: false,
  keyCode: 13,
}

const newChatState = {
  mac: true,
  sendOn: "enter",
  empty: true,
  sideChat: false,
  running: false,
  comparing: false,
  canSend: true,
  canSubmit: true,
  hasCommandSubmit: false,
}

test("new main chat shortcuts with sendOn=enter: Enter submits, Cmd+Enter spins off in background, Cmd+Shift+Enter sends temporary", () => {
  assert.equal(resolveComposerEnter(baseKey, newChatState), "submit")
  assert.equal(resolveComposerEnter({ ...baseKey, shiftKey: true }, newChatState), "newline")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true }, newChatState), "background")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true, shiftKey: true }, newChatState), "temporary")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true, altKey: true }, newChatState), "newline")
})

test("new main chat shortcuts with sendOn=ctrlEnter: Cmd+Enter submits, Cmd+Option+Enter spins off in background, Cmd+Shift+Enter sends temporary", () => {
  const ctrlState = { ...newChatState, sendOn: "ctrlEnter" }
  assert.equal(resolveComposerEnter(baseKey, ctrlState), "newline")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true }, ctrlState), "submit")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true, altKey: true }, ctrlState), "background")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true, shiftKey: true }, ctrlState), "temporary")
})

test("non-Mac uses Ctrl+Enter (sendOn=enter) and Ctrl+Alt+Enter (sendOn=ctrlEnter) for background spin-off", () => {
  const linuxEnter = { ...newChatState, mac: false, sendOn: "enter" }
  assert.equal(resolveComposerEnter({ ...baseKey, ctrlKey: true }, linuxEnter), "background")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true }, linuxEnter), "newline")

  const linuxCtrlEnter = { ...newChatState, mac: false, sendOn: "ctrlEnter" }
  assert.equal(resolveComposerEnter({ ...baseKey, ctrlKey: true }, linuxCtrlEnter), "submit")
  assert.equal(resolveComposerEnter({ ...baseKey, ctrlKey: true, altKey: true }, linuxCtrlEnter), "background")
})

test("background spin-off and temporary send stay limited to idle main new chats without command submits", () => {
  const existingIdle = { ...newChatState, empty: false }
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true }, existingIdle), "newline")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true, shiftKey: true }, existingIdle), "newline")

  const side = { ...newChatState, sideChat: true }
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true }, side), "newline")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true, shiftKey: true }, side), "newline")

  const comparing = { ...newChatState, comparing: true }
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true }, comparing), "newline")

  const command = { ...newChatState, hasCommandSubmit: true }
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true }, command), "newline")
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true, shiftKey: true }, command), "newline")

  const running = { ...newChatState, empty: false, running: true }
  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true }, running), "alternateFollowUp")
  assert.equal(resolveComposerEnter(baseKey, running), "submit")

  assert.equal(resolveComposerEnter({ ...baseKey, metaKey: true, isComposing: true }, newChatState), "newline")
})

test("edit composer submit matches sendOn and ignores Shift+Enter / Alt+Enter / IME composition", () => {
  assert.equal(isEditSubmitEnter(baseKey, "enter"), true)
  assert.equal(isEditSubmitEnter({ ...baseKey, shiftKey: true }, "enter"), false)
  assert.equal(isEditSubmitEnter({ ...baseKey, metaKey: true }, "enter"), false)
  assert.equal(isEditSubmitEnter({ ...baseKey, isComposing: true }, "enter"), false)

  assert.equal(isEditSubmitEnter(baseKey, "ctrlEnter"), false)
  assert.equal(isEditSubmitEnter({ ...baseKey, metaKey: true }, "ctrlEnter"), true)
  assert.equal(isEditSubmitEnter({ ...baseKey, ctrlKey: true }, "ctrlEnter"), true)
  assert.equal(isEditSubmitEnter({ ...baseKey, metaKey: true, shiftKey: true }, "ctrlEnter"), false)
})

test("sameAttachments detects additions, removals, reordering, and metadata changes", () => {
  const a = { hash: "1".repeat(64), name: "a.png", mimeType: "image/png", size: 100 }
  const b = { hash: "2".repeat(64), name: "b.txt", mimeType: "text/plain", size: 50 }
  assert.equal(sameAttachments(undefined, []), true)
  assert.equal(sameAttachments([a], [a]), true)
  assert.equal(sameAttachments([a], [a, b]), false)
  assert.equal(sameAttachments([a, b], [b, a]), false)
  assert.equal(sameAttachments([a], []), false)
})
