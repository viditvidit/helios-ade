import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Add01Icon, Delete02Icon, Edit03Icon, MoreHorizontalIcon, Note01Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import { ScrollEdges } from "@/components/ScrollEdges"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { projectName, SessionTime, type Project } from "@/features/Sessions"
import { usePreferences } from "@/shared/PreferencesProvider"
import type { WorkspaceRunner } from "@/shared/runner"
import type { Scratchpad, ScratchpadBoard, ScratchpadSnapshot } from "@/shared/scratchpads"
import { boardSvg, readSnapshotTheme, type SnapshotTheme } from "./boardSnapshot"
import { ScratchpadPane } from "./ScratchpadPane"
import type { ProjectScratchpadsStore, ScratchpadDraft } from "./useProjectScratchpads"

export type OpenScratchpadTarget =
  | { kind: "pad"; id: string }
  | { kind: "draft"; draftId: string }

function useSnapshotTheme(): SnapshotTheme {
  const { dark, colorThemeId } = usePreferences()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const observer = new MutationObserver(() => setRevision(value => value + 1))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] })
    return () => observer.disconnect()
  }, [])
  return useMemo(() => readSnapshotTheme(), [dark, colorThemeId, revision])
}

function ScratchpadThumbnail({
  board,
  markdown,
  snapshots,
  padRevision,
  theme,
  readAttachment,
}: {
  board: ScratchpadBoard
  markdown: string
  snapshots?: ScratchpadSnapshot[]
  padRevision?: number
  theme: SnapshotTheme
  readAttachment?: WorkspaceRunner["readAttachment"]
}) {
  const snapshot = useMemo(() => {
    if (!snapshots?.length) return undefined
    const matching = padRevision !== undefined ? snapshots.filter(item => item.revision === padRevision) : snapshots
    return matching.find(item => item.frameId === null) ?? snapshots.find(item => item.frameId === null)
  }, [snapshots, padRevision])

  const [snapshotUrl, setSnapshotUrl] = useState<string>()
  useEffect(() => {
    if (!snapshot || !readAttachment) { setSnapshotUrl(undefined); return }
    let cancelled = false
    let objectUrl: string | undefined
    void readAttachment(snapshot.hash).then(blob => {
      if (cancelled) return
      objectUrl = URL.createObjectURL(blob)
      setSnapshotUrl(objectUrl)
    }).catch(() => {
      if (!cancelled) setSnapshotUrl(undefined)
    })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [snapshot?.hash, readAttachment])

  const svgUrl = useMemo(() => {
    if (snapshotUrl || !board.nodes.length) return undefined
    const drawn = boardSvg(board, null, theme, new Map())
    return drawn ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawn.svg)}` : undefined
  }, [snapshotUrl, board, theme])

  const previewImage = snapshotUrl ?? svgUrl
  if (previewImage) {
    return <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-border/30 bg-background">
      <img src={previewImage} alt="" draggable={false} className="h-full w-full object-contain p-2" />
    </div>
  }

  const notePreview = markdown.trim()
  if (notePreview) {
    return <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-border/30 bg-background p-3">
      <p className="line-clamp-5 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{notePreview}</p>
    </div>
  }

  return <div className="relative flex aspect-[16/10] w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border border-border/30 bg-background [background-image:radial-gradient(color-mix(in_srgb,var(--border)_75%,transparent)_1px,transparent_1px)] [background-size:14px_14px]">
    <Icon icon={Note01Icon} size={18} className="text-muted-foreground/50" />
    <span className="text-[length:11px] text-muted-foreground/70">Empty board</span>
  </div>
}

export function ScratchpadsPage({
  project,
  projectId,
  scratchpads,
  runner,
  nativeOverlay,
  openTarget,
  galleryHeader,
  openProjectPicker,
  onOpenPad,
  onOpenDraft,
  onCloseOpen,
  onSavedDraft,
  onDeletePad,
  onDiscardDraft,
  onAddToChat,
  onOpenProject,
}: {
  project?: Project
  projectId?: string
  scratchpads: ProjectScratchpadsStore
  runner?: WorkspaceRunner
  nativeOverlay: boolean
  openTarget?: OpenScratchpadTarget
  galleryHeader: ReactNode
  openProjectPicker: ReactNode
  onOpenPad: (id: string) => void
  onOpenDraft: (draftId: string) => void
  onCloseOpen: () => void
  onSavedDraft: (padId: string) => void
  onDeletePad: (projectId: string, padId: string) => Promise<void>
  onDiscardDraft: (projectId: string, draftId: string) => void
  onAddToChat: (projectId: string, padId: string) => void
  onOpenProject: () => void
}) {
  const theme = useSnapshotTheme()
  const [renaming, setRenaming] = useState<{ id: string; title: string }>()
  const [deleting, setDeleting] = useState<Scratchpad>()
  const [discarding, setDiscarding] = useState<ScratchpadDraft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (projectId) void scratchpads.refresh(projectId)
  }, [projectId, scratchpads.refresh])

  const pads = scratchpads.padsFor(projectId)
  const drafts = scratchpads.draftsFor(projectId)

  function createNew() {
    if (!projectId) return
    const created = scratchpads.createDraft(projectId)
    if (created) onOpenDraft(created.draftId)
  }

  async function confirmDelete() {
    if (!deleting || !projectId || busy) return
    setBusy(true)
    setError("")
    try {
      await onDeletePad(projectId, deleting.id)
      setDeleting(undefined)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  if (openTarget && projectId) {
    const pad = openTarget.kind === "pad" ? pads.find(entry => entry.id === openTarget.id) : undefined
    const draft = openTarget.kind === "draft" ? drafts.find(entry => entry.draftId === openTarget.draftId) : undefined
    return <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background">
      <ScratchpadPane
        key={pad?.id ?? draft?.draftId ?? "missing"}
        pad={pad}
        draft={draft}
        saveState={pad ? scratchpads.saveStates[pad.id] : undefined}
        runner={runner}
        onChange={patch => {
          if (pad) scratchpads.updatePad(projectId, pad.id, patch)
          else if (draft) scratchpads.updateDraft(projectId, draft.draftId, patch)
        }}
        onSnapshots={pad ? (board, snapshots) => scratchpads.setSnapshots(projectId, pad.id, board, snapshots) : undefined}
        onSaveDraft={draft ? async () => {
          const saved = await scratchpads.saveDraft(projectId, draft.draftId)
          onSavedDraft(saved.id)
        } : undefined}
        onDiscardDraft={draft ? () => {
          onDiscardDraft(projectId, draft.draftId)
          onCloseOpen()
        } : undefined}
        onRetrySave={pad ? () => scratchpads.retrySave(projectId, pad.id).then(() => {}) : undefined}
        onDelete={pad ? async () => {
          await onDeletePad(projectId, pad.id)
          onCloseOpen()
        } : undefined}
        fullPage={{
          nativeOverlay,
          onBack: onCloseOpen,
          projectPicker: openProjectPicker,
          onAddToChat: pad
            ? () => onAddToChat(projectId, pad.id)
            : draft && runner?.saveScratchpad
              ? async () => {
                const saved = await scratchpads.saveDraft(projectId, draft.draftId)
                onSavedDraft(saved.id)
                onAddToChat(projectId, saved.id)
              }
              : undefined,
        }}
      />
    </div>
  }

  const totalCount = pads.length + drafts.length
  const name = project ? projectName(project) : undefined
  const countLabel = !name
    ? "Open a project to create scratchpads"
    : totalCount === 0
      ? scratchpads.loading ? `Loading scratchpads in ${name}…` : `No scratchpads in ${name} yet`
      : `${totalCount} ${totalCount === 1 ? "scratchpad" : "scratchpads"} in ${name}`

  return <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
    {galleryHeader}
    <ScrollEdges label="Scratchpads" viewportClassName="px-6 pb-12 sm:px-10" bottom={false}>
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-end justify-between gap-4 pt-6 pb-6">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Scratchpads</h1>
            <p className="mt-1 text-sm text-muted-foreground">{countLabel}</p>
          </div>
          {projectId && <Button type="button" className="rounded-full" onClick={createNew}>
            <Icon icon={Add01Icon} />
            New scratchpad
          </Button>}
        </header>

        {(scratchpads.loadError || error) && <p role="alert" className="mb-4 text-sm text-destructive">{scratchpads.loadError || error}</p>}

        {!projectId ? <div className="py-16">
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No project selected</EmptyTitle>
              <EmptyDescription>Open a project to create boards and Markdown notes that stay scoped to it.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={onOpenProject}>Open project</Button>
            </EmptyContent>
          </Empty>
        </div> : totalCount === 0 && !scratchpads.loading ? <div className="py-16">
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No scratchpads yet</EmptyTitle>
              <EmptyDescription>Sketch architecture boards, stickies, and Markdown notes for {name} and mention them in chat.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={createNew}><Icon icon={Add01Icon} />New scratchpad</Button>
            </EmptyContent>
          </Empty>
        </div> : <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {drafts.map((draft: ScratchpadDraft) => {
            const title = draft.title.trim() || "Untitled scratchpad"
            return <li key={`draft:${draft.draftId}`} className="group relative flex flex-col rounded-xl border border-border/30 bg-card p-3 transition-colors hover:border-border/70 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring">
              <div className="mb-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">{title}</span>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">Draft</span>
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    <SessionTime timestamp={draft.updatedAt} trailing />
                  </div>
                </div>
                <IconButton
                  size="icon-xs"
                  variant="ghost"
                  className="relative z-10 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:text-destructive"
                  label={`Discard ${title}`}
                  title="Discard draft"
                  onClick={() => draft.title.trim() || draft.markdown.trim() || draft.board.nodes.length || draft.images.length
                    ? setDiscarding(draft)
                    : onDiscardDraft(projectId, draft.draftId)}
                >
                  <Icon icon={Delete02Icon} size={14} />
                </IconButton>
              </div>
              <button
                type="button"
                onClick={() => onOpenDraft(draft.draftId)}
                aria-label={`Open draft ${title}`}
                className="text-start focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
              >
                <ScratchpadThumbnail
                  board={draft.board}
                  markdown={draft.markdown}
                  theme={theme}
                  readAttachment={runner?.readAttachment}
                />
              </button>
            </li>
          })}

          {pads.map(pad => {
            const title = pad.title.trim() || "Untitled scratchpad"
            return <li key={pad.id} className="group relative flex flex-col rounded-xl border border-border/30 bg-card p-3 transition-colors hover:border-border/70 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring">
              <div className="mb-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-foreground" title={title}>{title}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    <SessionTime timestamp={pad.updatedAt} trailing />
                  </div>
                </div>
                <DropdownMenu.Root modal={false}>
                  <DropdownMenu.Trigger asChild>
                    <IconButton
                      size="icon-xs"
                      variant="ghost"
                      className="relative z-10 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                      label={`Actions for ${title}`}
                      title="More actions"
                    >
                      <Icon icon={MoreHorizontalIcon} size={14} />
                    </IconButton>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <WorkspaceMenu align="end" sideOffset={4}>
                      <DropdownMenu.Item onSelect={() => setRenaming({ id: pad.id, title: pad.title })}>
                        <Icon icon={Edit03Icon} />Rename
                      </DropdownMenu.Item>
                      <DropdownMenu.Item className="text-destructive" onSelect={() => setDeleting(pad)}>
                        <Icon icon={Delete02Icon} />Delete scratchpad…
                      </DropdownMenu.Item>
                    </WorkspaceMenu>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </div>
              <button
                type="button"
                onClick={() => onOpenPad(pad.id)}
                aria-label={`Open ${title}`}
                className="text-start focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
              >
                <ScratchpadThumbnail
                  board={pad.board}
                  markdown={pad.markdown}
                  snapshots={pad.snapshots}
                  padRevision={pad.revision}
                  theme={theme}
                  readAttachment={runner?.readAttachment}
                />
              </button>
            </li>
          })}
        </ul>}
      </div>
    </ScrollEdges>

    <Dialog open={Boolean(renaming)} onOpenChange={open => { if (!open) setRenaming(undefined) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename scratchpad</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault()
          if (projectId && renaming && renaming.title.trim()) {
            scratchpads.updatePad(projectId, renaming.id, { title: renaming.title.trim() })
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

    <Dialog open={Boolean(discarding)} onOpenChange={open => { if (!open) setDiscarding(undefined) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard unsaved scratchpad?</DialogTitle>
          <DialogDescription>This draft has unsaved notes, board elements, or images that will be permanently discarded.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setDiscarding(undefined)}>Keep draft</Button>
          <Button type="button" variant="destructive" onClick={() => {
            if (projectId && discarding) onDiscardDraft(projectId, discarding.draftId)
            setDiscarding(undefined)
          }}>Discard</Button>
        </DialogFooter>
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
  </div>
}
