import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react"
import { cn } from "@/lib/utils"

export function FadingText({ children, className, ...props }: ComponentPropsWithoutRef<"span">) {
  const clipRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const clip = clipRef.current
    const text = textRef.current
    if (!clip || !text) return
    const update = () => clip.toggleAttribute("data-overflow", clip.scrollWidth > clip.clientWidth)
    // Observing reports both sizes before the first paint and again whenever the text or space changes.
    const observer = new ResizeObserver(update)
    observer.observe(clip)
    observer.observe(text)
    return () => observer.disconnect()
  }, [])
  return <span {...props} ref={clipRef} className={cn("min-w-0 overflow-hidden whitespace-nowrap data-overflow:[mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] rtl:data-overflow:[mask-image:linear-gradient(to_left,black_calc(100%-24px),transparent)]", className)}><span ref={textRef} className="block w-max">{children}</span></span>
}
