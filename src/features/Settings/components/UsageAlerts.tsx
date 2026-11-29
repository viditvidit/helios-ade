import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { usePreferences } from "@/shared/PreferencesProvider"
import { SettingRow } from "./SettingRow"

function PercentSelect({ id, value, options, onChange }: { id: string; value: number; options: number[]; onChange: (value: number) => void }) {
  return <Select value={String(value)} onValueChange={next => onChange(Number(next))}>
    <SelectTrigger id={id}><SelectValue /></SelectTrigger>
    <SelectContent position="popper"><SelectGroup>{options.map(option => <SelectItem key={option} value={String(option)}>{option}% left</SelectItem>)}</SelectGroup></SelectContent>
  </Select>
}

const warnings = [50, 40, 30, 25, 20], lows = [20, 15, 10, 5]

/** Thresholds for the usage ring colors and the low-usage notices. */
export function UsageAlerts() {
  const { preferences, update } = usePreferences()
  const { usageAlerts, usageWarnAt, usageLowAt } = preferences
  return <section className="flex flex-col gap-3" aria-labelledby="settings-usage-alerts">
    <h3 id="settings-usage-alerts" className="font-medium">Usage alerts</h3>
    <div className="rounded-lg border bg-(--settings-surface)">
      <SettingRow id="usage-alerts" title="Low-usage notices" description="Show a notice once per limit window when an account runs low. The usage ring uses the same thresholds.">
        <Switch id="usage-alerts" checked={usageAlerts} onCheckedChange={enabled => update({ usageAlerts: enabled })} />
      </SettingRow>
      <SettingRow id="usage-warn-at" title="Warning at" description="Amber ring and a notice that closes by itself.">
        <PercentSelect id="usage-warn-at" value={usageWarnAt} options={warnings.filter(option => option > usageLowAt)} onChange={usageWarnAt => update({ usageWarnAt })} />
      </SettingRow>
      <SettingRow id="usage-low-at" title="Low at" description="Red ring and a notice that stays until you dismiss it.">
        <PercentSelect id="usage-low-at" value={usageLowAt} options={lows.filter(option => option < usageWarnAt)} onChange={usageLowAt => update({ usageLowAt })} />
      </SettingRow>
    </div>
  </section>
}
