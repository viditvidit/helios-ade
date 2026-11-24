import { Delete02Icon, Edit03Icon } from "@hugeicons/core-free-icons"
import { useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Textarea } from "@/components/ui/textarea"
import type { QueuedRun, QueuedRunAction } from "@/shared/runtime"

export function QueuedFollowUps({ items, change, resumeLabel = "Resume" }: {
  items: readonly Omit<QueuedRun, "threadId">[]
  change: (input: QueuedRunAction) => Promise<void>
  resumeLabel?: string
}) {
  const [editing, setEditing] = useState<{ id: string; prompt: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function update(input: QueuedRunAction) {
    setBusy(true)
    setError("")
    try {
      await change(input)
      if (editing?.id === input.id) setEditing(undefined)
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally { setBusy(false) }
  }

  if (!items.length && !editing && !error) return null
  const canSave = Boolean(editing?.prompt.trim() && items.some(item => item.id === editing.id))
  return <section className="mb-1 rounded-lg border border-border/30 bg-sidebar" aria-label="Queued follow-ups">
    <ul className="max-h-28 overflow-auto overscroll-contain">
      {items.map(item => <li key={item.id} className="flex min-w-0 items-center gap-2 px-2 py-0.5">
        <div className="min-w-0 flex-1">
          <p className="truncate" title={item.prompt}><span className="sr-only">Queued: </span>{item.prompt}</p>
          {item.state === "held" && <p className="truncate text-xs text-muted-foreground" title={item.reason}>Held{item.reason ? ` · ${item.reason}` : ""}</p>}
        </div>
        {item.state === "held" && <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => void update({ id: item.id, action: "resume" })}>{resumeLabel}</Button>}
        <IconButton label="Edit queued message" title="Edit queued message" size="icon-xs" className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring" disabled={busy || Boolean(editing)} onClick={() => { setError(""); setEditing({ id: item.id, prompt: item.prompt }) }}>
          <Icon icon={Edit03Icon} />
        </IconButton>
        <IconButton label="Delete queued message" title="Delete queued message" size="icon-xs" className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring" disabled={busy} onClick={() => void update({ id: item.id, action: "discard" })}>
          <Icon icon={Delete02Icon} />
        </IconButton>
      </li>)}
    </ul>
    {error && !editing && <p role="alert" className="px-2 py-1 text-xs text-destructive">{error}</p>}
    {editing && <form className="grid gap-2 border-t p-2" onSubmit={event => {
      event.preventDefault()
      if (canSave && !busy) void update({ id: editing.id, action: "edit", prompt: editing.prompt })
    }}>
      <Textarea autoFocus aria-label="Edit queued message" rows={3} value={editing.prompt} disabled={busy} maxLength={100_000}
        onChange={event => setEditing({ id: editing.id, prompt: event.target.value })} />
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {!items.some(item => item.id === editing.id) && !busy && !error && <p role="status" className="text-xs text-muted-foreground">This message is no longer queued.</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => { setEditing(undefined); setError("") }}>Cancel</Button>
        <Button type="submit" size="xs" disabled={busy || !canSave}>Save</Button>
      </div>
    </form>}
  </section>
}
