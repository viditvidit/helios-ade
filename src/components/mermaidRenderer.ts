// Mermaid's site configuration is shared across diagrams, so renders run one at a time.
let renderQueue: Promise<unknown> = Promise.resolve()

/** Renders a diagram to a standalone SVG element. `plainText` draws labels as SVG text instead of embedded HTML. */
export function renderMermaid(source: string, dark: boolean, { plainText = false, active = () => true }: { plainText?: boolean; active?: () => boolean } = {}): Promise<SVGSVGElement | undefined> {
  const result = renderQueue.then(async () => {
    if (!active()) return
    const { default: mermaid } = await import("mermaid")
    if (!active()) return
    const background = mutedColor()
    mermaid.initialize({
      theme: dark ? "dark" : "neutral",
      themeVariables: { background, edgeLabelBackground: background, labelBackground: background },
      fontFamily: "system-ui, sans-serif",
      securityLevel: "strict",
      startOnLoad: false,
      suppressErrorRendering: true,
      secure: [...(mermaid.mermaidAPI.defaultConfig.secure ?? []), "themeCSS", "dompurifyConfig", ...(plainText ? ["htmlLabels"] : [])],
      ...(plainText ? { htmlLabels: false } : {}),
    })
    const container = document.createElement("div")
    container.className = "pointer-events-none invisible fixed inset-x-0 top-0"
    container.setAttribute("aria-hidden", "true")
    document.body.append(container)
    try {
      const render = (text: string) => mermaid.render(`mermaid-${crypto.randomUUID()}`, text, container)
      const { svg } = await render(source).catch(error => {
        if (!active() || mermaid.detectType(source) !== "sequence") throw error
        // Preserve valid statement separators by trying the original source first.
        const escaped = source.replace(/^[ \t]*note[ \t]+(?:over|left of|right of)\b[^:\r\n]*:[^\r\n]*/gim,
          note => note.replace(/#[\da-z]+;|;/gi, token => token === ";" ? "#59;" : token))
        if (escaped === source) throw error
        return render(escaped)
      })
      // HTML labels contain void tags such as <br>, which are invalid XML. Parse as HTML, so callers can
      // serialize as XML and load it as an image.
      return new DOMParser().parseFromString(svg, "text/html").querySelector("svg") ?? undefined
    } finally {
      container.remove()
    }
  })
  renderQueue = result.catch(() => {})
  return result
}

const mutedColor = () => getComputedStyle(document.documentElement).getPropertyValue("--muted").trim()
export const svgBlob = (svg: SVGSVGElement) => new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" })
export const svgSize = (svg: SVGSVGElement) => {
  const [, , width, height] = svg.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number) ?? []
  return { width, height }
}

const maxImageSide = 8192

/** A PNG of the diagram at twice its size, on the background it has in the chat. */
export async function mermaidPng(source: string, dark: boolean): Promise<Blob> {
  const svg = await renderMermaid(source, dark, { plainText: true })
  if (!svg) throw new Error("The diagram could not be drawn.")
  // Embedded HTML blocks canvas export. Diagrams that still use it carry a text fallback beside it.
  for (const html of svg.querySelectorAll("foreignObject")) html.remove()
  const { width, height } = svgSize(svg)
  if (!(width > 0 && height > 0)) throw new Error("The diagram has no size.")
  const padding = 16
  const scale = Math.min(2, maxImageSide / (Math.max(width, height) + padding * 2))
  svg.style.maxWidth = ""
  svg.setAttribute("width", String(width * scale))
  svg.setAttribute("height", String(height * scale))
  const url = URL.createObjectURL(svgBlob(svg))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = Math.ceil((width + padding * 2) * scale)
    canvas.height = Math.ceil((height + padding * 2) * scale)
    const context = canvas.getContext("2d")
    if (!context) throw new Error("The diagram could not be drawn.")
    context.fillStyle = mutedColor()
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, padding * scale, padding * scale, width * scale, height * scale)
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The diagram could not be saved.")), "image/png"))
  } finally {
    URL.revokeObjectURL(url)
  }
}
