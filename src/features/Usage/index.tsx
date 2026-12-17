import { useState, useSyncExternalStore, type ReactNode } from "react"
import { ReloadIcon } from "@hugeicons/core-free-icons"
import { Tooltip } from "radix-ui"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { IconButton } from "@/components/IconButton"
import { Badge } from "@/components/ui/badge"
import { Icon } from "@/components/ui/icon"
import type { UsageAccount, UsageLimit, UsageSource } from "@/shared/usage"
import { CursorUsageSignIn } from "./CursorUsageSignIn"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { UsageHistory } from "./UsageHistory"
import { ranges, type Range } from "./historyData"
import { UsageChart } from "./UsageChart"
import { groupUsage, type AccountUsage, type AgentUsage } from "./usageData"
import { useVisibleUsage } from "./useVisibleUsage"

const checkTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

const accountMessages: Record<Exclude<AccountUsage["status"], "ready">, string> = {
  "included-unavailable": "Cursor hasn’t reported usage for this plan’s included allowance.",
  "usage-auth": "Sign in with the same Cursor account to authorize a user key for reading subscription usage.",
  checking: "Checking limits…",
  dashboard: "Update the owning Helios runtime to read Cursor usage here.",
  "read-error": "Couldn’t refresh Cursor usage.",
  "not-reported": "This account didn’t report a subscription limit.",
  "update-required": "Update Antigravity in Settings → Agents to read its quota here.",
}

function DeviceCount({ devices }: { devices: AccountUsage["devices"] }) {
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>
      <Badge className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" tabIndex={0} role="img" aria-label={devices.size === 1 ? "1 device" : `${devices.size} devices`}>
        <DeviceIcon />{devices.size}
      </Badge>
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content className="z-50 max-w-[min(18rem,var(--radix-tooltip-content-available-width))] rounded-lg border bg-popover px-2.5 py-1.5 text-xs wrap-anywhere text-popover-foreground" align="end" sideOffset={6} aria-label={[...devices.values()].join(", ")}>
        <ul className="space-y-1">{[...devices].map(([id, name]) => <li key={id}>{name}</li>)}</ul>
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
}

function AccountLimits({ account, usage }: { account: AccountUsage; usage: UsageSource }) {
  const details = account.provider === "cursor" ? account.details?.filter(detail => detail.label !== "Plan") : account.details
  const groups = new Map<string | undefined, UsageLimit[]>()
  for (const limit of account.limits) {
    const group = groups.get(limit.group) ?? []
    group.push(limit)
    groups.set(limit.group, group)
  }
  return <section className="mt-3.5 grid gap-3 border-t pt-3.5" aria-label={account.name}>
    <div className="flex items-center justify-between gap-3">
      <h4 className="font-medium">{account.name}</h4>
      <DeviceCount devices={account.devices} />
    </div>
    {[...groups.entries()].map(([group, limits]) => <div className="grid gap-3" key={group ?? ""}>
      {group && <h5 className="text-xs font-medium text-muted-foreground">{group}</h5>}
      {limits.map(limit => <UsageChart key={limit.id} limit={limit} resetDate={account.resetDate} />)}
    </div>)}
    {details?.length ? <dl className="grid gap-2 text-[13px]">
      {details.map(({ label, value }) => <div className="flex justify-between gap-3" key={label}>
        <dt>{label}</dt><dd className="text-end tabular-nums">{value}</dd>
      </div>)}
      {!account.limits.length && account.resetDate && <div className="flex justify-between gap-3"><dt>Resets</dt><dd>{account.resetDate}</dd></div>}
    </dl> : null}
    {account.status !== "ready" && <p className="text-xs text-muted-foreground" role="status">
      {account.provider === "claude" && account.status === "update-required" ? "Install the Claude Code ACP adapter in Settings → Updates to read its limits here." : accountMessages[account.status]} {account.status === "read-error" && account.checkedAt && `Last successful reading ${checkTime.format(account.checkedAt)}.`}
    </p>}
    {account.status === "usage-auth" && <CursorUsageSignIn id={account.id} usage={usage} />}
  </section>
}

function AgentLimits({ agent, usage }: { agent: AgentUsage; usage: UsageSource }) {
  return <section className="@container min-w-0 wrap-anywhere p-4 rounded-lg border bg-(--settings-surface)" aria-label={agent.name}>
    <h3 className="flex items-center gap-2 text-base font-semibold"><AgentIcon agent={agent.id} compact size={20} />{agent.name}</h3>
    {agent.accounts.map(account => <AccountLimits key={account.accountKey ?? account.id} account={account} usage={usage} />)}
  </section>
}

function UsageComparison({ accounts, usage }: { accounts: UsageAccount[]; usage: UsageSource }) {
  const groups = groupUsage(accounts)
  if (!groups.length) return null

  return <Tooltip.Provider delayDuration={250}>
    <div className="grid gap-4">
      {groups.map(agent => <AgentLimits key={agent.id} agent={agent} usage={usage} />)}
    </div>
  </Tooltip.Provider>
}

function UsageContent({ usage }: { usage: UsageSource }) {
  const snapshot = useSyncExternalStore(usage.subscribe, usage.getSnapshot)
  useVisibleUsage(usage, true, snapshot)
  const { accounts, checkedAt, error, refreshing } = snapshot
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] text-muted-foreground" role="status">{refreshing ? "Checking provider limits…" : checkedAt
        ? <>Last checked <time dateTime={new Date(checkedAt).toISOString()}>{checkTime.format(checkedAt)}</time></>
        : error ? "" : "Preparing usage…"}</span>
      <IconButton className="ms-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" variant="outline" label="Refresh usage" title="Refresh usage" onClick={usage.refresh} disabled={refreshing}>
        <Icon icon={ReloadIcon} className={refreshing ? "motion-safe:animate-spin" : undefined} />
      </IconButton>
    </div>
    {error && <div role="alert" className="min-w-0 wrap-anywhere p-4 rounded-lg border bg-(--settings-surface)">
      <p>Usage couldn’t load. Select the refresh icon to try again.</p><p className="text-muted-foreground">{error}</p>
    </div>}
    {accounts && <UsageComparison accounts={accounts} usage={usage} />}
  </>
}

export { UsageRing } from "./UsageRing"
export { groupUsage, resetLabel, usageLevel } from "./usageData"

export function UsagePage({ usage, children, view, setView }: {
  usage?: UsageSource; children: ReactNode; view: string; setView: (view: string) => void
}) {
  const [range, setRange] = useState<Range>("7d")
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
  return <Tabs dir={document.dir === "rtl" ? "rtl" : "ltr"} value={view} onValueChange={setView} className="@container gap-[18px]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <TabsList aria-label="Usage view">
        <TabsTrigger value="limits" className={focus}>Limits</TabsTrigger>
        <TabsTrigger value="history" className={focus}><span id="usage-history">History</span></TabsTrigger>
      </TabsList>
      {view === "history" && <div role="group" aria-label="History range" className="flex flex-wrap gap-1">
        {ranges.map(option => <Button key={option} type="button" variant="ghost" size="sm" aria-pressed={range === option}
          className={`${focus} h-[30px] text-[13px] text-muted-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground`}
          onClick={() => setRange(option)}>{option}</Button>)}
      </div>}
    </div>
    <TabsContent value="limits" tabIndex={-1} className="flex flex-col gap-[18px]">
      {usage ? <UsageContent usage={usage} /> : <p>Usage appears once the Helios hub is connected.</p>}
      {children}
    </TabsContent>
    <TabsContent value="history" tabIndex={-1} className="flex flex-col gap-5 tabular-nums">
      {usage ? <UsageHistory usage={usage} range={range} /> : <p>History appears once the Helios hub is connected.</p>}
    </TabsContent>
  </Tabs>
}
export { Ring } from "./UsageRing"
export { usageTone } from "./usageData"
