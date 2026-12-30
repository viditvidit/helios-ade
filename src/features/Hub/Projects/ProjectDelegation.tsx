import { useRef } from "react"
import { DeviceIcon } from "@/components/DeviceIcon"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { SettingRow } from "@/features/Settings"
import { modelRunsOn } from "@/shared/devices"
import type { WorkspaceComputer } from "@/shared/hosts"
import { delegationModes, type DelegationPolicy } from "@/shared/hub"
import type { Model } from "@/shared/runner"

const modes: Record<DelegationPolicy["mode"], { label: string; hint: string }> = {
  off: { label: "Off", hint: "Agents delegate only when you ask another agent." },
  suggest: { label: "Ask first", hint: "Agents propose a delegation and wait for your agreement." },
  "read-only": { label: "Reviews and investigation", hint: "Agents may delegate read-only work on their own, using the target account’s allowance or incurring API charges. Changes need your agreement." },
  auto: { label: "Automatic", hint: "Agents may hand bounded, independent tasks to another agent or computer, using the target account’s allowance or incurring API charges." },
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
    for (const key of ["computerId", "modelId", "reasoningEffort", "routes"] as const) if (next[key] === undefined) delete next[key]
    latest.current = next
    return save(next)
  }
  const note = (computerId: string) => current.routes?.find(route => route.computerId === computerId)?.note ?? ""
  const setNote = (computerId: string, text: string) => {
    const routes = [...(current.routes ?? []).filter(route => route.computerId !== computerId), ...(text.trim() ? [{ computerId, note: text.trim() }] : [])]
    return change({ routes: routes.length ? routes : undefined })
  }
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
      {computers.length > 1 && <Tabs defaultValue={current.computerId ?? computers[0].id} className="gap-0 border-t">
        <TabsList className="w-full flex-wrap px-4 pt-3">
          {computers.map(row => <TabsTrigger key={row.id} value={row.id} className="gap-1.5">
            <DeviceIcon computerId={row.id} kind={row.kind === "local" ? "computer" : "server"} />{row.name}{current.computerId === row.id && <span className="text-xs text-muted-foreground">· default</span>}
          </TabsTrigger>)}
        </TabsList>
        {computers.map(row => <TabsContent key={row.id} value={row.id} className="space-y-4 px-4 pt-4 pb-4">
          <label className="block space-y-2.5 text-sm">
            <span className="block font-medium">What {row.name} is for</span>
            <Textarea rows={2} maxLength={500} disabled={busy} defaultValue={note(row.id)} placeholder="For example: runs tests and GPU jobs, or has the staging database"
              onBlur={event => { if (event.target.value.trim() !== note(row.id)) void setNote(row.id, event.target.value) }} />
            <span className="block text-xs text-muted-foreground">Agents read this to choose where to delegate.</span>
          </label>
          <div className="flex items-center justify-between gap-4 border-t border-border/30 pt-4 text-sm">
            <span>Delegate here when the agent names no computer{!row.available && <span className="text-xs text-destructive"> · unavailable, delegation fails until it returns</span>}</span>
            <Switch aria-label={`Delegate to ${row.name} by default`} checked={current.computerId === row.id} disabled={busy} onCheckedChange={on => void change({ computerId: on ? row.id : undefined })} />
          </div>
        </TabsContent>)}
      </Tabs>}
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
