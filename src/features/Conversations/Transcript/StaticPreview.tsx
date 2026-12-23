import { useMemo, useState, type ReactNode } from "react"
import { ArrowExpand01Icon } from "@hugeicons/core-free-icons"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { sanitizeStaticHtml, StaticHtmlFrame } from "@/components/StaticHtmlFrame"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { CodeSource } from "./MessageCode"

export type StaticPreviewKind = "html" | "svg"
type PreviewView = { label: string; html: string }

const maxPreviewLength = 128 * 1024
const maxViews = 6
const viewMarker = /^[ \t]*<!--[ \t]*(?:view[ \t]*:[ \t]*([^\r\n]{1,80}?)|(before|after))[ \t]*-->[ \t]*$/gim
const styleBlocks = /<style\b[^>]*>[\s\S]*?<\/style>/gi
const segmentButton = "max-w-full truncate rounded-sm px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs text-muted-foreground hover:text-foreground"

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

function PreviewViewport({ views, activeView, kind, label, fillHeight }: {
  views: readonly PreviewView[]
  activeView: number | "split"
  kind: StaticPreviewKind
  label: string
  fillHeight?: boolean
}) {
  if (activeView === "split" && views.length === 2) {
    return <div className={`grid grid-cols-1 divide-y divide-border/30 bg-background @lg:grid-cols-2 @lg:divide-x @lg:divide-y-0 ${fillHeight ? "h-[72dvh]" : ""}`}>
      {views.map((view, index) => <div key={index} className="flex min-h-0 min-w-0 flex-col">
        <div className="border-b border-border/30 bg-muted/35 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">{view.label}</div>
        <StaticHtmlFrame html={view.html} kind={kind} sanitize={false} fillHeight={fillHeight}
          title={`${label} — ${view.label}`} className={fillHeight ? "block min-h-0 w-full flex-1 border-0 bg-background" : undefined} />
      </div>)}
    </div>
  }
  const current = views[activeView === "split" ? 0 : activeView]
  return <div className={fillHeight ? "h-[72dvh] bg-background" : "bg-background"}>
    <StaticHtmlFrame html={current.html} kind={kind} sanitize={false} fillHeight={fillHeight}
      title={views.length > 1 ? `${label} — ${current.label}` : label} />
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
  const [mode, setMode] = useState<"preview" | "source">("preview")
  const [activeView, setActiveView] = useState<number | "split">(() => views.length === 2 ? "split" : 0)
  const [expanded, setExpanded] = useState(false)
  const kindLabel = kind === "svg" ? "SVG" : "HTML"
  const heading = title?.trim() || `${kindLabel} mockup`
  const viewControls = mode === "preview" && views.length > 1 && <div role="group" aria-label="Mockup views" className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-md bg-muted p-0.5">
    {views.map((view, index) => <button key={index} type="button" className={segmentButton}
      aria-pressed={activeView === index} onClick={() => setActiveView(index)}>{view.label}</button>)}
    {views.length === 2 && <button type="button" className={segmentButton}
      aria-pressed={activeView === "split"} onClick={() => setActiveView("split")}>Split</button>}
  </div>

  const modeControls = <div role="group" aria-label="Preview mode" className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-md bg-muted p-0.5">
    <button type="button" className={segmentButton} aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>Preview</button>
    <button type="button" className={segmentButton} aria-pressed={mode === "source"} onClick={() => setMode("source")}>Source</button>
  </div>

  return <>
    <section data-message-code aria-label={`${heading} (static mockup)`} className="@container my-2 min-w-0 overflow-hidden rounded-md border border-border/30 bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/30 bg-muted/50 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <span className="shrink-0 rounded border border-border/40 bg-background/80 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
            title="Static mockup generated from source">Mockup</span>
          <span className="min-w-0 truncate text-muted-foreground">{title?.trim() ? `${kindLabel} · ${title.trim()}` : kindLabel}</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {viewControls}
          {modeControls}
          <CopyButton text={source} content="code" />
          <IconButton size="icon-xs" label="Expand preview" title="Expand preview" onClick={() => setExpanded(true)}>
            <Icon icon={ArrowExpand01Icon} />
          </IconButton>
        </div>
      </div>
      {mode === "source"
        ? <CodeSource text={source} language={kind === "svg" ? "xml" : "html"} />
        : <PreviewViewport views={views} activeView={activeView} kind={kind} label={heading} />}
    </section>
    {expanded && <Dialog open={expanded} onOpenChange={setExpanded}>
      <DialogContent aria-describedby={undefined} className="@container max-h-[92dvh] gap-2.5 overflow-auto bg-background sm:max-w-[min(92vw,72rem)]">
        <div className="flex flex-wrap items-center justify-between gap-2 pe-8">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 rounded border border-border/40 bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
              title="Static mockup generated from source">Mockup</span>
            <DialogTitle className="truncate text-sm">{heading}</DialogTitle>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {viewControls}
            {modeControls}
            <CopyButton text={source} content="code" />
          </div>
        </div>
        <div className="overflow-hidden rounded-md border border-border/30">
          {mode === "source"
            ? <CodeSource text={source} language={kind === "svg" ? "xml" : "html"} expanded />
            : <PreviewViewport views={views} activeView={activeView} kind={kind} label={heading} fillHeight />}
        </div>
      </DialogContent>
    </Dialog>}
  </>
}
