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
import "./usage.css"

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
    <a className="usage-dashboard-link" href="https://grok.com/dashboard" target="_blank" rel="noreferrer" onClick={open}>Open weekly usage</a>
    <a className="usage-dashboard-link" href="https://cursor.com/dashboard" target="_blank" rel="noreferrer" onClick={open}>Cursor dashboard</a>
    {error && <p role="alert">Couldn’t open the dashboard. Open Plan &amp; Usage in Cursor.</p>}
  </>
}

function DeviceCount({ devices }: { devices: AccountUsage["devices"] }) {
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>
      <Badge className="usage-device-count" tabIndex={0} role="img" aria-label={devices.size === 1 ? "1 device" : `${devices.size} devices`}>
        <DeviceIcon />{devices.size}
      </Badge>
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content className="usage-device-tooltip" align="end" sideOffset={6} aria-label={[...devices.values()].join(", ")}>
        <ul>{[...devices].map(([id, name]) => <li key={id}>{name}</li>)}</ul>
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
  return <section className="usage-account" aria-label={account.name}>
    <div className="usage-account-heading">
      <h4>{account.name}</h4>
      <DeviceCount devices={account.devices} />
    </div>
    {account.status === "ready"
      ? [...groups.entries()].map(([group, limits]) => <div className="usage-limit-group" key={group ?? ""}>
        {group && <h5>{group}</h5>}
        {limits.map(limit => <UsageChart key={limit.id} limit={limit} />)}
      </div>)
      : <div className="usage-account-message">
        <p>{accountMessages[account.status]}</p>
        {account.status === "dashboard" && <div className="usage-dashboard-links"><CursorDashboard /></div>}
      </div>}
  </section>
}

function AgentLimits({ agent }: { agent: AgentUsage }) {
  return <section className="usage-agent settings-card" aria-label={agent.name}>
    <h3><AgentIcon agent={agent.id} compact size={20} />{agent.name}</h3>
    {agent.accounts.map(account => <AccountLimits key={account.accountKey ?? account.id} account={account} />)}
  </section>
}

function UsageComparison({ accounts }: { accounts: UsageAccount[] }) {
  const groups = groupUsage(accounts)
  if (!groups.length) return null

  return <Tooltip.Provider delayDuration={250}>
    <div className="usage-cards">
      {groups.map(agent => <AgentLimits key={agent.id} agent={agent} />)}
    </div>
  </Tooltip.Provider>
}

function UsageContent({ usage }: { usage: UsageSource }) {
  const { accounts, checkedAt, error, refreshing } = useSyncExternalStore(usage.subscribe, usage.getSnapshot)
  return <>
    <div className="usage-toolbar">
      <span role="status">{refreshing ? "Checking provider limits…" : checkedAt
        ? <>Last checked <time dateTime={new Date(checkedAt).toISOString()}>{checkTime.format(checkedAt)}</time></>
        : error ? "" : "Preparing usage…"}</span>
      <IconButton variant="outline" label="Refresh usage" title="Refresh usage" onClick={usage.refresh} disabled={refreshing}>
        <Icon icon={ReloadIcon} className={refreshing ? "motion-safe:animate-spin" : undefined} />
      </IconButton>
    </div>
    {error && <div role="alert" className="usage-empty settings-card">
      <p>Usage couldn’t load. Select the refresh icon to try again.</p><p className="text-muted-foreground">{error}</p>
    </div>}
    {accounts && <UsageComparison accounts={accounts} />}
  </>
}

export function UsagePage({ usage }: { usage?: UsageSource }) {
  return usage ? <UsageContent usage={usage} /> : <p className="usage-empty settings-card">Connect to the Helios hub in Settings → Connections to view usage.</p>
}
