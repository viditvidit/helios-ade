import { useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowExpand01Icon } from "@hugeicons/core-free-icons"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { sanitizeStaticHtml, StaticHtmlFrame } from "@/components/StaticHtmlFrame"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { QuoteButton } from "../Selection/SelectionToChat"
import { CodeSource } from "./MessageCode"

export type StaticPreviewKind = "html" | "svg"
type PreviewView = { label: string; html: string }

const maxPreviewLength = 128 * 1024
const maxViews = 6
const viewMarker = /^[ \t]*<!--[ \t]*(?:view[ \t]*:[ \t]*([^\r\n]{1,80}?)|(before|after))[ \t]*-->[ \t]*$/gim
const styleBlocks = /<style\b[^>]*>[\s\S]*?<\/style>/gi
const toolbar = "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"
const tabGroup = "inline-flex min-w-0 max-w-full flex-wrap items-center gap-1"
const tabButton = "min-h-7 max-w-full rounded-xl px-2.5 py-1 text-xs font-normal wrap-anywhere text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground forced-colors:aria-pressed:underline [-webkit-tap-highlight-color:transparent]"
const focus = "[&_button:focus-visible]:outline-2 [&_button:focus-visible]:-outline-offset-2 [&_button:focus-visible]:outline-foreground"

function parseViews(source: string, kind: StaticPreviewKind): PreviewView[] | undefined {
  if (!source.trim() || source.length > maxPreviewLength) return undefined
  const markers = [...source.matchAll(viewMarker)]
  if (markers.length > maxViews) return undefined
  if (markers.length >= 2) {
    const preamble = source.slice(0, markers[0].index)
    const sharedStyles = preamble.match(styleBlocks)?.join("\n") ?? ""
    const views: PreviewView[] = []
    for (let i = 0; i < markers.length; i++) {
      const current = markers[i]
      const label = (current[1] ?? (current[2]![0].toUpperCase() + current[2]!.slice(1).toLowerCase())).trim()
      const start = current.index + current[0].length
      const end = i + 1 < markers.length ? markers[i + 1].index : source.length
      const body = source.slice(start, end)
      const html = sanitizeStaticHtml(sharedStyles ? `${sharedStyles}\n${body}` : body, kind)
      if (!html) return undefined
      views.push({ label: label || `View ${i + 1}`, html })
    }
    return views
  }
  const html = sanitizeStaticHtml(source, kind)
  if (!html) return undefined
  const singleLabel = markers[0] ? (markers[0][1] ?? markers[0][2] ?? "").trim() : ""
  return [{ label: singleLabel || (kind === "svg" ? "SVG" : "HTML"), html }]
}

function PreviewViewport({ views, activeView, kind, label, code, showSource, fillHeight }: {
  views: readonly PreviewView[]
  activeView: number | "split"
  kind: StaticPreviewKind
  label: string
  code: ReactNode
  showSource: boolean
  fillHeight?: boolean
}) {
  const split = activeView === "split"
  return <div className={`relative isolate bg-background ${fillHeight ? "h-[72dvh]" : "h-full"}`}>
    {/* Keep the iframe painted under the opaque source panel so switching back needs no redraw. */}
    <div inert={showSource} aria-hidden={showSource} className={`grid h-full grid-cols-1 ${split ? "divide-y divide-border/30 @lg:grid-cols-2 @lg:divide-x @lg:divide-y-0" : ""}`}>
      {views.map((view, index) => {
        const visible = split || activeView === index
        // Keep both halves of a comparison loaded when switching out of Split.
        if (!visible && views.length > 2) return null
        return <div key={index} className={`flex min-h-0 min-w-0 flex-col ${visible ? "" : "invisible absolute inset-0"}`}>
          {split && <div className="border-b border-border/30 bg-card px-2.5 py-1 text-xs wrap-anywhere text-muted-foreground">{view.label}</div>}
          <StaticHtmlFrame html={view.html} kind={kind} sanitize={false} fillHeight={fillHeight}
            title={views.length > 1 ? `${label} — ${view.label}` : label} className="block min-h-0 w-full flex-auto border-0" />
        </div>
      })}
    </div>
    {code && <div inert={!showSource} aria-hidden={!showSource} className="absolute inset-0 z-1 aria-hidden:invisible">{code}</div>}
  </div>
}

/**
 * Renders a completed `html-preview` or `svg-preview` fence as a static, sandboxed mockup
 * with Preview/Source toggle, copy, expand dialog, and Before/After (or multi-view) support.
 */
export default function StaticPreview({ source, kind, title, fallback }: {
  source: string; kind: StaticPreviewKind; title?: string; fallback: ReactNode
}) {
  const views = useMemo(() => parseViews(source, kind), [source, kind])
  if (!views) return fallback
  return <StaticPreviewCard key={source} source={source} kind={kind} title={title} views={views} />
}

function StaticPreviewCard({ source, kind, title, views }: {
  source: string; kind: StaticPreviewKind; title?: string; views: readonly PreviewView[]
}) {
  const [showSource, setShowSource] = useState(false)
  const [sourceVisited, setSourceVisited] = useState(false)
  const [activeView, setActiveView] = useState<number | "split">(() => views.length === 2 ? "split" : 0)
  const viewport = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number>()
  const heading = title?.trim() ? `${kind.toUpperCase()} · ${title.trim()}` : kind.toUpperCase()
  // Highlight on first use, then retain the scroller and its position across tab changes.
  const code = useMemo(() => sourceVisited && <CodeSource text={source} language={kind === "svg" ? "xml" : "html"} fillHeight />, [sourceVisited, source, kind])
  const preview = { views, activeView, kind, label: heading, code, showSource }
  function showView(view: number | "split") {
    // Fit the initial preview, then keep the transcript height stable as the frames reflow.
    if (height === undefined && view !== activeView) setHeight(viewport.current?.getBoundingClientRect().height)
    setActiveView(view)
    setShowSource(false)
  }
  const controls = (expand?: ReactNode) => <>
    {views.length > 1 && <div role="group" aria-label="Preview versions" className={tabGroup}>
      {views.map((view, index) => <button key={index} type="button" className={tabButton}
        aria-pressed={!showSource && activeView === index} onClick={() => showView(index)}>{view.label}</button>)}
      {views.length === 2 && <button type="button" className={tabButton}
        aria-pressed={!showSource && activeView === "split"} onClick={() => showView("split")}>Split</button>}
    </div>}
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <div role="group" aria-label="Preview mode" className={tabGroup}>
        <button type="button" className={tabButton} aria-pressed={!showSource} onClick={() => setShowSource(false)}>Preview</button>
        <button type="button" className={tabButton} aria-pressed={showSource} onClick={() => { setSourceVisited(true); setShowSource(true) }}>Source</button>
      </div>
      <div className="flex items-center gap-1">
        <CopyButton text={source} content="code" />
        {expand}
      </div>
    </div>
  </>

  return <Dialog>
    <section data-message-code aria-label={`${heading} (static preview)`} className="@container my-2 min-w-0 overflow-hidden rounded-xl border border-border/30 bg-card">
      <div className={`${toolbar} ${focus} border-b border-border/30 py-1 ps-3 pe-1.5`}>
        <span className="min-w-0 flex-1 basis-20 truncate text-xs text-muted-foreground" title={heading}>{heading}</span>
        {controls(<><QuoteButton text={source} content="preview" /><DialogTrigger asChild>
          <IconButton size="icon-xs" label="Expand preview" title="Expand preview" className="text-muted-foreground hover:text-foreground">
            <Icon icon={ArrowExpand01Icon} />
          </IconButton>
        </DialogTrigger></>)}
      </div>
      <div ref={viewport} style={{ height }}>
        <PreviewViewport {...preview} />
      </div>
    </section>
    <DialogContent aria-describedby={undefined} className={`@container max-h-[92dvh] auto-rows-max grid-cols-1 gap-2.5 overflow-auto overscroll-contain bg-background motion-reduce:animate-none sm:max-w-[min(92vw,72rem)] ${focus}`}>
      <div className={`${toolbar} pe-8`}>
        <DialogTitle className="min-w-0 flex-1 basis-32 text-sm wrap-anywhere">{heading}</DialogTitle>
        {controls()}
      </div>
      <div className="min-w-0 overflow-hidden rounded-xl border border-border/30">
        <PreviewViewport {...preview} fillHeight />
      </div>
    </DialogContent>
  </Dialog>
}
