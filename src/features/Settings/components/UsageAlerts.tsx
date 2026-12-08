import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { usePreferences, type Preferences } from "@/shared/PreferencesProvider"
import { SettingRow } from "./SettingRow"

function PercentSelect({ id, value, options, onChange }: { id: string; value: number; options: number[]; onChange: (value: number) => void }) {
  return <Select value={String(value)} onValueChange={next => onChange(Number(next))}>
    <SelectTrigger id={id}><SelectValue /></SelectTrigger>
    <SelectContent position="popper"><SelectGroup>{options.map(option => <SelectItem key={option} value={String(option)}>{option}% left</SelectItem>)}</SelectGroup></SelectContent>
  </Select>
}

const warnings = [50, 40, 30, 25, 20], lows = [20, 15, 10, 5]
const displayOptions: ReadonlyArray<readonly [Preferences["usageDisplay"], string]> = [
  ["ring", "Ring"],
  ["percentages", "Percentages"],
  ["off", "Off"],
]

/** Composer usage display and thresholds for the usage indicator and low-usage notices. */
export function UsageAlerts() {
  const { preferences, update } = usePreferences()
  const { usageAlerts, usageWarnAt, usageLowAt } = preferences
  const usageDisplay: Preferences["usageDisplay"] = preferences.usageDisplay === "percentages" || preferences.usageDisplay === "off" ? preferences.usageDisplay : "ring"
  return <>
    <section className="flex flex-col gap-3" aria-labelledby="settings-usage-composer">
      <h3 id="settings-usage-composer" className="font-medium">Composer</h3>
      <div className="rounded-lg border bg-(--settings-surface)">
        <SettingRow id="usage-display" title="Usage display" description="Show remaining quota in the composer dock. Narrow docks automatically use the ring.">
          <Select value={usageDisplay} onValueChange={next => update({ usageDisplay: next as Preferences["usageDisplay"] })}>
            <SelectTrigger id="usage-display"><SelectValue /></SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>{displayOptions.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup>
            </SelectContent>
          </Select>
        </SettingRow>
      </div>
    </section>
    <section className="flex flex-col gap-3" aria-labelledby="settings-usage-alerts">
      <h3 id="settings-usage-alerts" className="font-medium">Usage alerts</h3>
      <div className="rounded-lg border bg-(--settings-surface)">
        <SettingRow id="usage-alerts" title="Low-usage notices" description="Show a notice once per limit window when an account runs low. The composer usage indicator uses the same thresholds.">
          <Switch id="usage-alerts" checked={usageAlerts} onCheckedChange={enabled => update({ usageAlerts: enabled })} />
        </SettingRow>
        <SettingRow id="usage-warn-at" title="Warning at" description="Amber indicator and a notice that closes by itself.">
          <PercentSelect id="usage-warn-at" value={usageWarnAt} options={warnings.filter(option => option > usageLowAt)} onChange={usageWarnAt => update({ usageWarnAt })} />
        </SettingRow>
        <SettingRow id="usage-low-at" title="Low at" description="Red indicator and a notice that stays until you dismiss it.">
          <PercentSelect id="usage-low-at" value={usageLowAt} options={lows.filter(option => option < usageWarnAt)} onChange={usageLowAt => update({ usageLowAt })} />
        </SettingRow>
      </div>
    </section>
  </>
}
