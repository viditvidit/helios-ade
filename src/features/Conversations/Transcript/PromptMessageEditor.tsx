import { createContext, useContext, useRef, useState } from "react"
import type { ComponentProps } from "react"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { usePreference } from "@/shared/PreferencesProvider"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { incompleteModelCommand, modelCommandCalls } from "@/shared/heliosCommands"
import type { WorkspaceRunner } from "@/shared/runner"
import { ChatAttachments } from "../Attachments/ChatAttachments"
import { PromptMentions } from "../Composer/PromptMentions"
import { isEditSubmitEnter, sameAttachments } from "../Composer/composerShortcuts"
import { nativeCommandPrompt } from "../Composer/promptTokens"
import { useFileAttachments } from "../Composer/useComposerAttachments"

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
  const placedCursor = useRef(false)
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

  return <form data-prompt-editing className="relative z-20 flex w-full flex-col gap-1"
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
    {files.length > 0 && <div className="self-end"><ChatAttachments files={files} read={readAttachment} remove={saving ? undefined : attachments.remove} /></div>}
    {attachments.error && <p role="alert" className="text-end text-xs text-destructive">{attachments.error}</p>}
    {attachments.busy && <p role="status" className="sr-only">Preparing attachments…</p>}
    {attachmentBlock && <p role="status" className="text-end text-xs text-muted-foreground">{attachmentBlock}</p>}
    {dragging && canAttach && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-xl border border-dashed bg-card/95 text-sm text-muted-foreground">Drop files to attach</div>}
    {/* Keep Bubble static so PromptMentions' menu spans the form width instead of shrinking to short prompts. */}
    <Bubble align="end" variant="secondary" className="static data-[align=end]:max-w-[90%]">
      <BubbleContent className={config
        ? "select-text [&_[role=textbox]]:min-h-0 [&_[role=textbox]]:overflow-x-hidden [&_[role=textbox]]:rounded-none [&_[role=textbox]]:py-0 [&_[role=textbox]]:ps-0 [&_[role=textbox]]:pe-0.5 [&_[role=textbox]]:-me-0.5 [&_[role=textbox]]:leading-relaxed"
        : "grid grid-cols-1 select-text"}>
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
          : <>
            <span className="invisible col-start-1 row-start-1 min-h-0 min-w-0 [font:inherit] whitespace-pre-wrap wrap-anywhere" aria-hidden="true">{revision + "\u200b"}</span>
            <textarea className="col-start-1 row-start-1 min-h-0 min-w-0 w-full resize-none overflow-hidden border-0 bg-transparent p-0 [contain:inline-size] [font:inherit] whitespace-pre-wrap wrap-anywhere outline-none shadow-none"
              aria-label="Edit message" rows={1} autoFocus value={revision} readOnly={saving}
              onFocus={event => {
                if (placedCursor.current) return
                placedCursor.current = true
                const end = event.currentTarget.value.length
                event.currentTarget.setSelectionRange(end, end)
              }}
              onChange={event => { onError(""); setRevision(event.target.value) }}
              onKeyDown={event => {
                if (event.key === "Escape" && !saving) { event.preventDefault(); event.stopPropagation(); onCancel(); return }
                if (isEditSubmitEnter(event.nativeEvent, sendOn) && canSave) { event.preventDefault(); if (!event.repeat) submitEdit() }
              }} />
          </>}
      </BubbleContent>
    </Bubble>
    <div className="flex justify-end gap-1" role="group" aria-label="Edit message controls">
      <Button type="button" size="xs" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button>
      <Button type="submit" size="xs" disabled={!canSave} title="Replace this message and regenerate from here">Save and resend</Button>
    </div>
  </form>
}
