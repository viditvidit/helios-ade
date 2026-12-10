import { useEffect, useState } from "react"
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { cn } from "@/lib/utils"
import { SWIPE_PROGRESS_EVENT, type SwipeProgress } from "./useNavigationHistory"

/** Shows a chevron at the window edge that follows a two-finger Back/Forward swipe and fills when it will navigate. */
export function SwipeIndicator() {
  const [swipe, setSwipe] = useState<SwipeProgress>(null)
  const [last, setLast] = useState<-1 | 1>(-1)
  useEffect(() => {
    const update = (event: Event) => {
      const detail = (event as CustomEvent<SwipeProgress>).detail
      setSwipe(detail)
      if (detail) setLast(detail.direction)
    }
    window.addEventListener(SWIPE_PROGRESS_EVENT, update)
    return () => window.removeEventListener(SWIPE_PROGRESS_EVENT, update)
  }, [])

  const direction = swipe?.direction ?? last
  const progress = swipe?.progress ?? 0
  const ready = progress >= 1
  const back = direction === -1
  return <div
    aria-hidden="true"
    className={cn(
      "pointer-events-none fixed top-1/2 z-50 grid size-10 -translate-y-1/2 place-items-center rounded-full border border-border/30 shadow-sm transition-[opacity,background-color,color] duration-150 motion-reduce:transition-none",
      back ? "left-4" : "right-4",
      ready ? "bg-foreground text-background" : "bg-popover text-muted-foreground",
    )}
    style={{
      opacity: swipe ? 0.35 + progress * 0.65 : 0,
      translate: `${(back ? -1 : 1) * (1 - progress) * 24}px 0`,
    }}
  >
    <Icon icon={back ? ArrowLeft01Icon : ArrowRight01Icon} size={18} />
  </div>
}
