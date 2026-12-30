import { FitToScreenIcon, ZoomInAreaIcon, ZoomOutAreaIcon } from "@hugeicons/core-free-icons"
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from "react"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"

type Size = { width: number; height: number }
type Point = { clientX: number; clientY: number }
export type ImageZoom = ReturnType<typeof useImageZoom>

const maxZoom = 8

/** The drawn image inside its box, which `object-contain` can letterbox. */
function drawn(image: HTMLImageElement, natural: Size) {
  const box = image.getBoundingClientRect()
  const scale = Math.min(box.width / natural.width, box.height / natural.height)
  const width = natural.width * scale, height = natural.height * scale
  return { width, height, left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2 }
}

function fittedWidth(node: HTMLDivElement, natural: Size, size?: Size) {
  const frame = node.getBoundingClientRect()
  const style = getComputedStyle(node)
  const innerWidth = frame.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  const innerHeight = frame.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
  if (innerWidth <= 0 || innerHeight <= 0) return
  return natural.width * Math.min(size ? 2 : 1, innerWidth / natural.width, innerHeight / natural.height)
}

/** Connects an `ImageStage` to the `ZoomControls` in its header. Pass `size` for an SVG, whose natural size is not reliable. */
export function useImageZoom(size?: Size) {
  // Undefined fits the whole image. Pixels rather than a scale keep the view steady when a thumbnail gives way to its original.
  const [shown, setShown] = useState<Size>()
  const stage = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  // A pinch can ask for several steps before one renders.
  const asked = useRef<number>(undefined)
  const anchor = useRef<Point & { x: number; y: number }>(undefined)

  useLayoutEffect(() => {
    const node = stage.current
    const point = anchor.current
    if (!node || !image.current || !shown || !point) return
    const now = drawn(image.current, shown)
    node.scrollLeft += now.left + point.x * now.width - point.clientX
    node.scrollTop += now.top + point.y * now.height - point.clientY
    anchor.current = undefined
  }, [shown])

  useEffect(() => {
    const node = stage.current
    if (!node || !shown || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      if (!image.current) return
      const natural = size ?? { width: image.current.naturalWidth, height: image.current.naturalHeight }
      if (!natural.width || !natural.height) return
      const fitWidth = fittedWidth(node, natural, size)
      if (fitWidth !== undefined && shown.width <= fitWidth + 0.5) fit()
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [shown, size])

  /** Keeps the given point in place, or the center of the stage. */
  function zoomBy(factor: number, at?: Point) {
    const node = stage.current
    if (!node || !image.current) return
    const natural = size ?? { width: image.current.naturalWidth, height: image.current.naturalHeight }
    if (!natural.width || !natural.height) return
    const frame = node.getBoundingClientRect()
    const { clientX, clientY } = at ?? { clientX: frame.left + frame.width / 2, clientY: frame.top + frame.height / 2 }
    const now = drawn(image.current, natural)
    if (!now.width) return
    const fitWidth = fittedWidth(node, natural, size)
    if (fitWidth === undefined) return
    const next = (asked.current ?? now.width) * factor
    if (next <= fitWidth + 0.5) {
      fit()
      return
    }
    anchor.current = { clientX, clientY, x: (clientX - now.left) / now.width, y: (clientY - now.top) / now.height }
    const width = Math.min(maxZoom * natural.width, next)
    asked.current = width
    setShown({ width, height: width * natural.height / natural.width })
  }

  function fit() {
    asked.current = undefined
    anchor.current = undefined
    setShown(undefined)
  }

  return { size, shown, stage, image, zoomBy, fit }
}

export function ZoomControls({ zoom }: { zoom: ImageZoom }) {
  const quiet = "text-muted-foreground hover:text-foreground"
  return <>
    <IconButton size="icon-xs" className={quiet} label="Zoom out" title="Zoom out" disabled={!zoom.shown} onClick={() => zoom.zoomBy(1 / 1.4)}><Icon icon={ZoomOutAreaIcon} /></IconButton>
    <IconButton size="icon-xs" className={quiet} label="Zoom in" title="Zoom in" onClick={() => zoom.zoomBy(1.4)}><Icon icon={ZoomInAreaIcon} /></IconButton>
    <IconButton size="icon-xs" className={quiet} label="Fit to window" title="Fit to window" aria-pressed={!zoom.shown} onClick={zoom.fit}><Icon icon={FitToScreenIcon} /></IconButton>
  </>
}

type GestureEvent = UIEvent & Point & { scale: number }

/** Opens fitted to its parent, which needs a definite size. Pinch or double-click zooms at the pointer, and dragging or scrolling pans. */
export function ImageStage({ zoom, src, alt, label, className = "", onError }: {
  zoom: ImageZoom; src: string; alt: string; label: string; className?: string; onError?: () => void
}) {
  const { size, shown, stage, image, zoomBy, fit } = zoom
  const pinch = useEffectEvent(zoomBy)
  // The second click of a double-click that opened this view must not zoom it.
  const pressed = useRef(false)

  useEffect(() => {
    const node = stage.current
    if (!node) return
    let scale = 1
    // WebKit reports a trackpad pinch as gesture events, and other engines as a wheel with Control. React listens to both passively.
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      pinch(Math.exp(-event.deltaY / 200), event)
    }
    const start = (event: Event) => { event.preventDefault(); scale = 1 }
    const change = (event: Event) => {
      event.preventDefault()
      const gesture = event as GestureEvent
      pinch(gesture.scale / scale, gesture)
      scale = gesture.scale
    }
    node.addEventListener("wheel", wheel, { passive: false })
    node.addEventListener("gesturestart", start, { passive: false })
    node.addEventListener("gesturechange", change, { passive: false })
    return () => {
      node.removeEventListener("wheel", wheel)
      node.removeEventListener("gesturestart", start)
      node.removeEventListener("gesturechange", change)
    }
  }, [stage])

  function pan(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    event.currentTarget.scrollLeft -= event.movementX
    event.currentTarget.scrollTop -= event.movementY
  }

  return <div ref={stage} tabIndex={0} role="region" aria-label={label} data-zoomed={shown ? "" : undefined}
    className={`flex size-full overflow-auto overscroll-contain select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground cursor-grab active:cursor-grabbing ${className}`}
    onPointerDown={event => { if (event.button === 0 && event.pointerType === "mouse" && event.target === image.current) event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={pan}
    onMouseDown={event => { if (event.detail === 1) pressed.current = true }}
    onDoubleClick={event => { if (!pressed.current) return; if (shown) fit(); else zoomBy(2.5, event) }}>
    <img ref={image} src={src} alt={alt} draggable={false} onError={onError}
      className={`m-auto block shrink-0 object-contain ${shown ? "max-w-none" : "max-h-full max-w-full"}`}
      // Small diagrams grow up to twice their size when fitted.
      style={shown ?? (size && { width: size.width * 2, height: size.height * 2 })} />
  </div>
}
