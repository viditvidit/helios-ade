import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { ArrowExpand01Icon, Download04Icon, FitToScreenIcon, Image02Icon, ZoomInAreaIcon, ZoomOutAreaIcon } from "@hugeicons/core-free-icons"
import { ActionIconButton } from "@/components/ActionIconButton"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { PreviewDialogContent } from "@/components/PreviewDialog"
import { Dialog, DialogTrigger } from "@/components/ui/dialog"
import { usePreference } from "@/shared/PreferencesProvider"
import { saveToDownloads } from "@/shared/saveToDownloads"
import { mermaidPng, renderMermaid, svgBlob, svgSize } from "./mermaidRenderer"

type Rendered = { url: string; width?: number; height?: number; title?: string }

// Tabs unmount their content, so keep finished diagrams to show them again without the source flashing first.
const rendered = new Map<string, Rendered>()
const renderedLimit = 200

function remember(key: string, diagram: Rendered) {
  const existing = rendered.get(key)
  if (existing && existing.url !== diagram.url) URL.revokeObjectURL(existing.url)
  rendered.delete(key)
  rendered.set(key, diagram)
  for (const [oldest, old] of rendered) {
    if (rendered.size <= renderedLimit) break
    rendered.delete(oldest)
    URL.revokeObjectURL(old.url)
  }
}

type Header = (actions?: ReactNode) => ReactNode
const quiet = "text-muted-foreground hover:text-foreground"

/** `header` places the diagram's actions in the caller's own header row. Without it, they sit in a row above the diagram. */
export function MermaidDiagram({ source, fallback, header }: { source: string; fallback: ReactNode; header?: Header }) {
  const dark = usePreference(state => state.dark)
  const colorThemeId = usePreference(state => state.colorThemeId)
  const key = `${dark}:${colorThemeId}:${source}`
  return <Diagram key={key} cacheKey={key} source={source} dark={dark} fallback={fallback} header={header} />
}

function Diagram({ cacheKey, source, dark, fallback, header }: { cacheKey: string; source: string; dark: boolean; fallback: ReactNode; header?: Header }) {
  const [diagram, setDiagram] = useState<Rendered | undefined>(() => rendered.get(cacheKey))
  const [fit, setFit] = useState(false)
  // Each opening of the expanded view starts fitted.
  const [opened, setOpened] = useState(0)

  useEffect(() => {
    if (rendered.has(cacheKey)) return
    let active = true
    const debounce = window.setTimeout(() => {
      void renderMermaid(source, dark, { active: () => active && !rendered.has(cacheKey) }).then(svg => {
        if (!active) return
        if (svg && !rendered.has(cacheKey)) {
          remember(cacheKey, { url: URL.createObjectURL(svgBlob(svg)), ...svgSize(svg), title: svg.querySelector("title")?.textContent || undefined })
        }
        setDiagram(rendered.get(cacheKey))
      }).catch(() => {
        // Leave the source visible for incomplete or invalid diagrams.
      })
    }, 180)

    return () => {
      active = false
      window.clearTimeout(debounce)
    }
  }, [cacheKey, source, dark])

  if (!diagram) return <>{header?.()}{fallback}</>
  const alt = diagram.title ?? "Mermaid diagram"
  const imageActions = <>
    <ActionIconButton icon={Image02Icon} label="Copy as image" done="Image copied" failed="Couldn’t copy the image"
      // The clipboard needs the write to start inside the click, so it receives the pending image.
      action={() => navigator.clipboard.write([new ClipboardItem({ "image/png": mermaidPng(source, dark) })])} />
    <ActionIconButton icon={Download04Icon} label="Save image to Downloads" done="Image saved to Downloads" failed="Couldn’t save the image"
      action={async () => saveToDownloads(`${(diagram.title ?? "diagram").slice(0, 80)}.png`, await mermaidPng(source, dark))} />
  </>
  const actions = <>
    <IconButton size="icon-xs" className={quiet} label="Fit diagram to content"
      title={fit ? "Show actual size" : "Fit to content"} aria-pressed={fit} onClick={() => setFit(value => !value)}><Icon icon={FitToScreenIcon} /></IconButton>
    {imageActions}
    <DialogTrigger asChild>
      <IconButton size="icon-xs" className={quiet} label="Expand diagram" title="Expand diagram"><Icon icon={ArrowExpand01Icon} /></IconButton>
    </DialogTrigger>
  </>
  return <Dialog onOpenChange={open => { if (open) setOpened(count => count + 1) }}>
    {header ? header(actions) : <div className="flex justify-end gap-1 rounded-t-sm bg-muted px-2 pt-1">{actions}</div>}
    <div className="min-w-0 overflow-x-auto rounded-sm bg-muted p-2" tabIndex={0} role="region" aria-label="Diagram preview">
      <img className={fit ? "mx-auto block h-auto max-w-full" : "mx-auto block h-auto max-w-none"} src={diagram.url} width={fit ? undefined : diagram.width} height={fit ? undefined : diagram.height} alt={alt} />
    </div>
    <ExpandedDiagram key={opened} diagram={diagram} alt={alt} actions={imageActions} />
  </Dialog>
}

const minZoom = 0.1
const maxZoom = 8

/** Opens fitted to the window. Zooming keeps the center in place, and dragging or scrolling pans. */
function ExpandedDiagram({ diagram, alt, actions }: { diagram: Rendered; alt: string; actions: ReactNode }) {
  // Undefined fits the whole diagram.
  const [zoom, setZoom] = useState<number>()
  const stage = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const center = useRef({ x: 0.5, y: 0.5 })
  const { width = 800, height = 600 } = diagram

  useLayoutEffect(() => {
    const node = stage.current
    if (!node || zoom === undefined) return
    node.scrollLeft = center.current.x * node.scrollWidth - node.clientWidth / 2
    node.scrollTop = center.current.y * node.scrollHeight - node.clientHeight / 2
  }, [zoom])

  function zoomBy(factor: number) {
    const node = stage.current
    const box = image.current
    if (!node || !box) return
    center.current = {
      x: (node.scrollLeft + node.clientWidth / 2) / node.scrollWidth,
      y: (node.scrollTop + node.clientHeight / 2) / node.scrollHeight,
    }
    const shown = zoom ?? Math.min(box.clientWidth / width, box.clientHeight / height)
    setZoom(Math.min(maxZoom, Math.max(minZoom, shown * factor)))
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    event.currentTarget.scrollLeft -= event.movementX
    event.currentTarget.scrollTop -= event.movementY
  }

  return <PreviewDialogContent title={diagram.title ?? "Diagram"} controls={<div className="flex items-center gap-1">
    <IconButton size="icon-xs" className={quiet} label="Zoom out" title="Zoom out" onClick={() => zoomBy(1 / 1.4)}><Icon icon={ZoomOutAreaIcon} /></IconButton>
    <IconButton size="icon-xs" className={quiet} label="Zoom in" title="Zoom in" onClick={() => zoomBy(1.4)}><Icon icon={ZoomInAreaIcon} /></IconButton>
    <IconButton size="icon-xs" className={quiet} label="Fit to window" title="Fit to window" aria-pressed={zoom === undefined} onClick={() => setZoom(undefined)}><Icon icon={FitToScreenIcon} /></IconButton>
    {actions}
  </div>}>
    <div ref={stage} tabIndex={0} role="region" aria-label="Expanded diagram"
      className="flex size-full overflow-auto overscroll-contain bg-muted p-4 select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground cursor-grab active:cursor-grabbing"
      onPointerDown={event => { if (event.button === 0 && event.pointerType === "mouse" && event.target === image.current) event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={pan}>
      <img ref={image} src={diagram.url} alt={alt} draggable={false}
        className={`m-auto block shrink-0 object-contain ${zoom === undefined ? "max-h-full max-w-full" : "max-w-none"}`}
        // Small diagrams grow up to twice their size when fitted.
        style={{ width: width * (zoom ?? 2), height: height * (zoom ?? 2) }} />
    </div>
  </PreviewDialogContent>
}
