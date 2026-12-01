import { Delete02Icon, Edit03Icon } from "@hugeicons/core-free-icons"
import { useContext, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { chatMentions } from "@/shared/chatMentions"
import { ChatMentionCatalog } from "./chatMentionCatalog"
import type { QueuedRun, QueuedRunAction } from "@/shared/runtime"

const actionClass = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring motion-safe:transition-[background-color,scale] motion-safe:duration-150 motion-safe:ease-out motion-safe:enabled:active:scale-[0.96]"

type QueueItem = Omit<QueuedRun, "threadId">

export type QueueControls = {
  items: readonly QueueItem[]
  change: (input: Exclude<QueuedRunAction, { action: "edit" }>) => Promise<void>
}

function QueuedPrompt({ prompt }: { prompt: string }) {
  const listChats = useContext(ChatMentionCatalog)
  let preview = "", offset = 0
  for (const { name, start, token } of chatMentions(prompt)) {
    preview += prompt.slice(offset, start) + "@" + (listChats().get(name)?.title ?? "Unavailable chat")
    offset = start + token.length
  }
  preview += prompt.slice(offset)
  return <p className="min-w-0 flex-1 truncate" title={preview}>{preview}</p>
}

export function QueuedFollowUps({ items, change, onEdit, activeSteerRunId, resumeLabel = "Resume" }: QueueControls & {
  onEdit: (item: QueueItem) => Promise<void>
  activeSteerRunId?: string
  resumeLabel?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function update(action: () => Promise<void>) {
    setBusy(true)
    setError("")
    try {
      await action()
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally { setBusy(false) }
  }

  if (!items.length && !error) return null
  return <section className="min-w-0 text-sm" aria-label="Queued follow-ups">
    <ul className="max-h-28 overflow-auto overscroll-contain">
      {items.map(item => <li key={item.id} className="flex min-w-0 items-center gap-1.5 px-2 py-0.5">
        <QueuedPrompt prompt={item.prompt || `${item.attachments?.length ?? 0} attachment${item.attachments?.length === 1 ? "" : "s"}`} />
        {Boolean(item.prompt && item.attachments?.length) && <span className="shrink-0 text-xs text-muted-foreground">+{item.attachments!.length} attached</span>}
        <span className="shrink-0 text-xs text-muted-foreground" title={item.reason}>{item.state === "held" ? "Held" : "Queued"}
          {item.reason && <span className="sr-only">. {item.reason}</span>}</span>
        {item.state === "held" && <Button type="button" size="xs" variant="ghost" className={actionClass} disabled={busy} onClick={() => void update(() => change({ id: item.id, action: "resume" }))}>{resumeLabel}</Button>}
        {activeSteerRunId && item.steerRunId === activeSteerRunId && <Button type="button" size="xs" variant="ghost" className={actionClass} disabled={busy}
          aria-label="Steer queued message" title="Send to the current turn now" onClick={() => void update(() => change({ id: item.id, action: "steer", runId: activeSteerRunId }))}>Steer</Button>}
        <IconButton label="Edit queued message" title="Edit in composer" size="icon-xs" className={actionClass} disabled={busy} onClick={() => void update(() => onEdit(item))}>
          <Icon icon={Edit03Icon} />
        </IconButton>
        <IconButton label="Delete queued message" title="Delete queued message" size="icon-xs" className={actionClass} disabled={busy} onClick={() => void update(() => change({ id: item.id, action: "discard" }))}>
          <Icon icon={Delete02Icon} />
        </IconButton>
      </li>)}
    </ul>
    {error && <p role="alert" className="px-2 py-1 text-xs text-destructive">{error}</p>}
  </section>
}
