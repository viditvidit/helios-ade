import { useRef } from "react"
import { DeviceIcon } from "@/components/DeviceIcon"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { SettingRow } from "@/features/Settings"
import { modelRunsOn } from "@/shared/devices"
import type { WorkspaceComputer } from "@/shared/hosts"
import { delegationModes, type DelegationPolicy } from "@/shared/hub"
import type { Model } from "@/shared/runner"

const modes: Record<DelegationPolicy["mode"], { label: string; hint: string }> = {
  off: { label: "Off", hint: "Agents delegate only when you ask another agent." },
  suggest: { label: "Ask first", hint: "Agents propose a delegation and wait for your agreement." },
  "read-only": { label: "Reviews and investigation", hint: "Agents may delegate read-only work on their own. Changes need your agreement." },
  auto: { label: "Automatic", hint: "Agents may hand bounded, independent tasks to another agent or computer." },
}

/** Project settings for when and where agents delegate. Unset fields follow the chat that delegates. */
export function ProjectDelegation({ computers, models, policy, busy, save }: {
  computers: WorkspaceComputer[]
  models: readonly Model[]
  policy?: DelegationPolicy
  busy: boolean
  save: (policy: DelegationPolicy) => Promise<boolean>
}) {
  const current = policy ?? { mode: "off" as const }
  // Several controls can change before the saved project comes back, so each change builds on the last one.
  const latest = useRef(current)
  latest.current = current
  const change = (patch: Partial<DelegationPolicy>) => {
    const next = { ...latest.current, ...patch }
    for (const key of ["computerId", "modelId", "reasoningEffort"] as const) if (next[key] === undefined) delete next[key]
    latest.current = next
    return save(next)
  }
  const computer = computers.find(row => row.id === current.computerId)
  const choices = models.filter(model => !current.computerId || modelRunsOn(model.id, current.computerId))
  const model = models.find(row => row.id === current.modelId)
  const active = current.mode !== "off"

  return <section className="rounded-lg border bg-(--settings-surface)">
    <header className="border-b px-4 py-3">
      <h3 className="font-medium">Delegation</h3>
      <p className="text-xs text-muted-foreground">Let agents hand work to another agent or computer. Delegated chats still open linked beneath their parent.</p>
    </header>
    <SettingRow id="project-delegation-mode" title="Auto-delegation" description={modes[current.mode].hint}>
      <Select value={current.mode} disabled={busy} onValueChange={value => void change({ mode: delegationModes.find(mode => mode === value) ?? "off" })}>
        <SelectTrigger id="project-delegation-mode"><SelectValue /></SelectTrigger>
        <SelectContent>{delegationModes.map(mode => <SelectItem key={mode} value={mode}>{modes[mode].label}</SelectItem>)}</SelectContent>
      </Select>
    </SettingRow>
    {active && <>
      <SettingRow id="project-delegation-computer" title="Delegate to" description={computer && !computer.available ? "This computer is unavailable. Delegation fails until it returns." : "Used when the agent does not name a computer."}>
        <Select value={current.computerId ?? "inherit"} disabled={busy} onValueChange={value => void change({ computerId: value === "inherit" ? undefined : value })}>
          <SelectTrigger id="project-delegation-computer"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="inherit">Same computer as the chat</SelectItem>
            {computers.map(row => <SelectItem key={row.id} value={row.id}>
              <DeviceIcon computerId={row.id} kind={row.kind === "local" ? "computer" : "server"} />{row.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow title="Model and reasoning" description={current.modelId && !model ? "This model is unavailable. Choose another or use the chat’s model." : "Used when the agent does not choose. Otherwise the chat’s model."}>
        <div className="flex items-center gap-2">
          {current.modelId && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void change({ modelId: undefined, reasoningEffort: undefined })}>Use chat’s model</Button>}
          <ModelPicker models={choices} model={current.modelId} disabled={busy} label="Choose a delegation model"
            choose={next => void change({ modelId: next, reasoningEffort: undefined })}
            effort={model ? { preferred: current.reasoningEffort, choose: reasoningEffort => void change({ reasoningEffort }) } : undefined} />
        </div>
      </SettingRow>
      <SettingRow id="project-delegation-worktree" title="Build tasks in a worktree" description="Each delegated build gets its own Git branch from the checkout’s HEAD. Turn off to share the checkout and its uncommitted files.">
        <Switch id="project-delegation-worktree" checked={current.worktree !== false} disabled={busy} onCheckedChange={worktree => void change({ worktree })} />
      </SettingRow>
    </>}
  </section>
}
