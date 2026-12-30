import { useState, useSyncExternalStore } from "react"
import { ReloadIcon } from "@hugeicons/core-free-icons"
import { Popover, Tooltip } from "radix-ui"
import { AgentIcon } from "@/components/AgentIcon"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { usePreference } from "@/shared/PreferencesProvider"
import type { UsageAccount, UsageLimit, UsageSource } from "@/shared/usage"
import { groupUsage, limitsForModel, resetLabel, shortLimitLabel, usageLevel, usageLevelLabel, usageTone, type UsageLevel } from "./usageData"
import { useVisibleUsage } from "./useVisibleUsage"

const radius = 7, circumference = 2 * Math.PI * radius
const barTone = { ok: "bg-(--syntax-name)", warning: "bg-(--attention)", low: "bg-destructive" }
const levelRank: Record<UsageLevel, number> = { ok: 0, warning: 1, low: 2 }
const checked = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

// ponytail: container breakpoints match 1, 2, or 3+ compact windows so narrow docks fall back to the ring via CSS without ResizeObserver
const inlineFits = [
  { text: "hidden @min-[22rem]/dock:inline-flex", ring: "grid @min-[22rem]/dock:hidden", button: "@min-[22rem]/dock:w-auto @min-[22rem]/dock:px-2" },
  { text: "hidden @min-[27rem]/dock:inline-flex", ring: "grid @min-[27rem]/dock:hidden", button: "@min-[27rem]/dock:w-auto @min-[27rem]/dock:px-2" },
  { text: "hidden @min-[34rem]/dock:inline-flex", ring: "grid @min-[34rem]/dock:hidden", button: "@min-[34rem]/dock:w-auto @min-[34rem]/dock:px-2" },
] as const

function percentLeft(remaining: number) {
  return Math.max(0, Math.min(100, Math.round(remaining)))
}

function limitSummary(limit: UsageLimit, resetDate: string | undefined, thresholds: { warning: number; low: number }) {
  const level = usageLevel(limit.remaining, thresholds)
  const status = usageLevelLabel[level]
  const reset = resetLabel(limit.resetsAt, resetDate)
  return [`${limit.label} ${percentLeft(limit.remaining)}%`, status, reset].filter(Boolean).join(", ")
}

export function Ring({ remaining, className }: { remaining: number; className: string }) {
  const left = Math.max(0, Math.min(100, remaining))
  return <svg aria-hidden="true" viewBox="0 0 18 18" className={`size-[18px] -rotate-90 ${className}`} fill="none" strokeWidth="2.25">
    <circle cx="9" cy="9" r={radius} stroke="currentColor" opacity=".22" />
    <circle cx="9" cy="9" r={radius} stroke="currentColor" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - left / 100)} className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none" />
  </svg>
}

function LimitRow({ limit, resetDate, small, thresholds, showGroup }: {
  limit: UsageLimit; resetDate?: string; small?: boolean; thresholds: { warning: number; low: number }; showGroup?: boolean
}) {
  const reset = resetLabel(limit.resetsAt, resetDate)
  const level = usageLevel(limit.remaining, thresholds)
  const status = usageLevelLabel[level]
  const left = percentLeft(limit.remaining)
  const title = showGroup && limit.group ? `${limit.group} · ${limit.label}` : limit.label
  return <div className="grid gap-1">
    <div className={`flex items-baseline justify-between gap-3 ${small ? "text-[12px]" : "text-[13px]"}`}>
      <span className="min-w-0 truncate">{title}</span>
      <span className={`shrink-0 font-medium tabular-nums ${level === "ok" ? "" : usageTone[level]}`}>{left}%</span>
    </div>
    <div role="img" aria-label={[`${left}%`, status].filter(Boolean).join(", ")} className="h-[3px] overflow-hidden rounded-full bg-muted">
      <div className={`h-full rounded-full ${barTone[level]}`} style={{ width: `${Math.max(0, Math.min(100, limit.remaining))}%` }} />
    </div>
    {(reset || status) && <div className="flex items-baseline justify-between gap-2 text-[11px]">
      <span className="min-w-0 truncate text-muted-foreground">{reset ?? ""}</span>
      {status && <span className={`shrink-0 font-medium ${usageTone[level]}`}>{status}</span>}
    </div>}
  </div>
}

function selectedAccount(accounts: UsageAccount[] | undefined, id: string | undefined) {
  const own = accounts?.find(account => account.id === id)
  const same = own?.accountKey ? accounts!.filter(account => account.accountKey === own.accountKey) : own ? [own] : []
  return same.filter(account => account.limits.length).sort((a, b) => (b.checkedAt ?? 0) - (a.checkedAt ?? 0))[0]
}

/** Composer usage indicator for the selected model's limits (ring, labeled percentages, or hidden). Hover for that model's limits; click for every account. */
export function UsageRing({ usage, modelId, modelName, openUsageSettings }: { usage?: UsageSource; modelId?: string; modelName?: string; openUsageSettings?: () => void }) {
  const [open, setOpen] = useState(false)
  const usageDisplay = usePreference(state => state.preferences.usageDisplay)
  const usageWarnAt = usePreference(state => state.preferences.usageWarnAt)
  const usageLowAt = usePreference(state => state.preferences.usageLowAt)
  const display = usageDisplay === "percentages" || usageDisplay === "off" ? usageDisplay : "ring"
  const thresholds = { warning: usageWarnAt, low: usageLowAt }
  const snapshot = useSyncExternalStore(
    display === "off" ? noSubscribe : (usage?.subscribe ?? noSubscribe),
    display === "off" ? noSnapshot : (usage?.getSnapshot ?? noSnapshot),
  )
  useVisibleUsage(usage, display !== "off" && open, snapshot)
  if (display === "off") return null
  const account = selectedAccount(snapshot?.accounts, modelId?.includes("/") ? modelId.split("/", 1)[0] : undefined)
  if (!usage || !account) return null
  const limits = limitsForModel(account, modelName)
  const tightest = limits.reduce((least, limit) => limit.remaining < least.remaining ? limit : least)
  const level = usageLevel(tightest.remaining, thresholds)
  const multiGroup = new Set(limits.map(limit => limit.group)).size > 1
  const shown = limits.slice(0, 3)
  const hidden = limits.slice(3)
  const hiddenLevel = hidden.reduce<UsageLevel>((worst, limit) => {
    const next = usageLevel(limit.remaining, thresholds)
    return levelRank[next] > levelRank[worst] ? next : worst
  }, "ok")
  const shownChars = shown.reduce((sum, limit) => sum + shortLimitLabel(limit.label).length + 4, 0) + (hidden.length ? 3 : 0)
  const fit = inlineFits[Math.min(2, Math.max(shown.length - 1 + (hidden.length ? 1 : 0), shownChars > 18 ? 2 : shownChars > 10 ? 1 : 0))]
  const triggerLabel = [
    display === "percentages"
      ? `Usage: ${limits.map(limit => limitSummary(limit, account.resetDate, thresholds)).join("; ")}`
      : `Usage: ${limitSummary(tightest, account.resetDate, thresholds)}`,
    account.status === "read-error" && "Couldn’t refresh, showing last reading",
  ].filter(Boolean).join(". ")
  const groups = groupUsage(snapshot?.accounts ?? []).map(agent => ({ ...agent, accounts: agent.accounts.filter(item => item.limits.length) })).filter(agent => agent.accounts.length)
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root open={open ? false : undefined}>
        <Tooltip.Trigger asChild>
          <Popover.Trigger asChild>
            {display === "percentages"
              ? <button type="button" aria-label={triggerLabel}
                  className={`inline-flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-full text-[12px] leading-none whitespace-nowrap tabular-nums transition-colors hover:bg-muted aria-expanded:bg-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${fit.button}`}>
                  <span aria-hidden="true" className={`${fit.text} items-baseline gap-1.5`}>
                    {shown.map((limit, index) => {
                      const itemLevel = usageLevel(limit.remaining, thresholds)
                      return <span key={limit.id} className="inline-flex items-baseline gap-1.5">
                        {index > 0 && <span className="text-muted-foreground/45">·</span>}
                        <span className={`inline-flex items-baseline gap-1 ${usageTone[itemLevel]}`}>
                          <span className="max-w-[10ch] truncate">{shortLimitLabel(limit.label)}</span>
                          <span className="font-medium">{percentLeft(limit.remaining)}%</span>
                        </span>
                      </span>
                    })}
                  <span className="text-muted-foreground"></span>
                    {hidden.length > 0 && <span className={`inline-flex items-baseline gap-1.5 ${usageTone[hiddenLevel]}`}>
                      <span className="text-muted-foreground/45">·</span>
                      <span>+{hidden.length}</span>
                    </span>}
                  </span>
                  <span aria-hidden="true" className={`${fit.ring} place-items-center ${usageTone[level]}`}>
                    <Ring remaining={tightest.remaining} className="" />
                  </span>
                </button>
              : <button type="button" aria-label={triggerLabel}
                  className={`grid size-6 shrink-0 cursor-pointer place-items-center rounded-full hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${usageTone[level]}`}>
                  <Ring remaining={tightest.remaining} className="" />
                </button>}
          </Popover.Trigger>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content side="top" align="end" sideOffset={6} className="z-50 grid w-72 gap-2.5 rounded-lg border bg-popover px-3 py-2.5 text-popover-foreground shadow-md">
            {limits.map(limit => <LimitRow key={limit.id} limit={limit} resetDate={account.resetDate} small thresholds={thresholds} showGroup={multiGroup} />)}
            {account.status === "read-error" && <p className="text-[11px] text-muted-foreground">Couldn’t refresh — showing last reading.</p>}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
    <Popover.Portal>
      <Popover.Content side="top" align="end" sideOffset={6} aria-label="Usage" className="z-50 w-72 rounded-xl border bg-popover p-3 text-popover-foreground shadow-md">
        <div className="grid max-h-[min(24rem,var(--radix-popover-content-available-height))] gap-3 overflow-y-auto overscroll-contain">
          {groups.map(agent => agent.accounts.map(item => {
            const itemLimits = limitsForModel(item, item.id === account.id ? modelName : undefined)
            const itemMultiGroup = new Set(itemLimits.map(limit => limit.group)).size > 1
            return <section key={item.id} className="grid gap-2" aria-label={item.name}>
              <h4 className="flex items-center gap-1.5 text-[12px] font-medium"><AgentIcon agent={agent.id} compact size={14} /><span className="truncate">{item.name}</span>
                {item.id === account.id && <span className="ms-auto text-[11px] font-normal text-muted-foreground">Selected</span>}</h4>
              {itemLimits.map(limit => <LimitRow key={limit.id} limit={limit} resetDate={item.resetDate} small thresholds={thresholds} showGroup={itemMultiGroup} />)}
              {item.status === "read-error" && <p className="text-[11px] text-muted-foreground">Couldn’t refresh — showing last reading.</p>}
            </section>
          }))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2 text-[11px] text-muted-foreground">
          <span>{snapshot?.refreshing ? "Checking…" : snapshot?.checkedAt ? `Checked ${checked.format(snapshot.checkedAt)}` : ""}</span>
          <span className="flex items-center gap-1">
            {openUsageSettings && <button type="button" className="cursor-pointer rounded px-1 py-0.5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => { setOpen(false); openUsageSettings() }}>Usage settings</button>}
            <IconButton label="Refresh usage" title="Refresh usage" variant="ghost" className="size-6" disabled={snapshot?.refreshing} onClick={usage.refresh}><Icon icon={ReloadIcon} size={13} className={snapshot?.refreshing ? "motion-safe:animate-spin" : undefined} /></IconButton>
          </span>
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
}

const noSubscribe = () => () => {}
const noSnapshot = () => undefined
