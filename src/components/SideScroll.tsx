import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react"
import { cn } from "@/lib/utils"

/** A sideways scroller that fades whichever edge hides more content. Give its surface a wrapper, because the fade also masks the background. */
export function SideScroll({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const update = () => {
      // Right-to-left scrolling counts down from zero.
      const start = Math.abs(node.scrollLeft)
      node.toggleAttribute("data-more-start", start > 1)
      node.toggleAttribute("data-more-end", node.scrollWidth - node.clientWidth - start > 1)
    }
    const observer = new ResizeObserver(update)
    observer.observe(node)
    if (node.firstElementChild) observer.observe(node.firstElementChild)
    node.addEventListener("scroll", update, { passive: true })
    return () => { observer.disconnect(); node.removeEventListener("scroll", update) }
  }, [])
  return <div {...props} ref={ref} className={cn("min-w-0 overflow-x-auto overscroll-x-contain [--fade-end:0px] [--fade-start:0px] [mask-image:linear-gradient(to_right,transparent,black_var(--fade-start),black_calc(100%-var(--fade-end)),transparent)] rtl:[mask-image:linear-gradient(to_left,transparent,black_var(--fade-start),black_calc(100%-var(--fade-end)),transparent)] data-more-end:[--fade-end:24px] data-more-start:[--fade-start:24px]", className)} />
}
