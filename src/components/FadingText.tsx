import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react"
import { cn } from "@/lib/utils"

// One observer for every instance: a resize reads all widths before marking any overflow, so long lists lay out once.
const clips = new WeakMap<Element, HTMLElement>()
let observer: ResizeObserver | undefined
function sharedObserver() {
  return observer ??= new ResizeObserver(entries => {
    const resized = new Set(entries.flatMap(({ target }) => clips.get(target) ?? []))
    const overflows = [...resized].map(clip => [clip, clip.scrollWidth > clip.clientWidth] as const)
    for (const [clip, overflow] of overflows) clip.toggleAttribute("data-overflow", overflow)
  })
}

export function FadingText({ children, className, ...props }: ComponentPropsWithoutRef<"span">) {
  const clipRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const clip = clipRef.current
    const text = textRef.current
    if (!clip || !text) return
    // Observing reports both sizes before the first paint and again whenever the text or space changes.
    const observer = sharedObserver()
    for (const element of [clip, text]) {
      clips.set(element, clip)
      observer.observe(element)
    }
    return () => { for (const element of [clip, text]) observer.unobserve(element) }
  }, [])
  return <span {...props} ref={clipRef} className={cn("min-w-0 overflow-hidden whitespace-nowrap data-overflow:[mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] rtl:data-overflow:[mask-image:linear-gradient(to_left,black_calc(100%-24px),transparent)]", className)}><span ref={textRef} className="block w-max">{children}</span></span>
}
