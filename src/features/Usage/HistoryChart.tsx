import { scaleLinear } from "d3-scale"
import { Toolbar, Tooltip } from "radix-ui"
import { Button } from "@/components/ui/button"
import { participantLabel, type ProviderKind } from "@/shared/runtime"
import type { History } from "./historyData"

export const colors = {
  codex: "bg-(--chart-usage-blue)", claude: "bg-(--chart-usage-purple)", cursor: "bg-(--chart-usage-cyan)",
  antigravity: "bg-(--chart-usage-pink)", acp: "bg-(--chart-usage-teal)",
}

export const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format
export const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
export const hour = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric" })
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" })

export function quantity(value: number, metric: History["metric"], format = (n: number) => n.toLocaleString()) {
  return format(value) + " " + (value === 1 ? metric.slice(0, -1) : metric)
}

function Dot({ provider }: { provider: ProviderKind }) {
  return <span className={`inline-block size-2 rounded-full ${colors[provider]}`} />
}

export function HistoryChart({ data, setShowRuns }: { data: History; setShowRuns: (show: boolean) => void }) {
  const { buckets, busiest, hourly, providers, metric } = data
  const runs = metric === "runs"
  const agents = (Object.keys(colors) as ProviderKind[]).filter(id => providers.has(id))
  const scale = scaleLinear().domain([0, Math.max(1, busiest.value)]).nice(4).range([0, 100])
  const label = hourly ? hour : buckets.length === 7 ? weekday : day
  const step = Math.ceil(buckets.length / 7)
  const title = (runs ? "Runs" : "Tokens") + (hourly ? " per hour" : " per day")
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{title}</h3>
        {data.measured > 0 && <Button type="button" size="xs" variant="ghost" onClick={() => setShowRuns(!runs)}
          className="text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
          {runs ? "Show tokens" : "Show runs"}
        </Button>}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {agents.map(id => <span className="flex items-center gap-1.5" key={id}>
          {runs || providers.get(id)!.measured ? <Dot provider={id} /> : null}
          {participantLabel(undefined, id)}{!runs && !providers.get(id)!.measured && " · runs only"}
        </span>)}
      </div>
    </div>
    <div className="relative mt-6 mb-6 ms-11 h-32 text-xs tabular-nums">
      {scale.ticks(4).filter(Number.isInteger).map(tick => <div key={tick} aria-hidden className="absolute inset-x-0 border-t border-border/60" style={{ bottom: scale(tick) + "%" }}>
        <span className="absolute end-full -translate-y-1/2 pe-2 text-muted-foreground">{compact(tick)}</span>
      </div>)}
      <Tooltip.Provider delayDuration={0} disableHoverableContent>
        <Toolbar.Root dir={document.dir === "rtl" ? "rtl" : "ltr"} aria-label={title}
          className="absolute inset-0 flex hover:[&>button:not(:hover)>.usage-stack]:opacity-40 [&:not(:hover):has(:focus-visible)>button:not(:focus-visible)>.usage-stack]:opacity-40">
          {buckets.map(({ time, value, series }, index) => {
            const date = hourly ? hour.formatRange(time, time + 3600_000) : fullDay.format(time)
            const rows = agents.filter(id => series.get(id))
            return <Tooltip.Root key={time}>
              <Tooltip.Trigger asChild>
                <Toolbar.Button aria-label={date + ", " + quantity(value, metric)}
                  className="relative flex min-w-0 flex-1 cursor-crosshair items-end justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
                  <span className="usage-stack flex h-full w-4/5 max-w-10 flex-col justify-end motion-safe:transition-opacity motion-safe:duration-150 motion-safe:ease-out">
                    {[...rows].reverse().map(id => <span key={id} className={`min-h-0.5 rounded-[3px] not-first:border-t border-(--settings-surface) ${colors[id]}`} style={{ height: scale(series.get(id)!) + "%" }} />)}
                  </span>
                  {index % step === 0 && <span aria-hidden className={`absolute top-full mt-2 whitespace-nowrap text-muted-foreground ${index % (2 * step) ? "@max-[540px]:hidden" : ""}`}>{label.format(time)}</span>}
                </Toolbar.Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <div className="pointer-events-none">
                  <Tooltip.Content side="left" sideOffset={6} collisionPadding={8} className="z-50 grid gap-1 rounded-lg border bg-popover p-2.5 text-xs text-popover-foreground shadow-md tabular-nums">
                    <strong className="font-medium">{date} · {quantity(value, metric)}</strong>
                    {rows.map(id => <span key={id} className="flex items-center gap-1.5"><Dot provider={id} />{participantLabel(undefined, id)}
                      <span className="ms-auto">{series.get(id)!.toLocaleString()}</span></span>)}
                  </Tooltip.Content>
                </div>
              </Tooltip.Portal>
            </Tooltip.Root>
          })}
        </Toolbar.Root>
      </Tooltip.Provider>
    </div>
  </>
}
