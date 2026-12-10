import { useEffect, useEffectEvent, useLayoutEffect, useState, type ReactNode } from "react"
import { Add01Icon, Delete02Icon, Edit03Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import { ScrollEdges } from "@/components/ScrollEdges"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { projectKey, projectName, SessionTime, type Project } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"
import type { Scratchpad } from "@/shared/scratchpads"
import { readSnapshotTheme, type SnapshotTheme } from "./boardSnapshot"
import { ScratchpadPane } from "./ScratchpadPane"
import { ScratchpadThumbnail } from "./ScratchpadThumbnail"
import type { ProjectScratchpadsStore, ScratchpadDraft } from "./useProjectScratchpads"

export type OpenScratchpadTarget =
  | { kind: "pad"; id: string }
  | { kind: "draft"; draftId: string }

function useSnapshotTheme(): SnapshotTheme {
  const [theme, setTheme] = useState(readSnapshotTheme)
  useLayoutEffect(() => {
    const refresh = () => setTheme(readSnapshotTheme())
    // Observe the applied palette, including previews and the provider's initial layout update.
    const observer = new MutationObserver(refresh)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-color-theme"] })
    refresh()
    return () => observer.disconnect()
  }, [])
  return theme
}

export function ScratchpadsPage({
  projects,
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
  projects: readonly Project[]
  projectId?: string
  scratchpads: ProjectScratchpadsStore
  runner?: WorkspaceRunner
  nativeOverlay: boolean
  openTarget?: OpenScratchpadTarget
  galleryHeader: ReactNode
  openProjectPicker: ReactNode
  onOpenPad: (projectId: string, id: string) => void
  onOpenDraft: (projectId: string, draftId: string) => void
  onCloseOpen: () => void
  onSavedDraft: (padId: string) => void
  onDeletePad: (projectId: string, padId: string) => Promise<void>
  onDiscardDraft: (projectId: string, draftId: string) => void
  onAddToChat: (projectId: string, padId: string) => void
  onOpenProject: () => void
}) {
  const theme = useSnapshotTheme()
  const [renaming, setRenaming] = useState<{ id: string; projectId: string; title: string }>()
  const [deleting, setDeleting] = useState<Scratchpad>()
  const [discarding, setDiscarding] = useState<ScratchpadDraft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const projectIdsKey = JSON.stringify(projects.map(projectKey))
  const refreshGallery = useEffectEvent(() => {
    for (const project of projects) void scratchpads.refresh(projectKey(project))
  })
  useEffect(() => { refreshGallery() }, [projectIdsKey, runner?.scratchpads])

  const pads = scratchpads.padsFor(projectId)
  const drafts = scratchpads.draftsFor(projectId)

  function createNew(projectId: string) {
    const created = scratchpads.createDraft(projectId)
    if (created) onOpenDraft(projectId, created.draftId)
  }

  async function confirmDelete() {
    if (!deleting || busy) return
    setBusy(true)
    setError("")
    try {
      await onDeletePad(deleting.projectId, deleting.id)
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

  return <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
    {galleryHeader}
    <ScrollEdges label="Scratchpads" viewportClassName="px-6 pb-12 sm:px-10" bottom={false}>
      <div className="mx-auto max-w-6xl">
        <h1 className="pt-6 pb-6 text-2xl font-semibold tracking-tight">Scratchpads</h1>

        {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}

        {!projects.length ? <div className="py-16">
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No projects yet</EmptyTitle>
              <EmptyDescription>Open a project to create boards and Markdown notes.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={onOpenProject}>Open project</Button>
            </EmptyContent>
          </Empty>
        </div> : <div className="flex flex-col gap-8">
          {projects.map(project => {
            const projectId = projectKey(project)
            const name = projectName(project)
            const pads = scratchpads.padsFor(projectId)
            const drafts = scratchpads.draftsFor(projectId)
            const load = scratchpads.loads[projectId]
            const loading = load?.loading || (Boolean(runner?.scratchpads) && !load)
            return <section key={projectId} aria-label={name} className="min-w-0">
              <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="min-w-0 text-base font-semibold wrap-anywhere">{name}</h2>
                <Button type="button" size="sm" variant="outline" className="rounded-full" aria-label={`New scratchpad in ${name}`} onClick={() => createNew(projectId)}>
                  <Icon icon={Add01Icon} />New scratchpad
                </Button>
              </header>
              {load?.error && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <p role="alert" className="text-destructive">{load.error}</p>
                <Button size="sm" variant="ghost" onClick={() => void scratchpads.refresh(projectId)}>Retry</Button>
              </div>}
              {pads.length || drafts.length ? <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                      onClick={() => onOpenDraft(projectId, draft.draftId)}
                      aria-label={`Open draft ${title}`}
                      className="text-start focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
                    >
                      <ScratchpadThumbnail
                        board={draft.board}
                        markdown={draft.markdown}
                        images={draft.images}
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
                            <DropdownMenu.Item onSelect={() => setRenaming({ id: pad.id, projectId, title: pad.title })}>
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
                      onClick={() => onOpenPad(projectId, pad.id)}
                      aria-label={`Open ${title}`}
                      className="text-start focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
                    >
                      <ScratchpadThumbnail
                        board={pad.board}
                        markdown={pad.markdown}
                        images={pad.images}
                        theme={theme}
                        readAttachment={runner?.readAttachment}
                      />
                    </button>
                  </li>
                })}
              </ul> : loading
                ? <p role="status" className="text-sm text-muted-foreground">Loading scratchpads…</p>
                : !load?.error && <p className="text-sm text-muted-foreground">No scratchpads yet.</p>}
            </section>
          })}
        </div>}
      </div>
    </ScrollEdges>

    <Dialog open={Boolean(renaming)} onOpenChange={open => { if (!open) setRenaming(undefined) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename scratchpad</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault()
          if (renaming && renaming.title.trim()) {
            scratchpads.updatePad(renaming.projectId, renaming.id, { title: renaming.title.trim() })
            setRenaming(undefined)
          }
        }}>
          <Input autoFocus aria-label="Scratchpad title" value={renaming?.title ?? ""}
            onChange={event => {
              const title = event.currentTarget.value
              setRenaming(current => current && { ...current, title })
            }} />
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
            if (discarding) onDiscardDraft(discarding.projectId, discarding.draftId)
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
