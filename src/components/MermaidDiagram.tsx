import { useEffect, useState, type ReactNode } from "react"
import { ArrowExpand01Icon, ArrowShrink01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { usePreference } from "@/shared/PreferencesProvider"

// Mermaid's site configuration is shared across diagrams.
let renderQueue = Promise.resolve()

type Rendered = { url: string; width?: number; height?: number; alt: string }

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

export function MermaidDiagram({ source, fallback }: { source: string; fallback: ReactNode }) {
  const dark = usePreference(state => state.dark)
  const colorThemeId = usePreference(state => state.colorThemeId)
  const key = `${dark}:${colorThemeId}:${source}`
  return <Diagram key={key} cacheKey={key} source={source} dark={dark} fallback={fallback} />
}

function Diagram({ cacheKey, source, dark, fallback }: { cacheKey: string; source: string; dark: boolean; fallback: ReactNode }) {
  const [diagram, setDiagram] = useState<Rendered | undefined>(() => rendered.get(cacheKey))
  const [fit, setFit] = useState(false)

  useEffect(() => {
    if (rendered.has(cacheKey)) return
    let active = true
    const debounce = window.setTimeout(() => {
      renderQueue = renderQueue.then(async () => {
        if (!active) return
        const cached = rendered.get(cacheKey)
        if (cached) { setDiagram(cached); return }
        const { default: mermaid } = await import("mermaid")
        if (!active) return
        const background = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim()
        mermaid.initialize({
          theme: dark ? "dark" : "neutral",
          themeVariables: { background, edgeLabelBackground: background, labelBackground: background },
          fontFamily: "system-ui, sans-serif",
          securityLevel: "strict",
          startOnLoad: false,
          suppressErrorRendering: true,
          secure: [...(mermaid.mermaidAPI.defaultConfig.secure ?? []), "themeCSS", "dompurifyConfig"],
        })
        const container = document.createElement("div")
        container.className = "pointer-events-none invisible fixed inset-x-0 top-0"
        container.setAttribute("aria-hidden", "true")
        document.body.append(container)
        try {
          const render = (text: string) => mermaid.render(`mermaid-${crypto.randomUUID()}`, text, container)
          const { svg } = await render(source).catch(error => {
            if (!active || mermaid.detectType(source) !== "sequence") throw error
            // Preserve valid statement separators by trying the original source first.
            const escaped = source.replace(/^[ \t]*note[ \t]+(?:over|left of|right of)\b[^:\r\n]*:[^\r\n]*/gim,
              note => note.replace(/#[\da-z]+;|;/gi, token => token === ";" ? "#59;" : token))
            if (escaped === source) throw error
            return render(escaped)
          })
          if (!active) return
          // HTML labels contain void tags such as <br>, which are invalid XML. Parse as HTML, then
          // serialize as XML so the image loads.
          const element = new DOMParser().parseFromString(svg, "text/html").querySelector("svg")
          if (!element) return
          const [, , width, height] = element.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number) ?? []
          const alt = element.querySelector("title")?.textContent || "Mermaid diagram"
          const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(element)], { type: "image/svg+xml" }))
          const next = { url, width, height, alt }
          remember(cacheKey, next)
          setDiagram(next)
        } finally {
          container.remove()
        }
      }).catch(() => {
        // Leave the source visible for incomplete or invalid diagrams.
      })
    }, 180)

    return () => {
      active = false
      window.clearTimeout(debounce)
    }
  }, [cacheKey, source, dark])

  if (!diagram) return fallback
  return <div className="group/diagram relative min-w-0">
    <IconButton size="icon-xs" className="absolute end-1.5 top-1.5 z-1 bg-muted/80 opacity-0 group-hover/diagram:opacity-100 focus-visible:opacity-100 aria-pressed:opacity-100" label="Fit diagram to content"
      title={fit ? "Show actual size" : "Fit to content"} aria-pressed={fit} onClick={() => setFit(value => !value)}><Icon icon={fit ? ArrowExpand01Icon : ArrowShrink01Icon} /></IconButton>
    <div className="min-w-0 overflow-x-auto rounded-sm bg-muted p-2" tabIndex={0} role="region" aria-label="Diagram preview">
      <img className={fit ? "mx-auto block h-auto max-w-full" : "mx-auto block h-auto max-w-none"} src={diagram.url} width={fit ? undefined : diagram.width} height={fit ? undefined : diagram.height} alt={diagram.alt} />
    </div>
  </div>
}
