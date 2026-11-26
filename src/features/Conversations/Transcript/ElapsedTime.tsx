import { useEffect, useState } from "react"

export function ElapsedTime({ durationMs = 0, runningSince }: { durationMs?: number; runningSince?: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (runningSince === undefined) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [runningSince])
  const liveMs = runningSince === undefined ? 0 : Math.max(0, now - runningSince)
  const seconds = Math.floor((durationMs + liveMs) / 1000)
  return <span className="shrink-0 whitespace-nowrap tabular-nums">{seconds >= 60 && `${Math.floor(seconds / 60)}m `}{seconds % 60}s</span>
}
