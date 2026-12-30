import { pptxToHtml } from "@jvmr/pptx-to-html"
import { useLayoutEffect, useRef, useState } from "react"
import { PageControls } from "./ViewerControls"
import { useWorkbenchViewState } from "../useWorkbenchViewState"
import { inspectOfficeArchive, useOfficeFile } from "./officeFile"

const slideWidth = 960
const previewCsp = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"

async function parsePresentation(bytes: Uint8Array<ArrayBuffer>) {
  let mediaBytes = 0, slideFiles = 0
  const contents = inspectOfficeArchive(bytes, ({ name, originalSize }) => {
    if (name.startsWith("ppt/media/")) mediaBytes += originalSize
    if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) slideFiles++
    return name === "ppt/presentation.xml"
  })
  const part = contents["ppt/presentation.xml"]
  if (!part) throw new Error("This file does not contain a PowerPoint presentation.")
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(part), "application/xml")
  // The renderer falls back to numbered slide files when the index is missing.
  const slideCount = Math.max(slideFiles, xml.getElementsByTagNameNS("*", "sldId").length)
  if (slideCount > 200 || slideCount * mediaBytes > 512 * 1024 * 1024) {
    throw new Error("This presentation exceeds the slide preview limit.")
  }
  const size = xml.getElementsByTagNameNS("*", "sldSz")[0]
  const ratio = Number(size?.getAttribute("cx")) / Number(size?.getAttribute("cy"))
  const height = Math.round(slideWidth / (ratio >= 0.25 && ratio <= 4 ? ratio : 16 / 9))
  const slides = await pptxToHtml(bytes.buffer, { width: slideWidth, height, scaleToFit: true })
  if (slides.reduce((length, slide) => length + slide.length, 0) > 64 * 1024 * 1024) {
    throw new Error("This presentation exceeds the rendered slide preview limit.")
  }
  return { slides, height }
}

export default function PresentationViewer({ directory, path, tabId, active }: {
  directory: string; path: string; tabId: string; active: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  const { view, error } = useOfficeFile(directory, path, parsePresentation, active)
  const [selected, setSelected] = useWorkbenchViewState(tabId + ":slide", 0)
  const [displayed, setDisplayed] = useState<number>()
  const [scale, setScale] = useState(1)
  const slides = view?.slides
  const height = view?.height ?? 540
  const index = Math.min(selected, Math.max(0, (slides?.length ?? 1) - 1))

  useLayoutEffect(() => {
    const element = panel.current
    if (!element) return
    const fit = (width: number, availableHeight: number) => {
      if (width && availableHeight) setScale(Math.min(width / slideWidth, availableHeight / height))
    }
    fit(element.clientWidth, element.clientHeight)
    const observer = new ResizeObserver(([{ contentRect }]) => fit(contentRect.width, contentRect.height))
    observer.observe(element)
    return () => observer.disconnect()
  }, [height, slides])

  if (error) return <p role="alert" className="wrap-anywhere px-3 py-2 text-xs text-destructive">{error}</p>
  if (!slides) return <p role="status" className="px-3 py-2 text-xs text-muted-foreground">Opening presentation…</p>
  if (!slides.length) return <p className="px-3 py-2 text-xs text-muted-foreground">This presentation has no slides.</p>

  function go(next: number) {
    if (next >= 0 && next < (slides?.length ?? 0)) setSelected(next)
  }

  return <section aria-label="PowerPoint presentation" className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden"
    onKeyDown={event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target instanceof HTMLInputElement) return
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
      event.preventDefault()
      go(index + (event.key === "ArrowLeft" ? -1 : 1))
    }}>
    <div ref={panel} tabIndex={0} className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden rounded-lg border border-border/30 bg-muted/40 outline-none" aria-label="Slide preview">
      <div className="relative overflow-hidden" style={{ width: slideWidth * scale, height: height * scale }}>
        {/* Keep the last slide visible until its replacement has loaded. */}
        {(displayed === undefined || displayed === index ? [index] : [displayed, index]).map(i =>
          <iframe key={i} sandbox="" tabIndex={-1} title={`Slide ${i + 1} of ${slides.length}`}
            onLoad={() => setDisplayed(i)} aria-hidden={i !== displayed}
            className="pointer-events-none absolute inset-0 origin-top-left border-0 bg-white aria-[hidden=true]:invisible"
            style={{ width: slideWidth, height, transform: `scale(${scale})` }}
            srcDoc={`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${previewCsp}"><style>html,body{margin:0;overflow:hidden}</style></head><body>${slides[i]}</body></html>`} />)}
      </div>
    </div>
    <PageControls unit="slide" page={index + 1} total={slides.length} displayed={displayed === undefined ? undefined : displayed + 1}
      onChange={page => go(page - 1)} viewport={panel} />
  </section>
}
