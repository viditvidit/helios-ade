import type { UsageLimit } from "@helios/shared/usage"
import { groupUsage, limitsForModel, modelAccount, percentLeft, resetLabel, usageLevel, usageLevelLabel, type AccountUsage } from "@helios/shared/usageData"
import { StyleSheet, Text, View } from "react-native"
import { useConnection, useInbox, useUsage, type Model } from "@/hub"
import { AgentIcon } from "@/ui/agent-icon"
import { useTheme } from "@/ui/theme"
import { levelColor } from "./usage-ring"

const checked = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })

const messages: Record<Exclude<AccountUsage["status"], "ready">, string> = {
  checking: "Checking limits…",
  "read-error": "Couldn’t refresh this account.",
  "not-reported": "This account didn’t report a subscription limit.",
  "included-unavailable": "Cursor hasn’t reported this plan’s included allowance.",
  "usage-auth": "On your computer, open Settings → Usage and sign in with Cursor.",
  dashboard: "Update Helios on the computer that owns this account.",
  "update-required": "On your computer, update this agent in Settings → Updates.",
}

/** Every account's limits. The account behind `model` comes first, with only the limits that apply to it. */
export function UsageAccounts({ model }: { model?: Model }) {
  const theme = useTheme()
  const live = useConnection().state === "live"
  const { accounts, checkedAt, refreshing, error } = useUsage()
  const { computers } = useInbox()
  const own = modelAccount(accounts, model?.id)
  const isOwn = (account: AccountUsage) => Boolean(own) && (account.accountKey ?? account.id) === (own?.accountKey ?? own?.id)
  const rows = groupUsage(accounts ?? [])
    .flatMap(agent => agent.accounts.map(account => ({ agent, account, current: isOwn(account) })))
    .sort((a, b) => Number(b.current) - Number(a.current))
  const problem = !live ? "Connect to your computer to check usage." : error
  const status = refreshing ? "Checking…" : checkedAt ? `Checked ${checked.format(checkedAt)}` : undefined

  return (
    <View style={styles.list}>
      {rows.map(({ agent, account, current }) => {
        const limits = current ? limitsForModel(account, model?.name) : account.limits
        const grouped = new Set(limits.map(limit => limit.group)).size > 1
        // The hub calls itself "This computer", which would mean the phone here.
        const owners = [...account.devices].map(([id, device]) => computers.find(computer => computer.id === id)?.name ?? device.computer).join(", ")
        const detail = [account.name !== agent.name && account.name, owners].filter(Boolean).join(" · ")
        return (
          <View key={account.id} style={styles.account}>
            <View style={styles.header}>
              <AgentIcon agent={agent.id} size={22} />
              <View style={styles.names}>
                <Text accessibilityRole="header" style={[styles.agent, { color: theme.foreground }]}>{agent.name}</Text>
                {Boolean(detail) && <Text numberOfLines={1} style={[styles.small, { color: theme.muted }]}>{detail}</Text>}
              </View>
              {current && <Text style={[styles.small, { color: theme.muted }]}>This chat</Text>}
            </View>
            {limits.map(limit => <Limit key={limit.id} limit={limit} resetDate={account.resetDate} grouped={grouped} />)}
            {account.details?.map(({ label, value }) => (
              <View key={label} accessible style={styles.line}>
                <Text style={[styles.label, { color: theme.muted }]}>{label}</Text>
                <Text style={[styles.value, { color: theme.foreground }]}>{value}</Text>
              </View>
            ))}
            {account.status !== "ready" && (
              <Text style={[styles.small, { color: theme.muted }]}>
                {account.status === "read-error" && account.checkedAt
                  ? `Couldn’t refresh. Last reading ${checked.format(account.checkedAt)}.`
                  : messages[account.status]}
              </Text>
            )}
          </View>
        )
      })}
      {!rows.length && !refreshing && !problem && (
        <Text style={[styles.empty, { color: theme.muted }]}>No signed-in accounts report usage.</Text>
      )}
      {Boolean(problem) && <Text accessibilityRole="alert" style={[styles.note, { color: theme.attention }]}>{problem}</Text>}
      {Boolean(status) && <Text style={[styles.note, { color: theme.muted }]}>{status}</Text>}
    </View>
  )
}

function Limit({ limit, resetDate, grouped }: { limit: UsageLimit; resetDate?: string; grouped: boolean }) {
  const theme = useTheme()
  const level = usageLevel(limit.remaining)
  const left = percentLeft(limit.remaining)
  const title = grouped && limit.group ? `${limit.group} · ${limit.label}` : limit.label
  const reset = resetLabel(limit.resetsAt, resetDate)
  const warning = usageLevelLabel[level]
  const color = theme[levelColor[level]]
  return (
    <View accessible accessibilityLabel={[title, `${left}% left`, warning, reset].filter(Boolean).join(", ")} style={styles.limit}>
      <View style={styles.line}>
        <Text numberOfLines={1} style={[styles.label, { color: theme.foreground }]}>{title}</Text>
        <Text style={[styles.value, { color: level === "ok" ? theme.foreground : color }]}>{left}% left</Text>
      </View>
      <View style={[styles.track, { backgroundColor: theme.border }]}>
        <View style={[styles.fill, { width: `${left}%`, backgroundColor: level === "ok" ? theme.mark : color }]} />
      </View>
      {Boolean(reset || warning) && (
        <View style={styles.line}>
          <Text style={[styles.small, styles.grow, { color: theme.muted }]}>{reset}</Text>
          {warning && <Text style={[styles.small, { color }]}>{warning}</Text>}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: 30, paddingHorizontal: 22, paddingTop: 8, paddingBottom: 12 },
  account: { gap: 14 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  names: { flex: 1, minWidth: 0 },
  agent: { fontSize: 17, lineHeight: 23, fontWeight: "600" },
  limit: { gap: 6 },
  line: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  label: { flex: 1, fontSize: 15, lineHeight: 21 },
  value: { fontSize: 15, lineHeight: 21, fontWeight: "500", fontVariant: ["tabular-nums"] },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  small: { fontSize: 13, lineHeight: 18 },
  grow: { flex: 1 },
  note: { fontSize: 13, lineHeight: 18, textAlign: "center" },
  empty: { fontSize: 16, textAlign: "center", paddingVertical: 48 },
})
