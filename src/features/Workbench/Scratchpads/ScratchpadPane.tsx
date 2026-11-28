import syntax from "@/shared/highlightCode.module.css"
import { isValidElement, lazy, Suspense, useMemo, useRef, useState } from "react"
import type { ComponentPropsWithoutRef, ReactNode } from "react"
import {
  Add01Icon, AtIcon, Cancel01Icon, Delete02Icon, Edit03Icon, EyeIcon, GitForkIcon, Image01Icon,
} from "@hugeicons/core-free-icons"
import { Markdown } from "@tanstack/markdown/react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import { CopyButton } from "@/components/CopyButton"
import { MarkdownEditor } from "@/components/MarkdownEditor"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { Spinner } from "@/components/ui/spinner"
import { ChatImage } from "@/features/Conversations"
import { highlightCode, type CodeNode } from "@/shared/highlightCode"
import { rasterMimeType } from "@/shared/chatImages"
import type { WorkspaceRunner } from "@/shared/runner"
import {
  scratchpadImageBytesLimit,
  scratchpadImageLimit,
  scratchpadImageMimeTypes,
  type Scratchpad,
  type ScratchpadDiagram,
  type ScratchpadImage,
} from "@/shared/scratchpads"
import { starterScratchpadDiagram, type ScratchpadDraft, type ScratchpadSaveState } from "./useProjectScratchpads"

const ScratchpadFlowCanvas = lazy(() => import("./ScratchpadFlowCanvas"))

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
  diagrams,
  images,
  readAttachment,
}: {
  markdown: string
  diagrams: ScratchpadDiagram[]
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

  const extraDiagrams = diagrams.filter(diagram => diagram.mermaid.trim() && !markdown.includes(diagram.mermaid.trim()))

  return <MarkdownSurface as="article" className={`min-h-0 flex-1 overflow-auto overscroll-contain bg-background p-4 ${syntax.syntax}`} tabIndex={0} aria-label="Scratchpad preview">
    {markdown.trim()
      ? <Markdown components={components}>{markdown}</Markdown>
      : !extraDiagrams.length && <p className="text-sm text-muted-foreground">Nothing written yet.</p>}
    {extraDiagrams.map(diagram => <section key={diagram.id} className="mt-4">
      <h3 className="mb-1 text-xs font-medium text-muted-foreground">{diagram.title}</h3>
      <MermaidDiagram source={diagram.mermaid} fallback={<pre className="rounded-sm bg-muted p-2 text-xs">{diagram.mermaid}</pre>} />
    </section>)}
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
}: {
  pad?: Scratchpad
  draft?: ScratchpadDraft
  saveState?: ScratchpadSaveState
  runner?: WorkspaceRunner
  onChange: (patch: { title?: string; markdown?: string; diagrams?: ScratchpadDiagram[]; images?: ScratchpadImage[] }) => void
  onSaveDraft?: () => Promise<void>
  onDiscardDraft?: () => void
  onRetrySave?: () => Promise<void>
  onDelete?: () => Promise<void>
  onMentionInChat?: (id: string) => void
}) {
  const entry = pad ?? draft
  const isDraft = Boolean(!pad && draft)
  const [view, setView] = useState<"edit" | "preview">("edit")
  const [editingDiagramId, setEditingDiagramId] = useState<string>()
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

  if (!entry) {
    return <p className="p-4 text-sm text-muted-foreground">This scratchpad is no longer available.</p>
  }

  const activeDiagram = editingDiagramId ? entry.diagrams.find(item => item.id === editingDiagramId) : undefined
  const nonEmpty = Boolean(entry.title.trim() || entry.markdown.trim() || entry.diagrams.length || entry.images.length)

  async function addImages(incoming: File[], pasted = false) {
    if (!incoming.length) return
    const upload = runner?.uploadAttachment
    if (!upload) {
      setImageError("Connect to the hub to upload images.")
      return
    }
    setUploadingImage(true)
    setImageError("")
    try {
      const currentImages = entry!.images
      if (currentImages.length + incoming.length > scratchpadImageLimit) {
        throw new Error(`Scratchpads can have up to ${scratchpadImageLimit} images.`)
      }
      const totalSize = [...currentImages, ...incoming].reduce((sum, file) => sum + file.size, 0)
      if (totalSize > scratchpadImageBytesLimit) {
        throw new Error("Scratchpad images can total up to 8 MiB.")
      }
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
      const uploaded = await Promise.all(prepared.map(async ({ file, name, mimeType }) => {
        const result = await upload(file, name, mimeType)
        return result as ScratchpadImage
      }))
      onChange({ images: [...currentImages, ...uploaded] })
    } catch (error) {
      setImageError(error instanceof Error ? error.message : String(error))
    } finally {
      setUploadingImage(false)
    }
  }

  function addDiagram() {
    const diagram = starterScratchpadDiagram()
    onChange({ diagrams: [...entry!.diagrams, diagram] })
    setEditingDiagramId(diagram.id)
  }

  function updateDiagram(next: ScratchpadDiagram) {
    onChange({ diagrams: entry!.diagrams.map(item => item.id === next.id ? next : item) })
  }

  function insertMermaidInNotes(mermaid: string) {
    const fence = `\`\`\`mermaid\n${mermaid}\n\`\`\``
    const current = entry!.markdown.trimEnd()
    if (current.includes(mermaid.trim())) {
      setEditingDiagramId(undefined)
      setView("edit")
      return
    }
    onChange({ markdown: current ? `${current}\n\n${fence}` : fence })
    setEditingDiagramId(undefined)
    setView("edit")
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
      const files = Array.from(event.dataTransfer.files)
      if (!files.length) return
      event.preventDefault()
      void addImages(files)
    }}
  >
    <input ref={imagePicker} type="file" hidden multiple accept=".png,.jpg,.jpeg,.gif,.webp" aria-label="Add scratchpad image"
      onChange={event => {
        void addImages(Array.from(event.currentTarget.files ?? []))
        event.currentTarget.value = ""
      }} />

    {dragging && <div className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-xl border border-dashed border-border bg-card/95 text-sm text-muted-foreground">
      Drop images to add to scratchpad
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

    {activeDiagram ? <Suspense fallback={<div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground" role="status"><Spinner />Loading diagram editor…</div>}>
      <ScratchpadFlowCanvas
        key={activeDiagram.id}
        diagram={activeDiagram}
        onChange={updateDiagram}
        onBack={() => setEditingDiagramId(undefined)}
        onInsertIntoNotes={insertMermaidInNotes}
      />
    </Suspense> : <>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/30 bg-(--settings-surface) px-2.5 py-1.5">
        <div className="inline-flex rounded-md bg-muted p-0.5" role="tablist" aria-label="Scratchpad view">
          <Button type="button" role="tab" aria-selected={view === "edit"} size="xs" variant={view === "edit" ? "secondary" : "ghost"}
            className={view === "edit" ? "bg-background shadow-xs" : ""} onClick={() => setView("edit")}>
            <Icon icon={Edit03Icon} />Write
          </Button>
          <Button type="button" role="tab" aria-selected={view === "preview"} size="xs" variant={view === "preview" ? "secondary" : "ghost"}
            className={view === "preview" ? "bg-background shadow-xs" : ""} onClick={() => setView("preview")}>
            <Icon icon={EyeIcon} />Preview
          </Button>
        </div>
        <span className="ms-auto" />
        <Button type="button" size="xs" variant="ghost" onClick={addDiagram}>
          <Icon icon={GitForkIcon} />Add diagram
        </Button>
        <Button type="button" size="xs" variant="ghost" disabled={!runner?.uploadAttachment || uploadingImage} onClick={() => imagePicker.current?.click()}>
          <Icon icon={Image01Icon} />{uploadingImage ? "Adding…" : "Add image"}
        </Button>
      </div>

      {imageError && <p role="alert" className="border-b border-border/30 px-3 py-1.5 text-xs text-destructive">{imageError}</p>}

      {view === "edit" ? <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <MarkdownEditor
          aria-label="Scratchpad markdown"
          placeholder="Write real-time Markdown notes… Paste or drop images, or add a React Flow diagram."
          value={entry.markdown}
          change={markdown => onChange({ markdown })}
          onPasteFiles={files => { void addImages(files, true) }}
          className="block min-h-[220px] flex-1 overflow-y-auto px-4 py-3 text-[length:14px] leading-relaxed whitespace-pre-wrap wrap-anywhere focus:outline-none data-empty:before:pointer-events-none data-empty:before:text-[color-mix(in_srgb,var(--muted-foreground)_82%,var(--card))] data-empty:before:content-[attr(data-placeholder)]"
        />
      </div> : <ScratchpadPreview markdown={entry.markdown} diagrams={entry.diagrams} images={entry.images} readAttachment={runner?.readAttachment} />}

      {(entry.diagrams.length > 0 || entry.images.length > 0) && <div className="max-h-[42%] space-y-3 overflow-auto border-t border-border/30 bg-(--settings-surface) p-3">
        {entry.diagrams.length > 0 && <section aria-label="Scratchpad diagrams" className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-muted-foreground">Diagrams ({entry.diagrams.length})</h3>
            <Button type="button" size="xs" variant="ghost" onClick={addDiagram}><Icon icon={Add01Icon} />New</Button>
          </div>
          <div className="space-y-2">
            {entry.diagrams.map(diagram => <div key={diagram.id} className="rounded-xl border border-border/30 bg-card p-2.5">
              <div className="mb-2 flex items-center gap-1.5">
                <Icon icon={GitForkIcon} size={14} className="shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-xs font-medium">{diagram.title}</span>
                <span className="text-[11px] text-muted-foreground">{diagram.nodes.length} nodes</span>
                <Button type="button" size="xs" variant="outline" onClick={() => setEditingDiagramId(diagram.id)}>Edit flow</Button>
                <CopyButton text={diagram.mermaid} content="code" />
                <IconButton size="icon-xs" variant="ghost" className="text-muted-foreground hover:text-destructive" label={`Delete ${diagram.title}`}
                  onClick={() => onChange({ diagrams: entry.diagrams.filter(item => item.id !== diagram.id) })}>
                  <Icon icon={Delete02Icon} size={13} />
                </IconButton>
              </div>
              <MermaidDiagram source={diagram.mermaid} fallback={<pre className="overflow-auto rounded-sm bg-muted p-2 text-[11px]">{diagram.mermaid}</pre>} />
            </div>)}
          </div>
        </section>}

        {entry.images.length > 0 && <section aria-label="Scratchpad images" className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">Images ({entry.images.length})</h3>
          <ul className="flex flex-wrap items-center gap-2">
            {entry.images.map((image, index) => <li key={`${image.hash}:${index}`} className="relative flex items-center rounded-lg border border-border/30 bg-card">
              <div className="grid h-18 w-24 place-items-center">
                <ChatImage source={image.hash} alt={image.name} attachment={image.mimeType} readAttachment={runner?.readAttachment} thumbnail expandable />
              </div>
              <Button type="button" size="icon-xs" variant="outline" className="absolute right-1 top-1"
                aria-label={`Remove ${image.name}`}
                onClick={() => onChange({ images: entry.images.filter((_, itemIndex) => itemIndex !== index) })}>
                <Icon icon={Cancel01Icon} />
              </Button>
            </li>)}
          </ul>
        </section>}
      </div>}
    </>}

    <Dialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard unsaved scratchpad?</DialogTitle>
          <DialogDescription>This draft has unsaved notes, diagrams, or images that will be permanently discarded.</DialogDescription>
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
