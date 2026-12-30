import DOMPurify from "dompurify"
import { useEffect, useRef, useState, type RefObject } from "react"
import { usePreferences } from "@/shared/PreferencesProvider"
import { staticPreviewCsp } from "@/shared/staticPreview"
import { drawMockupIcons } from "./staticPreviewIcons"
import { mockupKitCss, staticPreviewTokenNames } from "./staticPreviewKit"

/** Keep local SVG references and inline images. The frame policy also blocks remote CSS and fonts. */
export function sanitizeStaticHtml(markup: string, kind: "html" | "svg") {
  const body = DOMPurify.sanitize(markup, {
    FORCE_BODY: true, RETURN_DOM: true,
    FORBID_TAGS: ["meta", "link", "base", "iframe", "object", "embed", "animate", "set", "animateTransform", "animateMotion"],
    FORBID_ATTR: ["srcset", "target", "action", "formaction", "autofocus", "ping", "download"],
  })
  if (!body || (kind === "svg" && !body.querySelector("svg"))) return ""
  if (!body.querySelector(":scope > :not(style)") && ![...body.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) return ""
  for (const element of body.querySelectorAll("[href], [xlink\\:href], [src], [poster]")) {
    for (const name of ["href", "xlink:href", "src", "poster"]) {
      const value = element.getAttribute(name)?.trim()
      if (!value || element.matches("a, area") || (!value.startsWith("#") && !/^data:image\//i.test(value))) {
        element.removeAttribute(name)
      }
    }
  }
  return body.innerHTML
}

function staticFrameDocument(html: string, { dark, kind = "html", extraCss, fillHeight, mockupKit }: {
  dark: boolean; kind?: "html" | "svg"; extraCss?: string; fillHeight?: boolean; mockupKit?: boolean
}) {
  const style = getComputedStyle(document.body)
  const token = (name: string) => style.getPropertyValue(name).trim()
  const vars = staticPreviewTokenNames.map(name => {
    const value = token(name)
    return value ? `${name}:${value}` : ""
  }).filter(Boolean).join(";")
  const layoutCss = extraCss ?? (kind === "svg"
    ? `body{padding:12px;display:grid;place-items:center${fillHeight ? ";min-height:100vh" : ""}}svg{display:block}`
    : "body{padding:12px;display:flow-root}")
  const kitCss = mockupKit ? mockupKitCss : ""
  const markup = mockupKit ? drawMockupIcons(html, dark) : html
  const htmlClass = mockupKit && dark ? ' class="dark"' : ""
  return `<!doctype html><html${htmlClass}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${staticPreviewCsp}"><style>
:root{color-scheme:${dark ? "dark" : "light"};${vars}}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;height:auto;background:transparent;color:${token("--foreground")};font:13px/1.5 ${style.fontFamily}}
img,svg{max-width:100%;height:auto}
${layoutCss}
${kitCss}
</style></head><body>${markup}</body></html>`
}

/**
 * Static, script-free, theme-aware sandboxed iframe.
 * Inline mode mounts near the viewport and measures content height; `fillHeight` uses `sandbox=""`.
 */
export function StaticHtmlFrame({ html, title, kind = "html", maxHeight = 420, minHeight = 64, fillHeight = false, sanitize = true, extraCss, mockupKit = false, scroller, className }: {
  html: string
  title: string
  kind?: "html" | "svg"
  maxHeight?: number
  minHeight?: number
  fillHeight?: boolean
  sanitize?: boolean
  extraCss?: string
  mockupKit?: boolean
  scroller?: RefObject<HTMLElement | null>
  className?: string
}) {
  const { dark, colorThemeId, preferences } = usePreferences()
  const holder = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [near, setNear] = useState(fillHeight)
  const [height, setHeight] = useState<number>()

  useEffect(() => {
    if (fillHeight) return
    const node = holder.current
    if (!node) return
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: scroller?.current ?? null,
      rootMargin: "160px 0px",
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [fillHeight, scroller])

  useEffect(() => {
    if (fillHeight || !near) return
    const node = frame.current
    if (!node) return
    let bodyObserver: ResizeObserver | undefined
    // Same-origin without scripts lets the parent measure the static document; the frame itself cannot run scripts.
    const measure = () => {
      const doc = node.contentDocument
      const body = doc?.body
      if (!body) return
      const measured = Math.ceil(Math.max(body.scrollHeight, body.getBoundingClientRect().height))
      if (measured > 0) setHeight(Math.max(minHeight, Math.min(maxHeight, measured)))
    }
    const onLoad = () => {
      measure()
      bodyObserver?.disconnect()
      const doc = node.contentDocument
      if (!doc?.body) return
      bodyObserver = new ResizeObserver(measure)
      bodyObserver.observe(doc.body)
    }
    const frameObserver = new ResizeObserver(measure)
    frameObserver.observe(node)
    node.addEventListener("load", onLoad)
    return () => {
      frameObserver.disconnect()
      bodyObserver?.disconnect()
      node.removeEventListener("load", onLoad)
    }
  }, [fillHeight, near, minHeight, maxHeight])

  useEffect(() => {
    if (!near || !frame.current) return
    // Read theme tokens after PreferencesProvider applies them to document.body.
    const safeHtml = sanitize ? sanitizeStaticHtml(html, kind) : html
    frame.current.srcdoc = staticFrameDocument(safeHtml, { dark, kind, extraCss, fillHeight, mockupKit })
  }, [html, dark, kind, sanitize, extraCss, fillHeight, mockupKit, near, colorThemeId, preferences.uiFont])

  if (fillHeight) {
    return <iframe ref={frame} title={title} sandbox="" className={className ?? "block h-full w-full border-0 bg-background"} />
  }

  return <div ref={holder} className={className} style={{ height: height ?? minHeight }}>
    {near && <iframe ref={frame} title={title} sandbox="allow-same-origin" className="block h-full w-full border-0" />}
  </div>
}
