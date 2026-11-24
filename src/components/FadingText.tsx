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
    update()
    const observer = new ResizeObserver(update)
    observer.observe(clip)
    observer.observe(text)
    return () => observer.disconnect()
  }, [children])
  return <span {...props} ref={clipRef} className={cn("fading-text", className)}><span ref={textRef}>{children}</span></span>
}
