import { useState } from "react"
import { Add01Icon, Delete02Icon, Edit03Icon, Note01Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { SessionTime } from "@/features/Sessions"
import type { Scratchpad } from "@/shared/scratchpads"
import type { ScratchpadDraft } from "./useProjectScratchpads"

function ScratchpadRowMenu({
  onRename,
  onDelete,
  children,
}: {
  onRename: () => void
  onDelete: () => void
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
    <div className="relative flex min-w-0 flex-1" data-thread-menu-open={open || undefined}
      onContextMenu={event => { event.preventDefault(); setOpen(true) }}
      onKeyDown={event => {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return
        event.preventDefault()
        setOpen(true)
      }}>
      {children}
      <DropdownMenu.Trigger aria-hidden tabIndex={-1} className="pointer-events-none absolute inset-0" />
    </div>
    <DropdownMenu.Portal>
      <WorkspaceMenu variant="thread" side="right" align="start" sideOffset={5}>
        <DropdownMenu.Item onSelect={onRename}><Icon icon={Edit03Icon} />Rename</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={onDelete} className="text-destructive"><Icon icon={Delete02Icon} />Delete scratchpad…</DropdownMenu.Item>
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

export function ScratchpadsSection({
  pads,
  drafts,
  loading,
  loadError,
  onCreate,
  onOpenPad,
  onOpenDraft,
  onRenamePad,
  onDeletePad,
  onDiscardDraft,
}: {
  pads: Scratchpad[]
  drafts: ScratchpadDraft[]
  loading?: boolean
  loadError?: string
  onCreate: () => void
  onOpenPad: (id: string) => void
  onOpenDraft: (draftId: string) => void
  onRenamePad: (id: string, title: string) => void
  onDeletePad: (id: string) => Promise<void>
  onDiscardDraft: (draftId: string) => void
}) {
  const [renaming, setRenaming] = useState<{ id: string; title: string }>()
  const [deleting, setDeleting] = useState<Scratchpad>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function confirmDelete() {
    if (!deleting || busy) return
    setBusy(true)
    setError("")
    try {
      await onDeletePad(deleting.id)
      setDeleting(undefined)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return <section aria-label="Scratchpads">
    <div className="mb-1 flex items-center justify-between px-2">
      <h2 className="text-[length:12px] text-muted-foreground">Scratchpads</h2>
      <IconButton size="icon-xs" variant="ghost" className="text-muted-foreground" label="New scratchpad" title="New scratchpad" onClick={onCreate}>
        <Icon icon={Add01Icon} size={13} />
      </IconButton>
    </div>

    {(loadError || error) && <p role="alert" className="px-2 py-1 text-xs text-destructive">{loadError || error}</p>}

    {!drafts.length && !pads.length && <p className="px-2 py-1 text-[length:12px] text-muted-foreground">
      {loading ? "Loading scratchpads…" : "No saved scratchpads in this project yet."}
    </p>}

    <ul>
      {drafts.map(draft => <li key={draft.draftId} className="group/scratchpad flex min-w-0 items-center rounded-lg hover:bg-muted">
        <Button className="w-full min-w-0 flex-1 justify-start gap-2.5 px-[9px] font-normal hover:bg-transparent" variant="ghost" size="sm"
          onClick={() => onOpenDraft(draft.draftId)}>
          <Icon icon={Note01Icon} size={14} className="shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-left">{draft.title.trim() || "Untitled scratchpad"}</span>
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">Draft</span>
        </Button>
        <IconButton size="icon-xs" variant="ghost" className="me-1 shrink-0 text-muted-foreground opacity-0 group-hover/scratchpad:opacity-100 focus-visible:opacity-100"
          label="Discard draft" title="Discard draft" onClick={() => onDiscardDraft(draft.draftId)}>
          <Icon icon={Delete02Icon} size={13} />
        </IconButton>
      </li>)}

      {pads.map(pad => <li key={pad.id} className="group/scratchpad flex min-w-0 items-center rounded-lg hover:bg-muted has-[[data-thread-menu-open]]:bg-muted">
        <ScratchpadRowMenu onRename={() => setRenaming({ id: pad.id, title: pad.title })} onDelete={() => setDeleting(pad)}>
          <Button className="w-full min-w-0 flex-1 justify-start gap-2.5 px-[9px] font-normal hover:bg-transparent" variant="ghost" size="sm"
            title={pad.title} onClick={() => onOpenPad(pad.id)}>
            <Icon icon={Note01Icon} size={14} className="shrink-0 text-(--scratchpad-mention)" />
            <span className="min-w-0 flex-1 truncate text-left">{pad.title}</span>
            <SessionTime timestamp={pad.updatedAt} />
          </Button>
        </ScratchpadRowMenu>
      </li>)}
    </ul>

    <Dialog open={Boolean(renaming)} onOpenChange={open => { if (!open) setRenaming(undefined) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename scratchpad</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault()
          if (renaming && renaming.title.trim()) {
            onRenamePad(renaming.id, renaming.title.trim())
            setRenaming(undefined)
          }
        }}>
          <Input autoFocus aria-label="Scratchpad title" value={renaming?.title ?? ""}
            onChange={event => setRenaming(current => current ? { ...current, title: event.currentTarget.value } : undefined)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRenaming(undefined)}>Cancel</Button>
            <Button type="submit" disabled={!renaming?.title.trim()}>Rename</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(deleting)} onOpenChange={open => { if (!open) setDeleting(undefined) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete scratchpad?</DialogTitle>
          <DialogDescription>Deleting {deleting?.title} removes it from this project. Chats that @mention it will no longer be able to read it.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setDeleting(undefined)}>Cancel</Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => void confirmDelete()}>
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>
}
