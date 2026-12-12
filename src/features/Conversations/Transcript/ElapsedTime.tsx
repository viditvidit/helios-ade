import { useEffect, useState } from "react"

export function ElapsedTime({ durationMs = 0, runningSince }: { durationMs?: number; runningSince?: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (runningSince === undefined) return
    setNow(Date.now())
    // A hidden window skips its ticks and catches up when it becomes visible again.
    const tick = () => { if (!document.hidden) setNow(Date.now()) }
    const timer = window.setInterval(tick, 1000)
    document.addEventListener("visibilitychange", tick)
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick) }
  }, [runningSince])
  const liveMs = runningSince === undefined ? 0 : Math.max(0, now - runningSince)
  const seconds = Math.floor((durationMs + liveMs) / 1000)
  return <span className="shrink-0 whitespace-nowrap tabular-nums">{seconds >= 60 && `${Math.floor(seconds / 60)}m `}{seconds % 60}s</span>
}
