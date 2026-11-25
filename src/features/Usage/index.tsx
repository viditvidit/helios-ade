import { useState, useSyncExternalStore, type MouseEvent } from "react"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { ReloadIcon } from "@hugeicons/core-free-icons"
import { Tooltip } from "radix-ui"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { IconButton } from "@/components/IconButton"
import { Badge } from "@/components/ui/badge"
import { Icon } from "@/components/ui/icon"
import type { UsageAccount, UsageLimit, UsageSource } from "@/shared/usage"
import { UsageChart } from "./UsageChart"
import { groupUsage, type AccountUsage, type AgentUsage } from "./usageData"

const checkTime = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

const accountMessages: Record<Exclude<AccountUsage["status"], "ready">, string> = {
  checking: "Checking limits…",
  dashboard: "View your plan balance in Cursor’s Plan & Usage settings.",
  "not-reported": "This account didn’t report a subscription limit.",
  "update-required": "Update Antigravity in Settings → Agents to read its quota here.",
}

function CursorDashboard() {
  const [error, setError] = useState(false)
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (!isTauri() || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    setError(false)
    void invoke("open_external_url", { url: event.currentTarget.href }).catch(() => setError(true))
  }
  return <>
    <a className="text-(--syntax-name) underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" href="https://grok.com/dashboard" target="_blank" rel="noreferrer" onClick={open}>Open weekly usage</a>
    <a className="text-(--syntax-name) underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" href="https://cursor.com/dashboard" target="_blank" rel="noreferrer" onClick={open}>Cursor dashboard</a>
    {error && <p role="alert">Couldn’t open the dashboard. Open Plan &amp; Usage in Cursor.</p>}
  </>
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

function AccountLimits({ account }: { account: AccountUsage }) {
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
    {account.status === "ready"
      ? [...groups.entries()].map(([group, limits]) => <div className="grid gap-3" key={group ?? ""}>
        {group && <h5 className="text-xs font-medium text-muted-foreground">{group}</h5>}
        {limits.map(limit => <UsageChart key={limit.id} limit={limit} />)}
      </div>)
      : <div className="text-xs text-muted-foreground">
        <p>{accountMessages[account.status]}</p>
        {account.status === "dashboard" && <div className="mt-[5px] flex flex-wrap gap-x-3 gap-y-1"><CursorDashboard /></div>}
      </div>}
  </section>
}

function AgentLimits({ agent }: { agent: AgentUsage }) {
  return <section className="@container min-w-0 wrap-anywhere p-4 rounded-lg border bg-(--settings-surface)" aria-label={agent.name}>
    <h3 className="flex items-center gap-2 text-base font-semibold"><AgentIcon agent={agent.id} compact size={20} />{agent.name}</h3>
    {agent.accounts.map(account => <AccountLimits key={account.accountKey ?? account.id} account={account} />)}
  </section>
}

function UsageComparison({ accounts }: { accounts: UsageAccount[] }) {
  const groups = groupUsage(accounts)
  if (!groups.length) return null

  return <Tooltip.Provider delayDuration={250}>
    <div className="grid gap-4">
      {groups.map(agent => <AgentLimits key={agent.id} agent={agent} />)}
    </div>
  </Tooltip.Provider>
}

function UsageContent({ usage }: { usage: UsageSource }) {
  const { accounts, checkedAt, error, refreshing } = useSyncExternalStore(usage.subscribe, usage.getSnapshot)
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
    {accounts && <UsageComparison accounts={accounts} />}
  </>
}

export function UsagePage({ usage }: { usage?: UsageSource }) {
  return usage ? <UsageContent usage={usage} /> : <p className="min-w-0 wrap-anywhere p-4 rounded-lg border bg-(--settings-surface)">Connect to the Helios hub in Settings → Connections to view usage.</p>
}
