import { Markdown } from "@tanstack/markdown/react"
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { ComponentPropsWithoutRef, RefObject } from "react"
import { ArrowDown01Icon, SourceCodeIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { CopyButton } from "@/components/CopyButton"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { usePreferences } from "@/shared/PreferencesProvider"
import syntax from "@/shared/highlightCode.module.css"
import { highlightCode } from "@/shared/highlightCode"
import { FileViewKey, useFileScroll, useWorkbenchViewState } from "../useWorkbenchViewState"
import { FileSource, linkedMarkdownComponents, renderToken } from "./FileSource"
import { parseNotebook, type NotebookCell, type NotebookOutput } from "./notebook"

const cellPage = 20
const outputTextClass = "max-h-90 overflow-auto px-1 py-0.5 font-mono text-[12px]/[1.65] whitespace-pre select-text"

function languageName(language: string) {
  return language.length <= 2 ? language.toUpperCase() : language[0].toUpperCase() + language.slice(1)
}

/** Saved notebook outputs and cells. Code is never run. Malformed notebooks fall back to their JSON source. */
export function FileNotebook({ text, path, viewKey, openFile }: {
  text: string; path: string; viewKey: string; openFile: (path: string, fragment?: string) => void
}) {
  const notebook = useMemo(() => parseNotebook(text), [text])
  const [visible, setVisible] = useWorkbenchViewState(`${viewKey}:notebook-cells`, cellPage)
  const [collapsed, setCollapsed] = useWorkbenchViewState<ReadonlySet<number>>(`${viewKey}:notebook-collapsed`, new Set())
  const scroller = useRef<HTMLElement>(null)
  useFileScroll(scroller, "notebook")
  const navigate = useRef(openFile)
  useLayoutEffect(() => { navigate.current = openFile }, [openFile])

  if (!notebook) return <>
    <p className="px-4 py-2.5 text-[12px] text-muted-foreground">This notebook couldn’t be read as nbformat 4, so its JSON source is shown.</p>
    <FileSource text={text} grammar="json" wrap={false} />
  </>

  const grammar = notebook.language.toLowerCase()
  const total = notebook.cells.length
  const remaining = total - visible
  const toggle = (index: number) => setCollapsed(current => {
    const next = new Set(current)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    return next
  })
  return <article ref={scroller} className="min-h-0 flex-auto overflow-auto overscroll-contain bg-background" tabIndex={0} aria-label="Notebook">
    <p className="px-4 pt-3 pb-2 text-[12px] text-muted-foreground">
      {total === 1 ? "1 cell" : `${total.toLocaleString()} cells`} · {languageName(notebook.language)} · Saved outputs only; code isn’t run
    </p>
    {/* Cells mount their own code views, which must not share the tab's scroll memory. */}
    <FileViewKey.Provider value={undefined}>
      <div className="flex flex-col gap-4 px-4 pb-4">
        {notebook.cells.slice(0, visible).map((cell, index) =>
          <Cell key={index} cell={cell} index={index} total={total} language={notebook.language} grammar={grammar} open={!collapsed.has(index)} toggle={() => toggle(index)}
            path={path} navigate={navigate} scroller={scroller} />)}
        {remaining > 0 && <Button type="button" variant="outline" size="sm" className="self-center" onClick={() => setVisible(visible + cellPage)}>
          Show more cells ({remaining.toLocaleString()} left)
        </Button>}
      </div>
    </FileViewKey.Provider>
  </article>
}

/** A Markdown cell is titled by its first line, without heading or emphasis markers. */
function cellTitle(cell: NotebookCell) {
  if (cell.kind === "code") return "Code cell"
  if (cell.kind === "raw") return "Raw cell"
  const line = cell.source.split("\n").find(line => line.trim())?.trim()
  return line?.replace(/^#{1,6}\s+|^[>*+-]\s+|[*_`]/g, "").trim() || "Markdown cell"
}

function Cell({ cell, index, total, language, grammar, open, toggle, path, navigate, scroller }: {
  cell: NotebookCell; index: number; total: number; language: string; grammar: string; open: boolean; toggle: () => void; path: string
  navigate: RefObject<(path: string, fragment?: string) => void>; scroller: RefObject<HTMLElement | null>
}) {
  const id = useId()
  const title = cellTitle(cell)
  return <section className="flex min-w-0 flex-col gap-1.5" aria-labelledby={id + "-title"}>
    <h3 className="m-0">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle}
        className="flex w-full min-w-0 items-center gap-1.5 rounded-sm text-start text-[12px] text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <Icon icon={ArrowDown01Icon} size={14} className={`shrink-0 ${open ? "" : "-rotate-90"}`} />
        <span id={id + "-title"} className="min-w-0 truncate font-medium">{title}</span>
        <span className="shrink-0 tabular-nums opacity-80">
          Cell {index + 1} of {total}{cell.kind === "code" && cell.count !== undefined && ` · Run ${cell.count}`}
        </span>
      </button>
    </h3>
    {open && <div id={id} className="flex min-w-0 flex-col gap-2">
      {cell.kind === "markdown"
        ? <CellMarkdown text={cell.source} attachments={cell.attachments} path={path} navigate={navigate} scroller={scroller} />
        : <CellSource text={cell.source} language={cell.kind === "code" ? language : "Raw"} grammar={cell.kind === "code" ? grammar : undefined} />}
      {cell.outputs.map((output, item) => <Output key={item} output={output} label={`Cell ${index + 1} output`} path={path} navigate={navigate} scroller={scroller} />)}
    </div>}
  </section>
}

/** Matches message code blocks: language and copy in a header row above the highlighted source. */
function CellSource({ text, language, grammar }: { text: string; language: string; grammar?: string }) {
  const tokens = useMemo(() => highlightCode(text, grammar), [text, grammar])
  return <div className={`min-w-0 rounded-lg border border-border/30 bg-muted ${syntax.syntax}`}>
    <div className="flex items-center gap-1.5 ps-3 pe-1.5 pt-1.5 text-[12px] text-muted-foreground">
      <Icon icon={SourceCodeIcon} size={14} />
      <span className="min-w-0 flex-1 truncate">{languageName(language)}</span>
      <CopyButton text={text} content="code" />
    </div>
    <pre className="max-h-90 overflow-auto px-3 pt-1 pb-3 font-mono text-[12px]/[1.65] whitespace-pre select-text" tabIndex={0} aria-label={`${languageName(language)} source`}>
      <code>{text ? tokens?.map((token, index) => renderToken(token, index, value => value)) ?? text : " "}</code>
    </pre>
  </div>
}

function CellMarkdown({ text, attachments = {}, path, navigate, scroller }: {
  text: string; attachments?: Record<string, string>; path: string
  navigate: RefObject<(path: string, fragment?: string) => void>; scroller: RefObject<HTMLElement | null>
}) {
  const components = useMemo(() => ({
    ...linkedMarkdownComponents(path, navigate, scroller),
    // Only embedded images render; remote and relative images would reach outside the notebook.
    img({ src, alt }: ComponentPropsWithoutRef<"img">) {
      const source = typeof src === "string" && src.startsWith("attachment:") ? attachments[src.slice(11)] : src
      return typeof source === "string" && source.startsWith("data:image/")
        ? <img src={source} alt={alt ?? ""} className="h-auto max-w-full dark:bg-white" />
        : alt ? <span className="text-muted-foreground">{alt}</span> : null
    },
  }), [attachments, navigate, path, scroller])
  return <MarkdownSurface as="div" className={`min-w-0 ${syntax.syntax}`}>
    <Markdown components={components} urlTransform={(url, kind, fallback) =>
      kind === "image" && /^(attachment:|data:image\/)/i.test(url) ? url : fallback}>{text}</Markdown>
  </MarkdownSurface>
}

function Output({ output, label, path, navigate, scroller }: {
  output: NotebookOutput; label: string; path: string
  navigate: RefObject<(path: string, fragment?: string) => void>; scroller: RefObject<HTMLElement | null>
}) {
  switch (output.kind) {
    case "text":
      return <pre className={outputTextClass} aria-label={output.stream === "stderr" ? `${label}, standard error` : label}>{output.text}</pre>
    case "error":
      return <div className="rounded-lg bg-(--destructive-background) px-2 py-1.5" role="group" aria-label={`${label}, error`}>
        <p className="px-1 font-mono text-[12px]/[1.65] font-medium wrap-anywhere text-destructive">{output.name}{output.message && `: ${output.message}`}</p>
        {output.traceback && <pre className={`${outputTextClass} text-foreground`}>{output.traceback}</pre>}
      </div>
    case "image":
      return <PlotImage src={output.src} label={label} />
    case "markdown":
      return <CellMarkdown text={output.text} path={path} navigate={navigate} scroller={scroller} />
    case "html":
      return <HtmlOutput html={output.html} label={label} scroller={scroller} />
    case "unavailable":
      return <p className="px-1 text-[12px] text-muted-foreground">{output.reason}</p>
  }
}

/** Dark mode inverts plots so white figures and black ink match the theme; hue rotation keeps series colors close. Click shows the original. */
function PlotImage({ src, label }: { src: string; label: string }) {
  const { dark } = usePreferences()
  const [original, setOriginal] = useState(false)
  if (!dark) return <img src={src} alt={label} className="h-auto max-w-full self-start rounded-lg" />
  return <button type="button" className="self-start rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    aria-label={`${label}, original colors`} aria-pressed={original} title={original ? "Match theme colors" : "Show original colors"} onClick={() => setOriginal(!original)}>
    <img src={src} alt="" className={`block h-auto max-w-full rounded-lg ${original ? "bg-white" : "invert hue-rotate-180"}`} />
  </button>
}

// A script-free document: no requests leave the frame, and only embedded images and inline styles load.
const frameCsp = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"
const frameMaxHeight = 480

function frameDocument(html: string, dark: boolean) {
  const style = getComputedStyle(document.body)
  const token = (name: string) => style.getPropertyValue(name).trim()
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${frameCsp}"><style>
:root{color-scheme:${dark ? "dark" : "light"}}
html,body{margin:0;background:transparent;color:${token("--foreground")};font:12px/1.5 ${style.fontFamily}}
body{padding:2px 4px}
table{border-collapse:collapse;border:0;font-variant-numeric:tabular-nums}
th,td{padding:4px 8px;border:0;border-bottom:1px solid ${token("--border")};text-align:end;white-space:nowrap}
th{font-weight:600}
thead th{border-bottom-color:${token("--muted-foreground")}}
a{color:inherit}
img{max-width:100%;height:auto}
</style></head><body>${html}</body></html>`
}

/** Static HTML output, such as a pandas table, in a sandboxed frame that mounts only near the viewport. */
function HtmlOutput({ html, label, scroller }: { html: string; label: string; scroller: RefObject<HTMLElement | null> }) {
  const { dark, colorThemeId, preferences } = usePreferences()
  const holder = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [near, setNear] = useState(false)
  const [height, setHeight] = useState<number>()

  useEffect(() => {
    const node = holder.current
    if (!node) return
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: scroller.current, rootMargin: "160px 0px" })
    observer.observe(node)
    return () => observer.disconnect()
  }, [scroller])

  useEffect(() => {
    const node = frame.current
    if (!node) return
    // Same-origin without scripts lets the preview measure the static page; the page itself can't run anything.
    const measure = () => {
      const content = node.contentDocument?.documentElement
      if (content) setHeight(Math.min(frameMaxHeight, content.scrollHeight))
    }
    const resize = new ResizeObserver(measure)
    resize.observe(node)
    node.addEventListener("load", measure)
    return () => {
      resize.disconnect()
      node.removeEventListener("load", measure)
    }
  }, [near])

  useEffect(() => {
    // Read the tokens after the appearance provider applies them to the document.
    if (frame.current) frame.current.srcdoc = frameDocument(html, dark)
  }, [html, dark, near, colorThemeId, preferences.uiFont])

  return <div ref={holder} style={{ minHeight: height ?? 64 }}>
    {near && <iframe ref={frame} title={label} sandbox="allow-same-origin" className="block w-full border-0" style={{ height: height ?? 64 }} />}
  </div>
}
