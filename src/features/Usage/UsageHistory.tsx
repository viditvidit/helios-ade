import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { Button } from "@/components/ui/button"
import { participantLabel } from "@/shared/runtime"
import type { UsageRun, UsageSource } from "@/shared/usage"
import { colors, compact, day, HistoryChart, hour, quantity } from "./HistoryChart"
import { summarizeUsage, type History, type Range, type Totals } from "./historyData"

const surface = "rounded-lg border border-border/30 bg-(--settings-surface)"
const accountGrid = "grid items-center gap-x-4 gap-y-1 px-4 py-3 wrap-anywhere grid-cols-2 @min-[580px]:grid-cols-[minmax(0,1fr)_3.5rem_4.5rem_6rem_7rem]"
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const number = (value: number) => value.toLocaleString()

function cost(group: Totals) {
  if (!group.priced) return "—"
  return group.cost > 0 && group.cost < .01 ? "< $0.01" : "≈ " + usd.format(group.cost)
}

function Figures({ data }: { data: History }) {
  const stats = [
    ["Tokens", data.measured ? compact(data.tokens) + (data.measured < data.runs ? "*" : "") : "—", data.measured ? `${compact(data.input)} in · ${compact(data.tokens - data.input)} out` : "No counts reported"],
    ["Runs", number(data.runs), data.chatCount === 1 ? "In 1 chat" : `Across ${number(data.chatCount)} chats`],
    ["Estimated cost", cost(data) + (data.priced && data.priced < data.runs ? "*" : ""), data.priced ? "API list prices" : "No estimate available"],
    [data.hourly ? "Busiest hour" : "Busiest day", (data.hourly ? hour : day).format(data.busiest.time),
      quantity(data.busiest.value, data.metric, compact)],
  ]
  return <dl className={`${surface} grid grid-cols-2 @min-[580px]:grid-cols-4`}>
    {stats.map(([title, value, detail]) => <div key={title} className="grid content-start gap-1.5 border-border/50 p-4 wrap-anywhere even:border-s @max-[580px]:nth-[n+3]:border-t @min-[580px]:not-first:border-s">
      <dt className="text-xs text-muted-foreground">{title}</dt>
      <dd className="text-xl font-semibold tracking-tight">{value}</dd>
      <dd className="text-xs text-muted-foreground">{detail}</dd>
    </div>)}
  </dl>
}

function Value({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-1 @min-[580px]:justify-end">
    <span className="text-xs text-muted-foreground @min-[580px]:sr-only">{label}</span>{children}
  </div>
}

function Breakdown({ data }: { data: History }) {
  return <section className={`${surface} divide-y divide-border/50`}>
    <div className={`${accountGrid} text-xs text-muted-foreground`}>
      <h3 className="col-span-full @min-[580px]:col-span-1">Agent and account<span className="sr-only">, highest {data.metric} first</span></h3>
      {["Runs", "Tokens", "Est. cost", data.metric === "runs" ? "Run share" : "Token share"].map(label => <span key={label} aria-hidden className="text-end last:text-start @max-[580px]:hidden">{label.toLowerCase() === data.metric && "↓ "}{label}</span>)}
    </div>
    {data.accounts.map(account => {
      const { key, name, provider, computers } = account
      const share = account[data.metric] / data[data.metric] * 100
      return <div key={key} className={accountGrid}>
        <div className="flex items-center gap-2.5 @max-[580px]:col-span-full">
          <AgentIcon agent={provider} identity={name} fallback="ACP" size={24} compact />
          <div><h4 className="font-medium"><bdi>{name}</bdi></h4>
            <p className="text-xs text-muted-foreground">{participantLabel(undefined, provider)} · {computers.size === 1 ? [...computers.values()][0] : `${computers.size} computers`}</p>
          </div>
        </div>
        <Value label="Runs">{number(account.runs)}</Value>
        <Value label="Tokens">{account.measured ? compact(account.tokens) : "—"}{account.measured > 0 && account.measured < account.runs && "*"}</Value>
        <Value label="Est. cost">{cost(account)}{account.priced > 0 && account.priced < account.runs && "*"}</Value>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="@min-[580px]:sr-only">{data.metric === "runs" ? "Run share" : "Token share"}</span>
          {data.metric === "runs" || account.measured ? <>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-accent">
              <span className={`block h-full rounded-full ${colors[provider]}`} style={{ width: share + "%" }} />
            </span>{Math.round(share)}%
          </> : "Runs only"}
        </div>
      </div>
    })}
    {(data.measured < data.runs || data.priced < data.runs) && <p className="px-4 py-3 text-xs text-muted-foreground">
      {data.measured ? "* Totals include reported data only." : "No token counts were available for these runs."}{" "}
      {data.measured > 0 && `Cost estimates cover ${number(data.priced)} of ${number(data.runs)} runs.`}
    </p>}
  </section>
}

function Loading() {
  return <>
    <div aria-hidden className={`${surface} grid grid-cols-2 gap-6 p-4 @min-[580px]:grid-cols-4`}>
      {[1, 2, 3, 4].map(i => <div key={i} className="grid gap-2"><div className="h-3 w-1/3 rounded bg-muted" /><div className="h-5 w-1/2 rounded bg-muted" /><div className="h-3 w-2/3 rounded bg-muted" /></div>)}
    </div>
    <div aria-hidden className={`${surface} flex h-48 items-end justify-between gap-2 p-4`}>
      {[40, 65, 50, 85, 45, 80, 55].map(height => <span key={height} style={{ height: height + "%" }} className="w-10 rounded bg-muted" />)}
    </div>
    <p role="status" className="text-xs text-muted-foreground">Loading usage history…</p>
  </>
}

export function UsageHistory({ usage, range }: { usage: UsageSource; range: Range }) {
  const { historyVersion } = useSyncExternalStore(usage.subscribe, usage.getSnapshot)
  const [showRuns, setShowRuns] = useState(false)
  const [attempt, retry] = useState(0)
  const [snapshot, setSnapshot] = useState<{ runs: UsageRun[]; now: number }>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    setError(false)
    void usage.history().then(runs => {
      if (active) setSnapshot({ runs, now: Date.now() })
    }, () => { if (active) setError(true) })
    return () => { active = false }
  }, [usage, attempt, historyVersion])

  const data = useMemo(() => snapshot && summarizeUsage(snapshot.runs, range, snapshot.now, showRuns), [snapshot, range, showRuns])
  if (error) return <div className={`${surface} flex flex-wrap items-center justify-between gap-3 p-4`} role="alert">
    Usage history couldn’t load. Check the hub connection.
    <Button variant="outline" className="focus-visible:outline-2 focus-visible:outline-ring" onClick={() => retry(attempt + 1)}>Try again</Button>
  </div>
  if (!data) return <Loading />
  if (!data.runs) return <div role="status" className={`${surface} grid justify-items-center gap-2 px-6 py-12 text-center`}>
    <p className="font-medium">No runs in the last {range === "24h" ? "24 hours" : parseInt(range) + " days"}</p>
    <p className="max-w-sm text-xs text-muted-foreground">History fills in as agents finish runs in Helios. {range !== "90d" && "Choose a longer range to see earlier runs."}</p>
  </div>
  return <>
    <p className="text-xs leading-relaxed text-muted-foreground" role="status">
      Runs Helios recorded on all computers, {day.formatRange(data.start, data.now)}. Estimates use standard short-context API prices. Your bill may differ.
      {data.measured < data.runs && ` Token counts cover ${number(data.measured)} of ${number(data.runs)} runs.`}
    </p>
    <Figures data={data} />
    <section className={`${surface} p-4`}><HistoryChart data={data} setShowRuns={setShowRuns} /></section>
    <Breakdown data={data} />
  </>
}
