import { lazy, Suspense, useCallback, useRef, useState } from "react"
import type { ReactNode } from "react"
import {
  ArrowLeft01Icon, BubbleChatAddIcon, Cancel01Icon, DashboardSquare01Icon, Delete02Icon, Edit03Icon,
} from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import { MarkdownEditor } from "@/components/MarkdownEditor"
import { Spinner } from "@/components/ui/spinner"
import { ChatImage } from "@/features/Conversations"
import { rasterImageMimeType, rasterMimeType, sanitizeAttachmentName } from "@/shared/chatImages"
import type { WorkspaceRunner } from "@/shared/runner"
import {
  scratchpadBoardImageBytesLimit,
  scratchpadBoardImageLimit,
  type Scratchpad,
  type ScratchpadBoard,
  type ScratchpadImage,
} from "@/shared/scratchpads"
import type { BoardSnapshot } from "./ScratchpadBoardCanvas"
import type { ScratchpadDraft, ScratchpadSaveState } from "./useProjectScratchpads"

const ScratchpadBoardCanvas = lazy(() => import("./ScratchpadBoardCanvas"))

function imageMimeType(file: File): ScratchpadImage["mimeType"] {
  const mimeType = rasterImageMimeType(file.type, file.name)
  if (mimeType) return mimeType
  throw new Error(`${file.name} is unsupported. Choose a PNG, JPEG, GIF, or WebP image.`)
}

export function ScratchpadPane({
  pad,
  draft,
  saveState,
  runner,
  onChange,
  onSaveDraft,
  onDiscardDraft,
  onRetrySave,
  onDelete,
  onSnapshots,
  fullPage,
}: {
  pad?: Scratchpad
  draft?: ScratchpadDraft
  saveState?: ScratchpadSaveState
  runner?: WorkspaceRunner
  onChange: (patch: { title?: string; markdown?: string; board?: ScratchpadBoard; images?: ScratchpadImage[] }) => void
  onSaveDraft?: () => Promise<void>
  onDiscardDraft?: () => void
  onRetrySave?: () => Promise<void>
  onDelete?: () => Promise<void>
  onSnapshots?: (board: ScratchpadBoard, snapshots: BoardSnapshot[]) => void
  /** Full-height destination mode: renders floating breadcrumb and action controls over the canvas. */
  fullPage?: {
    nativeOverlay: boolean
    onBack: () => void
    projectPicker: ReactNode
    onAddToChat?: () => Promise<void> | void
  }
}) {
  const entry = pad ?? draft
  const isDraft = Boolean(!pad && draft)
  const [view, setView] = useState<"board" | "notes">("board")
  const [savingDraft, setSavingDraft] = useState(false)
  const [addingToChat, setAddingToChat] = useState(false)
  const [actionError, setActionError] = useState("")
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [imageError, setImageError] = useState("")
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  // The board canvas calls back after async uploads; read the newest pad and handler, not a render's copy.
  const latest = useRef({ entry, onChange })
  latest.current = { entry, onChange }
  // Every image this pane has seen, so undoing a board deletion can bring the image's record back.
  const catalog = useRef(new Map<string, ScratchpadImage>())
  for (const image of entry?.images ?? []) catalog.current.set(image.hash, image)

  const uploadImages = useCallback(async (incoming: File[], pasted = false): Promise<ScratchpadImage[]> => {
    const upload = runner?.uploadAttachment
    if (!upload) throw new Error("Connect to the hub to upload images.")
    const currentImages = latest.current.entry?.images ?? []
    if (currentImages.length + incoming.length > scratchpadBoardImageLimit) {
      throw new Error(`Scratchpads can have up to ${scratchpadBoardImageLimit} images.`)
    }
    const totalSize = [...currentImages, ...incoming].reduce((sum, file) => sum + file.size, 0)
    if (totalSize > scratchpadBoardImageBytesLimit) {
      throw new Error("Scratchpad images can total up to 32 MiB.")
    }
    setUploadingImage(true)
    try {
      const prepared = await Promise.all(incoming.map(async file => {
        const mimeType = imageMimeType(file)
        if (rasterMimeType(new Uint8Array(await file.slice(0, 12).arrayBuffer())) !== mimeType) {
          throw new Error(`${file.name} does not match its image format.`)
        }
        return { file, name: sanitizeAttachmentName(file.name, mimeType, pasted), mimeType }
      }))
      return await Promise.all(prepared.map(async ({ file, name, mimeType }) => await upload(file, name, mimeType) as ScratchpadImage))
    } finally {
      setUploadingImage(false)
    }
  }, [runner?.uploadAttachment])

  const uploadSnapshot = useCallback(async (png: Blob, name: string) => {
    const upload = runner?.uploadAttachment
    if (!upload) throw new Error("Connect to the hub to save board snapshots.")
    const result = await upload(png, name, "image/png")
    return { hash: result.hash, size: result.size }
  }, [runner?.uploadAttachment])

  const changeBoard = useCallback((board: ScratchpadBoard, addedImages?: ScratchpadImage[]) => {
    const { entry: current, onChange: change } = latest.current
    if (!current) return
    const placed = (value: ScratchpadBoard) => new Set(value.nodes.flatMap(node => node.kind === "image" ? [node.hash] : []))
    const before = placed(current.board)
    const after = placed(board)
    // An image deleted from the board leaves the pad; Notes attachments were never placed and stay.
    for (const image of addedImages ?? []) catalog.current.set(image.hash, image)
    const kept = current.images.filter(image => !before.has(image.hash) || after.has(image.hash))
    const known = new Set(kept.map(image => image.hash))
    const restored = [...after].flatMap(hash => {
      const image = known.has(hash) ? undefined : catalog.current.get(hash)
      if (image) known.add(hash)
      return image ? [image] : []
    })
    const images = [...kept, ...restored]
    const same = images.length === current.images.length && images.every((image, index) => image.hash === current.images[index].hash)
    change(same ? { board } : { board, images })
  }, [])

  if (!entry) {
    return <p className="p-4 text-sm text-muted-foreground">This scratchpad is no longer available.</p>
  }

  const placedImages = new Set(entry.board.nodes.flatMap(node => node.kind === "image" ? [node.hash] : []))
  const notesImages = entry.images.filter(image => !placedImages.has(image.hash))
  const nonEmpty = Boolean(entry.title.trim() || entry.markdown.trim() || entry.board.nodes.length || entry.images.length)

  /** Notes images are attachments listed under the notes; board images become board elements. */
  async function addNotesImages(incoming: File[], pasted = false) {
    if (!incoming.length) return
    setImageError("")
    try {
      const uploaded = await uploadImages(incoming, pasted)
      const current = latest.current.entry?.images ?? []
      const known = new Set(current.map(image => image.hash))
      latest.current.onChange({ images: [...current, ...uploaded.filter(image => !known.has(image.hash))] })
    } catch (error) {
      setImageError(error instanceof Error ? error.message : String(error))
    }
  }

  async function handleSaveDraft() {
    if (!onSaveDraft || savingDraft) return
    setSavingDraft(true)
    setActionError("")
    try {
      await onSaveDraft()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error))
    } finally {
      setSavingDraft(false)
    }
  }

  async function handleDelete() {
    if (!onDelete || deleting) return
    setDeleting(true)
    setActionError("")
    try {
      await onDelete()
      setConfirmDelete(false)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error))
    } finally {
      setDeleting(false)
    }
  }

  async function handleAddToChat() {
    if (!fullPage?.onAddToChat || addingToChat) return
    setAddingToChat(true)
    setActionError("")
    try {
      await fullPage.onAddToChat()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error))
    } finally {
      setAddingToChat(false)
    }
  }

  const views = [
    { id: "board" as const, label: "Board", icon: DashboardSquare01Icon },
    { id: "notes" as const, label: "Notes", icon: Edit03Icon },
  ]

  return <div
    className={cn(
      "relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background",
      fullPage && "[--board-top-inset:3.25rem]",
    )}
    onDragEnter={event => {
      if (!event.dataTransfer.types.includes("Files")) return
      event.preventDefault()
      dragDepth.current++
      setDragging(true)
    }}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes("Files")) return
      event.preventDefault()
      event.dataTransfer.dropEffect = runner?.uploadAttachment && !uploadingImage ? "copy" : "none"
    }}
    onDragLeave={() => {
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (!dragDepth.current) setDragging(false)
    }}
    onDrop={event => {
      dragDepth.current = 0
      setDragging(false)
      // The board places dropped images where they land. In Notes, the editor prevents the
      // browser's own insertion, so defaultPrevented does not mean the files were handled.
      if (view === "board") return
      const files = Array.from(event.dataTransfer.files)
      if (!files.length) return
      event.preventDefault()
      void addNotesImages(files)
    }}
  >

    {dragging && <div className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-xl border border-dashed border-border bg-card/80 text-sm text-muted-foreground">
      {view === "board" ? "Drop images onto the board" : "Drop images to attach to notes"}
    </div>}

    {fullPage ? <header
      className={cn(
        "pointer-events-auto absolute inset-x-0 top-0 z-20 flex h-[44px] min-w-0 items-center gap-2 pe-3 select-none",
        fullPage.nativeOverlay ? "ps-[34px]" : "ps-3",
      )}
      data-tauri-drag-region={fullPage.nativeOverlay || undefined}
    >
      <div className="flex min-w-0 items-center gap-1.5" data-tauri-drag-region={fullPage.nativeOverlay || undefined}>
        <IconButton
          className="size-7 shrink-0 rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          label="Back to Scratchpads"
          title="Back to Scratchpads"
          onClick={fullPage.onBack}
        >
          <Icon icon={ArrowLeft01Icon} size={15} />
        </IconButton>
        <div className="inline-flex h-7 max-w-full min-w-0 items-center gap-1 rounded-full border border-border/30 bg-background/85 px-2.5 text-[length:13px] shadow-xs backdrop-blur-md">
          {fullPage.projectPicker}
          <span aria-hidden="true" className="shrink-0 text-muted-foreground/60">/</span>
          <Input
            aria-label="Scratchpad title"
            placeholder="Untitled scratchpad"
            value={entry.title}
            onChange={event => onChange({ title: event.currentTarget.value })}
            className="h-6 w-[min(24ch,32vw)] min-w-[84px] border-0 bg-transparent px-1 font-medium text-foreground shadow-none focus-visible:bg-muted/50 focus-visible:ring-0"
          />
        </div>
      </div>
      <div className="min-w-4 flex-1 self-stretch" data-tauri-drag-region={fullPage.nativeOverlay || undefined} />
      <div className="flex shrink-0 items-center gap-1.5">
        {isDraft ? <>
          <Button type="button" size="xs" variant="ghost" className="rounded-full bg-background/80 backdrop-blur-md" onClick={() => nonEmpty ? setConfirmDiscard(true) : onDiscardDraft?.()}>
            Discard
          </Button>
          <Button type="button" size="xs" className="rounded-full" disabled={savingDraft || !runner?.saveScratchpad} onClick={() => void handleSaveDraft()}>
            {savingDraft ? "Saving…" : "Save"}
          </Button>
        </> : <>
          {saveState?.status === "saving" && <span className="rounded-full bg-background/80 px-2 py-0.5 text-[length:11px] text-muted-foreground backdrop-blur-md" role="status">Saving…</span>}
          {saveState?.status === "saved" && <span className="rounded-full bg-background/80 px-2 py-0.5 text-[length:11px] text-muted-foreground backdrop-blur-md" role="status">Saved</span>}
          {saveState?.status === "error" && <Button type="button" size="xs" variant="ghost" className="rounded-full bg-background/85 text-destructive backdrop-blur-md"
            title={saveState.error} onClick={() => void onRetrySave?.()}>Retry save</Button>}
        </>}
        <Button
          type="button"
          size="xs"
          variant={view === "notes" ? "secondary" : "outline"}
          aria-pressed={view === "notes"}
          className="rounded-full border-border/30 bg-background/85 backdrop-blur-md aria-pressed:bg-accent"
          onClick={() => setView(current => current === "notes" ? "board" : "notes")}
        >
          <Icon icon={view === "notes" ? DashboardSquare01Icon : Edit03Icon} size={13} />
          {view === "notes" ? "Board" : "Notes"}
        </Button>
        {fullPage.onAddToChat && <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={addingToChat || (isDraft && !runner?.saveScratchpad)}
          className="rounded-full border-border/30 bg-background/85 backdrop-blur-md"
          onClick={() => void handleAddToChat()}
        >
          <Icon icon={BubbleChatAddIcon} size={13} />
          {addingToChat ? "Adding…" : "Add to chat"}
        </Button>}
        {!isDraft && onDelete && <IconButton
          size="icon-xs"
          variant="ghost"
          className="size-7 rounded-full text-muted-foreground hover:text-destructive"
          label="Delete scratchpad"
          title="Delete scratchpad"
          onClick={() => setConfirmDelete(true)}
        >
          <Icon icon={Delete02Icon} size={14} />
        </IconButton>}
      </div>
    </header> : <header className="flex flex-wrap items-center gap-2 border-b border-border/30 px-2.5 py-1.5">
      <div className="inline-flex shrink-0 rounded-full bg-muted p-0.5" role="tablist" aria-label="Scratchpad view">
        {views.map(item => <Button key={item.id} type="button" role="tab" aria-selected={view === item.id} size="xs"
          variant="ghost" className={`rounded-full ${view === item.id ? "bg-background text-foreground shadow-xs hover:bg-background" : "text-muted-foreground"}`}
          onClick={() => setView(item.id)}>
          <Icon icon={item.icon} />{item.label}
        </Button>)}
      </div>
      <Input
        aria-label="Scratchpad title"
        placeholder="Untitled scratchpad"
        value={entry.title}
        onChange={event => onChange({ title: event.currentTarget.value })}
        className="h-7 min-w-[100px] flex-1 border-0 bg-transparent px-1.5 font-medium shadow-none focus-visible:bg-muted/50 focus-visible:ring-0"
      />
      {isDraft ? <>
        <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={() => nonEmpty ? setConfirmDiscard(true) : onDiscardDraft?.()}>
          Discard
        </Button>
        <Button type="button" size="xs" className="rounded-full" disabled={savingDraft || !runner?.saveScratchpad} onClick={() => void handleSaveDraft()}>
          {savingDraft ? "Saving…" : "Save"}
        </Button>
      </> : <>
        {saveState?.status === "saving" && <span className="text-[length:11px] text-muted-foreground" role="status">Saving…</span>}
        {saveState?.status === "saved" && <span className="text-[length:11px] text-muted-foreground" role="status">Saved</span>}
        {saveState?.status === "error" && <Button type="button" size="xs" variant="ghost" className="rounded-full text-destructive"
          title={saveState.error} onClick={() => void onRetrySave?.()}>Retry save</Button>}
        <IconButton size="icon-xs" variant="ghost" className="rounded-full text-muted-foreground hover:text-destructive" label="Delete scratchpad" title="Delete scratchpad"
          onClick={() => setConfirmDelete(true)}><Icon icon={Delete02Icon} size={14} /></IconButton>
      </>}
    </header>}

    {actionError && <p role="alert" className={cn("border-b border-border/30 px-3 py-1.5 text-xs text-destructive", fullPage && "mt-[44px]")}>{actionError}</p>}

    {imageError && view !== "board" && <p role="alert" className={cn("border-b border-border/30 px-3 py-1.5 text-xs text-destructive", fullPage && !actionError && "mt-[44px]")}>{imageError}</p>}

    {view === "board" && <Suspense fallback={<div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground" role="status"><Spinner />Loading board…</div>}>
      <ScratchpadBoardCanvas
        key={pad?.id ?? draft?.draftId}
        board={entry.board}
        images={entry.images}
        notes={entry.markdown}
        viewportKey={pad?.id ?? draft?.draftId ?? "scratchpad"}
        readAttachment={runner?.readAttachment}
        uploadImages={runner?.uploadAttachment ? uploadImages : undefined}
        onChange={changeBoard}
        uploadSnapshot={pad && onSnapshots && runner?.uploadAttachment ? uploadSnapshot : undefined}
        onSnapshots={pad ? onSnapshots : undefined}
        snapshotsCurrent={pad ? pad.snapshots.some(snapshot => snapshot.revision === pad.revision) : true}
      />
    </Suspense>}

    {view === "notes" && <div className={cn("flex min-h-0 flex-1 flex-col overflow-auto", fullPage && !actionError && !imageError && "pt-[44px]")}>
      <MarkdownEditor
        aria-label="Scratchpad markdown"
        placeholder="Write notes in Markdown… Paste or drop images to attach them."
        value={entry.markdown}
        change={markdown => onChange({ markdown })}
        onPasteFiles={files => { void addNotesImages(files, true) }}
        className="block min-h-[220px] flex-1 overflow-y-auto px-4 py-3 text-[length:14px] leading-relaxed [&_[data-heading='1']]:text-[1.75em] [&_[data-heading='1']]:leading-[1.3] [&_[data-heading='2']]:text-[1.4em] [&_[data-heading='2']]:leading-[1.35] [&_[data-heading='3']]:text-[1.2em] [&_[data-heading]]:font-semibold whitespace-pre-wrap wrap-anywhere focus:outline-none data-empty:before:pointer-events-none data-empty:before:text-[color-mix(in_srgb,var(--muted-foreground)_82%,var(--card))] data-empty:before:content-[attr(data-placeholder)]"
      />
      {notesImages.length > 0 && <section aria-label="Attached images" className="space-y-2 border-t border-border/30 bg-(--settings-surface) p-3">
        <h3 className="text-xs font-medium text-muted-foreground">Attached images ({notesImages.length})</h3>
        <ul className="flex flex-wrap items-center gap-2">
          {notesImages.map(image => <li key={image.hash} className="relative flex items-center rounded-lg border border-border/30 bg-card">
            <div className="grid h-18 w-24 place-items-center">
              <ChatImage source={image.hash} alt={image.name} attachment={image.mimeType} readAttachment={runner?.readAttachment} thumbnail expandable />
            </div>
            <Button type="button" size="icon-xs" variant="outline" className="absolute right-1 top-1"
              aria-label={`Remove ${image.name}`}
              onClick={() => onChange({ images: entry.images.filter(item => item.hash !== image.hash) })}>
              <Icon icon={Cancel01Icon} />
            </Button>
          </li>)}
        </ul>
      </section>}
    </div>}


    <Dialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard unsaved scratchpad?</DialogTitle>
          <DialogDescription>This draft has unsaved notes, board elements, or images that will be permanently discarded.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setConfirmDiscard(false)}>Keep editing</Button>
          <Button type="button" variant="destructive" onClick={() => { setConfirmDiscard(false); onDiscardDraft?.() }}>Discard</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete scratchpad?</DialogTitle>
          <DialogDescription>Deleting {entry.title || "this scratchpad"} removes it from this project. Chats that @mention it will no longer be able to read it.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button type="button" variant="destructive" disabled={deleting} onClick={() => void handleDelete()}>
            {deleting ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
}
