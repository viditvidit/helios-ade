import syntax from "@/shared/highlightCode.module.css"
import { isValidElement, lazy, Suspense, useCallback, useMemo, useRef, useState } from "react"
import type { ComponentPropsWithoutRef, ReactNode } from "react"
import {
  AtIcon, Cancel01Icon, DashboardSquare01Icon, Delete02Icon, Edit03Icon, EyeIcon, Image01Icon,
} from "@hugeicons/core-free-icons"
import { Markdown } from "@tanstack/markdown/react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import { MarkdownEditor } from "@/components/MarkdownEditor"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { Spinner } from "@/components/ui/spinner"
import { ChatImage } from "@/features/Conversations"
import { highlightCode, type CodeNode } from "@/shared/highlightCode"
import { rasterMimeType } from "@/shared/chatImages"
import type { WorkspaceRunner } from "@/shared/runner"
import {
  compileBoardToMermaid,
  scratchpadBoardImageBytesLimit,
  scratchpadBoardImageLimit,
  scratchpadImageMimeTypes,
  type Scratchpad,
  type ScratchpadBoard,
  type ScratchpadImage,
} from "@/shared/scratchpads"
import type { BoardSnapshot } from "./ScratchpadBoardCanvas"
import type { ScratchpadDraft, ScratchpadSaveState } from "./useProjectScratchpads"

const ScratchpadBoardCanvas = lazy(() => import("./ScratchpadBoardCanvas"))

const imageExtensions: Record<ScratchpadImage["mimeType"], string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
}

function imageMimeType(file: File): ScratchpadImage["mimeType"] {
  const exact = scratchpadImageMimeTypes.find(type => type === file.type)
  if (exact) return exact
  if (!file.type || file.type === "application/octet-stream") {
    const suffix = /\.(png|jpe?g|gif|webp)$/i.exec(file.name)?.[1].toLowerCase()
    const normalized = suffix === "jpg" ? "jpeg" : suffix
    const byName = scratchpadImageMimeTypes.find(type => type === `image/${normalized}`)
    if (byName) return byName
  }
  throw new Error(`${file.name} is unsupported. Choose a PNG, JPEG, GIF, or WebP image.`)
}

function renderCodeToken(node: CodeNode, index: number): ReactNode {
  if (node.type === "text") return node.value
  if (node.type !== "element") return null
  const classes = node.properties.className
  return <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
    {node.children.map((child, childIndex) => renderCodeToken(child, childIndex))}
  </span>
}

function ScratchpadPreview({
  markdown,
  boardMermaid,
  images,
  readAttachment,
}: {
  markdown: string
  boardMermaid: string
  images: ScratchpadImage[]
  readAttachment?: WorkspaceRunner["readAttachment"]
}) {
  const imageMap = useMemo(() => new Map(images.map(image => [image.hash, image])), [images])
  const components = useMemo(() => ({
    pre({ children, ...props }: ComponentPropsWithoutRef<"pre"> & { "data-lang"?: string }) {
      const code = <pre {...props}>{children}</pre>
      if (props["data-lang"]?.toLowerCase() !== "mermaid" || !isValidElement<{ children?: ReactNode }>(children)) return code
      const text = children.props.children
      return typeof text === "string" ? <MermaidDiagram source={text} fallback={code} /> : code
    },
    code({ className, children, ...props }: ComponentPropsWithoutRef<"code">) {
      const grammar = className?.match(/\blanguage-(\S+)/)?.[1]
      const tokens = typeof children === "string" ? highlightCode(children, grammar) : undefined
      return <code className={className} {...props}>
        {tokens?.map((token, index) => renderCodeToken(token, index)) ?? children}
      </code>
    },
    img({ src, alt }: ComponentPropsWithoutRef<"img">) {
      const hash = src?.startsWith("helios-artifact:") ? src.slice("helios-artifact:".length) : undefined
      const match = hash ? imageMap.get(hash) : undefined
      if (hash && match) {
        return <ChatImage source={hash} alt={alt || match.name} attachment={match.mimeType} readAttachment={readAttachment} expandable />
      }
      return <span className="text-xs text-muted-foreground">{alt || "Image"}</span>
    },
  }), [imageMap, readAttachment])

  const showBoard = Boolean(boardMermaid && !markdown.includes(boardMermaid))

  return <MarkdownSurface as="article" className={`min-h-0 flex-1 overflow-auto overscroll-contain bg-background p-4 ${syntax.syntax}`} tabIndex={0} aria-label="Scratchpad preview">
    {markdown.trim()
      ? <Markdown components={components}>{markdown}</Markdown>
      : !showBoard && <p className="text-sm text-muted-foreground">Nothing written yet.</p>}
    {showBoard && <section className="mt-4">
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">Board</h3>
      <MermaidDiagram source={boardMermaid} fallback={<pre className="rounded-sm bg-muted p-2 text-xs">{boardMermaid}</pre>} />
    </section>}
  </MarkdownSurface>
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
  onMentionInChat,
  onSnapshots,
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
  onMentionInChat?: (id: string) => void
  onSnapshots?: (board: ScratchpadBoard, snapshots: BoardSnapshot[]) => void
}) {
  const entry = pad ?? draft
  const isDraft = Boolean(!pad && draft)
  const [view, setView] = useState<"board" | "notes" | "preview">("board")
  const [savingDraft, setSavingDraft] = useState(false)
  const [actionError, setActionError] = useState("")
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [imageError, setImageError] = useState("")
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const imagePicker = useRef<HTMLInputElement>(null)
  // The board canvas calls back after async uploads; read the newest pad and handler, not a render's copy.
  const latest = useRef({ entry, onChange })
  latest.current = { entry, onChange }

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
        const name = pasted && !/\.(?:png|jpe?g|gif|webp)$/i.test(file.name)
          ? `Pasted image${imageExtensions[mimeType]}`
          : file.name
        return { file, name: name.replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 255), mimeType }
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
    const kept = current.images.filter(image => !before.has(image.hash) || after.has(image.hash))
    const known = new Set(kept.map(image => image.hash))
    const fresh = (addedImages ?? []).filter(image => !known.has(image.hash))
    const images = [...kept, ...fresh]
    change(images.length !== current.images.length || fresh.length ? { board, images } : { board })
  }, [])

  if (!entry) {
    return <p className="p-4 text-sm text-muted-foreground">This scratchpad is no longer available.</p>
  }

  const boardMermaid = compileBoardToMermaid(entry.board, entry.images)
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

  const views = [
    { id: "board" as const, label: "Board", icon: DashboardSquare01Icon },
    { id: "notes" as const, label: "Notes", icon: Edit03Icon },
    { id: "preview" as const, label: "Preview", icon: EyeIcon },
  ]

  return <div
    className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background"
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
      // The board places dropped images where they land.
      if (event.defaultPrevented) return
      const files = Array.from(event.dataTransfer.files)
      if (!files.length) return
      event.preventDefault()
      void addNotesImages(files)
    }}
  >
    <input ref={imagePicker} type="file" hidden multiple accept=".png,.jpg,.jpeg,.gif,.webp" aria-label="Add scratchpad image"
      onChange={event => {
        void addNotesImages(Array.from(event.currentTarget.files ?? []))
        event.currentTarget.value = ""
      }} />

    {dragging && <div className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-xl border border-dashed border-border bg-card/80 text-sm text-muted-foreground">
      {view === "board" ? "Drop images onto the board" : "Drop images to attach to notes"}
    </div>}

    <header className="flex flex-wrap items-center gap-1.5 border-b border-border/30 px-3 py-2">
      <Input
        aria-label="Scratchpad title"
        placeholder="Untitled scratchpad"
        value={entry.title}
        onChange={event => onChange({ title: event.currentTarget.value })}
        className="h-7 min-w-[120px] flex-1 border-0 bg-transparent px-1 font-medium shadow-none focus-visible:bg-muted/50 focus-visible:ring-0"
      />
      {isDraft ? <>
        <Button type="button" size="xs" variant="ghost" onClick={() => nonEmpty ? setConfirmDiscard(true) : onDiscardDraft?.()}>
          Discard
        </Button>
        <Button type="button" size="xs" disabled={savingDraft || !runner?.saveScratchpad} onClick={() => void handleSaveDraft()}>
          {savingDraft ? "Saving…" : "Save"}
        </Button>
      </> : <>
        {saveState?.status === "saving" && <span className="text-[length:11px] text-muted-foreground" role="status">Saving…</span>}
        {saveState?.status === "saved" && <span className="text-[length:11px] text-muted-foreground" role="status">Saved</span>}
        {saveState?.status === "error" && <Button type="button" size="xs" variant="ghost" className="text-destructive"
          title={saveState.error} onClick={() => void onRetrySave?.()}>Retry save</Button>}
        {pad && onMentionInChat && <Button type="button" size="xs" variant="outline" title="Mention this scratchpad in the active chat"
          onClick={() => onMentionInChat(pad.id)}><Icon icon={AtIcon} />Mention</Button>}
        <IconButton size="icon-xs" variant="ghost" className="text-muted-foreground hover:text-destructive" label="Delete scratchpad" title="Delete scratchpad"
          onClick={() => setConfirmDelete(true)}><Icon icon={Delete02Icon} size={14} /></IconButton>
      </>}
    </header>

    {actionError && <p role="alert" className="border-b border-border/30 px-3 py-1.5 text-xs text-destructive">{actionError}</p>}

    <div className="flex flex-wrap items-center gap-1.5 border-b border-border/30 bg-(--settings-surface) px-2.5 py-1.5">
      <div className="inline-flex rounded-md bg-muted p-0.5" role="tablist" aria-label="Scratchpad view">
        {views.map(entry => <Button key={entry.id} type="button" role="tab" aria-selected={view === entry.id} size="xs"
          variant={view === entry.id ? "secondary" : "ghost"} className={view === entry.id ? "bg-background shadow-xs" : ""}
          onClick={() => setView(entry.id)}>
          <Icon icon={entry.icon} />{entry.label}
        </Button>)}
      </div>
      <span className="ms-auto" />
      {view === "notes" && <Button type="button" size="xs" variant="ghost" disabled={!runner?.uploadAttachment || uploadingImage} onClick={() => imagePicker.current?.click()}>
        <Icon icon={Image01Icon} />{uploadingImage ? "Adding…" : "Add image"}
      </Button>}
    </div>

    {imageError && view !== "board" && <p role="alert" className="border-b border-border/30 px-3 py-1.5 text-xs text-destructive">{imageError}</p>}

    {view === "board" && <Suspense fallback={<div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground" role="status"><Spinner />Loading board…</div>}>
      <ScratchpadBoardCanvas
        key={pad?.id ?? draft?.draftId}
        board={entry.board}
        images={entry.images}
        viewportKey={pad?.id ?? draft?.draftId ?? "scratchpad"}
        readAttachment={runner?.readAttachment}
        uploadImages={runner?.uploadAttachment ? uploadImages : undefined}
        onChange={changeBoard}
        uploadSnapshot={pad && onSnapshots && runner?.uploadAttachment ? uploadSnapshot : undefined}
        onSnapshots={pad ? onSnapshots : undefined}
        snapshotsCurrent={pad ? pad.snapshots.some(snapshot => snapshot.revision === pad.revision) : true}
      />
    </Suspense>}

    {view === "notes" && <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <MarkdownEditor
        aria-label="Scratchpad markdown"
        placeholder="Write real-time Markdown notes… Paste or drop images to attach them."
        value={entry.markdown}
        change={markdown => onChange({ markdown })}
        onPasteFiles={files => { void addNotesImages(files, true) }}
        className="block min-h-[220px] flex-1 overflow-y-auto px-4 py-3 text-[length:14px] leading-relaxed whitespace-pre-wrap wrap-anywhere focus:outline-none data-empty:before:pointer-events-none data-empty:before:text-[color-mix(in_srgb,var(--muted-foreground)_82%,var(--card))] data-empty:before:content-[attr(data-placeholder)]"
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

    {view === "preview" && <ScratchpadPreview markdown={entry.markdown} boardMermaid={boardMermaid} images={entry.images} readAttachment={runner?.readAttachment} />}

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
