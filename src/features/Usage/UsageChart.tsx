import { scaleLinear } from "d3-scale"
import type { UsageLimit } from "@/shared/usage"

const fill = scaleLinear().domain([0, 100]).range([0, 100]).clamp(true)
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 })
const resetTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

export function UsageChart({ limit }: { limit: UsageLimit }) {
  const { label, remaining, resetsAt } = limit
  return <div className="usage-meter">
    <span className="usage-limit-label">{label}</span>
    <span className="usage-limit-value">{percent.format(remaining / 100)} left</span>
    <svg aria-hidden="true" height="6" width="100%" className="usage-meter-track">
      <rect width="100%" height="6" rx="3" className="usage-meter-background" />
      {remaining > 0 && <rect width={`${fill(remaining)}%`} height="6" rx="3" className="usage-meter-fill" />}
    </svg>
    <span className="usage-limit-reset">{resetsAt
      ? <>Resets <time dateTime={new Date(resetsAt).toISOString()}>{resetTime.format(resetsAt)}</time></>
      : "Reset time unavailable"}</span>
  </div>
}
