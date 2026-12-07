import { useState, useSyncExternalStore } from "react"
import { ReloadIcon } from "@hugeicons/core-free-icons"
import { Popover, Tooltip } from "radix-ui"
import { AgentIcon } from "@/components/AgentIcon"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { usePreferences } from "@/shared/PreferencesProvider"
import type { UsageAccount, UsageLimit, UsageSource } from "@/shared/usage"
import { groupUsage, limitsForModel, resetLabel, usageLevel, usageTone } from "./usageData"
import { useVisibleUsage } from "./useVisibleUsage"

const radius = 7, circumference = 2 * Math.PI * radius
const barTone = { ok: "bg-(--syntax-name)", warning: "bg-amber-600 dark:bg-amber-500", low: "bg-destructive" }
const checked = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

function Ring({ remaining, className }: { remaining: number; className: string }) {
  const left = Math.max(0, Math.min(100, remaining))
  return <svg aria-hidden="true" viewBox="0 0 18 18" className={`size-[18px] -rotate-90 ${className}`} fill="none" strokeWidth="2.25">
    <circle cx="9" cy="9" r={radius} stroke="currentColor" opacity=".22" />
    <circle cx="9" cy="9" r={radius} stroke="currentColor" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - left / 100)} className="transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none" />
  </svg>
}

function LimitRow({ limit, resetDate, small, thresholds }: { limit: UsageLimit; resetDate?: string; small?: boolean; thresholds: { warning: number; low: number } }) {
  const reset = resetLabel(limit.resetsAt, resetDate)
  const level = usageLevel(limit.remaining, thresholds)
  return <div className="grid gap-1.5">
    <div className={`flex items-baseline justify-between gap-3 ${small ? "text-[12px]" : "text-[13px]"}`}>
      <span className="min-w-0 truncate">{limit.label}</span>
      <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
        {reset && <span className="text-[11px] text-muted-foreground">{reset}</span>}
        <span className="font-medium">{Math.round(limit.remaining)}%</span>
      </span>
    </div>
    <div role="img" aria-label={`${Math.round(limit.remaining)}% left`} className="h-[3px] overflow-hidden rounded-full bg-muted">
      <div className={`h-full rounded-full ${barTone[level]}`} style={{ width: `${Math.max(0, Math.min(100, limit.remaining))}%` }} />
    </div>
  </div>
}

function selectedAccount(accounts: UsageAccount[] | undefined, id: string | undefined) {
  const own = accounts?.find(account => account.id === id)
  const same = own?.accountKey ? accounts!.filter(account => account.accountKey === own.accountKey) : own ? [own] : []
  return same.filter(account => account.limits.length).sort((a, b) => (b.checkedAt ?? 0) - (a.checkedAt ?? 0))[0]
}

/** A small ring for the selected model's tightest limit. Hover for that model's limits; click for every account. */
export function UsageRing({ usage, modelId, modelName, openUsageSettings }: { usage?: UsageSource; modelId?: string; modelName?: string; openUsageSettings?: () => void }) {
  const [open, setOpen] = useState(false)
  const { preferences } = usePreferences()
  const thresholds = { warning: preferences.usageWarnAt, low: preferences.usageLowAt }
  const snapshot = useSyncExternalStore(usage?.subscribe ?? noSubscribe, usage?.getSnapshot ?? noSnapshot)
  useVisibleUsage(usage, open, snapshot)
  const account = selectedAccount(snapshot?.accounts, modelId?.includes("/") ? modelId.split("/", 1)[0] : undefined)
  if (!usage || !account) return null
  const limits = limitsForModel(account, modelName)
  const tightest = limits.reduce((least, limit) => limit.remaining < least.remaining ? limit : least)
  const level = usageLevel(tightest.remaining, thresholds)
  const groups = groupUsage(snapshot?.accounts ?? []).map(agent => ({ ...agent, accounts: agent.accounts.filter(item => item.limits.length) })).filter(agent => agent.accounts.length)
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root open={open ? false : undefined}>
        <Tooltip.Trigger asChild>
          <Popover.Trigger asChild>
            <button type="button" aria-label={`Usage: ${Math.round(tightest.remaining)}% of the ${tightest.label.toLowerCase()} left`}
              className={`grid size-6 shrink-0 cursor-pointer place-items-center rounded-full hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${usageTone[level]}`}>
              <Ring remaining={tightest.remaining} className="" />
            </button>
          </Popover.Trigger>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content side="top" align="end" sideOffset={6} className="z-50 grid w-72 gap-2.5 rounded-lg border bg-popover px-3 py-2.5 text-popover-foreground shadow-md">
            {limits.map(limit => <LimitRow key={limit.id} limit={limit} resetDate={account.resetDate} small thresholds={thresholds} />)}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
    <Popover.Portal>
      <Popover.Content side="top" align="end" sideOffset={6} aria-label="Usage" className="z-50 w-72 rounded-xl border bg-popover p-3 text-popover-foreground shadow-md">
        <div className="grid max-h-[min(24rem,var(--radix-popover-content-available-height))] gap-3 overflow-y-auto">
          {groups.map(agent => agent.accounts.map(item => <section key={item.id} className="grid gap-2" aria-label={item.name}>
            <h4 className="flex items-center gap-1.5 text-[12px] font-medium"><AgentIcon agent={agent.id} compact size={14} /><span className="truncate">{item.name}</span>
              {item.id === account.id && <span className="ms-auto text-[11px] font-normal text-muted-foreground">Selected</span>}</h4>
            {limitsForModel(item, item.id === account.id ? modelName : undefined).map(limit => <LimitRow key={limit.id} limit={limit} resetDate={item.resetDate} small thresholds={thresholds} />)}
          </section>))}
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
