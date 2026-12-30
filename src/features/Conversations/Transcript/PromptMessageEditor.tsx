import { createContext, useContext, useRef, useState } from "react"
import type { ComponentProps } from "react"
import { PlusSignIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group"
import { usePreference } from "@/shared/PreferencesProvider"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { incompleteModelCommand, modelCommandCalls } from "@/shared/heliosCommands"
import type { WorkspaceRunner } from "@/shared/runner"
import { ChatAttachments } from "../Attachments/ChatAttachments"
import { PromptMentions } from "../Composer/PromptMentions"
import { isEditSubmitEnter, sameAttachments } from "../Composer/composerShortcuts"
import { nativeCommandPrompt } from "../Composer/promptTokens"
import { attachmentAccept, useFileAttachments } from "../Composer/useComposerAttachments"

export type PromptEditConfig = Pick<
  ComponentProps<typeof PromptMentions>,
  "chatId" | "directory" | "projectId" | "computers" | "currentComputerId" | "computerName" |
  "recentFiles" | "commands" | "agentLabel" | "models" | "usage" | "loadSkills" | "loadApps" | "loadScratchpads"
> & {
  uploadAttachment?: WorkspaceRunner["uploadAttachment"]
  imagesAllowed: boolean
}

export const PromptEditContext = createContext<PromptEditConfig | undefined>(undefined)

export function PromptMessageEditor({
  originalPrompt,
  originalAttachments,
  readAttachment,
  saving,
  onSave,
  onCancel,
  onError,
}: {
  originalPrompt: string
  originalAttachments?: ChatAttachment[]
  readAttachment?: WorkspaceRunner["readAttachment"]
  saving: boolean
  onSave: (prompt: string, attachments: ChatAttachment[]) => Promise<void>
  onCancel: () => void
  onError: (message: string) => void
}) {
  const config = useContext(PromptEditContext)
  const sendOn = usePreference(state => state.preferences.sendOn)
  const [revision, setRevision] = useState(originalPrompt)
  const [files, setFiles] = useState<ChatAttachment[]>(() => originalAttachments ?? [])
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const picker = useRef<HTMLInputElement>(null)
  const canAttach = Boolean(config?.uploadAttachment && !saving)
  const imagesAllowed = config?.imagesAllowed ?? true
  const attachments = useFileAttachments(files, config?.uploadAttachment, setFiles, imagesAllowed)
  const prompt = files.length ? revision : nativeCommandPrompt(revision)
  const attachmentBlock = attachments.selectionError ||
    (files.some(file => file.mimeType !== "text/plain") && !imagesAllowed
      ? "Choose an agent that accepts images or remove the image attachments."
      : files.length && /^\s*\/[\w-]/.test(prompt) && !modelCommandCalls(prompt)
        ? "Send attachments in a regular message."
        : undefined)
  const changed = revision.trim() !== originalPrompt.trim() || !sameAttachments(files, originalAttachments)
  const canSave = !saving && !attachments.busy && !attachmentBlock && Boolean(revision.trim() || files.length) && changed

  function submitEdit() {
    if (!canSave) return
    if (incompleteModelCommand(revision)) {
      onError(/^\s*\/review/i.test(revision)
        ? "Choose one model for /review."
        : "Add the task after the model. /consult takes up to four models; /delegate takes one.")
      return
    }
    onError("")
    void onSave(prompt, files)
  }

  return <form data-prompt-editing className="relative z-20 flex w-full flex-col rounded-[18px] border border-border/30 bg-card shadow-[0_6px_20px_rgb(0_0_0/.12)]"
    aria-label="Edit message"
    onKeyDown={event => {
      if (event.defaultPrevented) return
      if (event.key === "Escape" && !saving) {
        event.preventDefault()
        event.stopPropagation()
        onCancel()
      }
    }}
    onDragEnter={event => {
      if (!event.dataTransfer.types.includes("Files")) return
      event.preventDefault()
      dragDepth.current++
      setDragging(true)
    }}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes("Files")) return
      event.preventDefault()
      event.dataTransfer.dropEffect = canAttach && !attachments.busy ? "copy" : "none"
    }}
    onDragLeave={() => {
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (!dragDepth.current) setDragging(false)
    }}
    onDrop={event => {
      dragDepth.current = 0
      setDragging(false)
      const incoming = Array.from(event.dataTransfer.files)
      if (!incoming.length) return
      event.preventDefault()
      if (canAttach) void attachments.add(incoming)
    }}
    onSubmit={event => {
      event.preventDefault()
      submitEdit()
    }}>
    <input ref={picker} type="file" hidden multiple accept={attachmentAccept} aria-label="Select attachments" onChange={event => {
      void attachments.add(Array.from(event.currentTarget.files ?? []))
      event.currentTarget.value = ""
    }} />
    <ChatAttachments files={files} read={readAttachment} remove={saving ? undefined : attachments.remove} />
    {attachments.error && <p role="alert" className="px-3 pt-2 text-xs text-destructive">{attachments.error}</p>}
    {(attachments.busy || attachmentBlock) && <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">
      {attachments.busy ? "Preparing attachments…" : attachmentBlock}
    </p>}
    {dragging && canAttach && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-[inherit] border border-dashed bg-card/95 text-sm text-muted-foreground">Drop files to attach</div>}
    {config ? <PromptMentions
      chatId={config.chatId}
      directory={config.directory}
      projectId={config.projectId}
      computers={config.computers}
      currentComputerId={config.currentComputerId}
      computerName={config.computerName}
      recentFiles={config.recentFiles}
      commands={config.commands}
      agentLabel={config.agentLabel}
      models={config.models}
      usage={config.usage}
      loadSkills={config.loadSkills}
      loadApps={config.loadApps}
      loadScratchpads={config.loadScratchpads}
      menuPlacement="auto"
      aria-label="Edit message"
      placeholder="Edit message…"
      autoFocus
      value={revision}
      readOnly={saving}
      onPasteFiles={canAttach ? incoming => { void attachments.add(incoming, true) } : undefined}
      change={value => { onError(""); setRevision(value) }}
      onKeyDown={event => {
        if (event.key === "Escape" && !saving) {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
          return
        }
        if (!isEditSubmitEnter(event.nativeEvent, sendOn)) return
        if (!canSave) return
        event.preventDefault()
        if (!event.repeat) submitEdit()
      }} />
      : <textarea className="min-h-[45px] w-full resize-none border-0 bg-transparent px-3 pt-2 pb-[3px] text-[length:14px] whitespace-pre-wrap wrap-anywhere outline-none"
        aria-label="Edit message" rows={2} autoFocus value={revision} readOnly={saving}
        onChange={event => { onError(""); setRevision(event.target.value) }}
        onKeyDown={event => {
          if (event.key === "Escape" && !saving) { event.preventDefault(); event.stopPropagation(); onCancel(); return }
          if (isEditSubmitEnter(event.nativeEvent, sendOn) && canSave) { event.preventDefault(); if (!event.repeat) submitEdit() }
        }} />}
    <InputGroupAddon align="block-end" className="flex min-w-0 items-center gap-1.5 px-[7px] pt-0.5 pb-1.5" role="group" aria-label="Edit message controls">
      {config?.uploadAttachment && <InputGroupButton type="button" className="shrink-0 rounded-full text-muted-foreground" size="icon-sm" variant="ghost"
        disabled={!canAttach || attachments.busy} aria-label="Attach files" onClick={() => picker.current?.click()}>
        <Icon icon={PlusSignIcon} />
      </InputGroupButton>}
      <span className="ms-auto" aria-hidden="true" />
      <Button type="button" size="xs" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button>
      <Button type="submit" size="xs" disabled={!canSave} title="Replace this message and regenerate from here">Save and resend</Button>
    </InputGroupAddon>
  </form>
}
