import { scaleLinear } from "d3-scale"
import type { UsageLimit } from "@/shared/usage"

const fill = scaleLinear().domain([0, 100]).range([0, 100]).clamp(true)
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 })
const resetTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

export function UsageChart({ limit, resetDate }: { limit: UsageLimit; resetDate?: string }) {
  const { label, remaining, resetsAt } = limit
  return <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-[5px] text-[length:13px] @min-[560px]:grid-cols-[8rem_minmax(0,1fr)_4.75rem_11rem] @min-[560px]:items-center @min-[560px]:gap-3">
    <span>{label}</span>
    <span className="font-semibold whitespace-nowrap tabular-nums @min-[560px]:col-start-3 @min-[560px]:row-start-1 @min-[560px]:text-end">{percent.format(remaining / 100)} left</span>
    <svg aria-hidden="true" height="6" width="100%" className="col-span-full block min-w-0 @min-[560px]:col-2 @min-[560px]:row-start-1">
      <rect width="100%" height="6" rx="3" className="fill-accent" />
      {remaining > 0 && <rect width={`${fill(remaining)}%`} height="6" rx="3" className="fill-(--syntax-name)" />}
    </svg>
    <span className="col-span-full min-w-0 text-[length:12px] text-muted-foreground @min-[560px]:col-4 @min-[560px]:row-start-1 @min-[560px]:text-end @min-[560px]:tabular-nums">{resetsAt
      ? <>Resets <time dateTime={new Date(resetsAt).toISOString()}>{resetTime.format(resetsAt)}</time></>
      : resetDate ? `Resets ${resetDate}` : "Reset time unavailable"}</span>
  </div>
}
