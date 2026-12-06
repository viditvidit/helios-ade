import { usePreferences } from "@/shared/PreferencesProvider"
import { useState } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SettingRow } from "@/features/Settings"
import { modelRunsOn } from "@/shared/devices"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { ProjectPreferences } from "@/shared/hub"
import type { Model } from "@/shared/runner"

export function ProjectAgentDefaults({ computers, hostId, models, defaults, mode, saveMode, worktree, saveWorktree, busy, save }: {
  computers: WorkspaceComputer[]
  hostId?: string
  models: readonly Model[]
  mode?: ProjectPreferences["defaultMode"]
  saveMode: (mode: "plan" | "build") => Promise<boolean>
  worktree?: boolean
  saveWorktree: (worktree: boolean) => Promise<boolean>
  defaults?: ProjectPreferences["agentDefaults"]
  busy: boolean
  save: (defaults: NonNullable<ProjectPreferences["agentDefaults"]>) => Promise<boolean>
}) {
  const { preferences } = usePreferences()
  const [selectedComputer, setSelectedComputer] = useState(hostId ?? "local")
  const [draftAccount, setDraftAccount] = useState<string>()
  const computer = computers.find(row => row.id === selectedComputer) ?? computers[0]
  if (!computer) return <p className="text-sm text-muted-foreground">Add a project folder to configure agent defaults.</p>
  const computerModels = models.filter(model => modelRunsOn(model.id, computer.id))
  const accounts = new Map(computerModels.map(model => [model.id.split("/")[0], model]))
  const currentModel = defaults?.[computer.id]
  const currentAccount = currentModel?.split("/")[0]
  const account = draftAccount ?? currentAccount ?? "inherit"
  const accountModel = accounts.get(account)

  async function choose(model?: string) {
    const next = { ...defaults }
    if (model) next[computer.id] = model
    else delete next[computer.id]
    if (await save(next)) setDraftAccount(undefined)
  }

  return <section className="rounded-lg border bg-(--settings-surface)">
    <header className="border-b px-4 py-3">
      <h3 className="font-medium">Defaults for new sessions</h3>
      <p className="text-xs text-muted-foreground">Set an agent and model for each computer on this project.</p>
    </header>
    <div>
      <SettingRow id="project-default-mode" title="Default agent mode" description="Applies to new Codex sessions in this project.">
        <Select value={mode ?? preferences.defaultMode} disabled={busy} onValueChange={value => void saveMode(value === "plan" ? "plan" : "build")}>
          <SelectTrigger id="project-default-mode"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="plan">Plan</SelectItem><SelectItem value="build">Build</SelectItem></SelectContent>
        </Select>
      </SettingRow>
      <SettingRow id="project-default-worktree" title="Start in a worktree" description="New chats get their own Git branch and checkout. You can still choose Local before the first message.">
        <Switch id="project-default-worktree" checked={worktree === true} disabled={busy} onCheckedChange={checked => void saveWorktree(checked)} />
      </SettingRow>
      <SettingRow id="project-agent-computer" title="Computer" description={computer.available ? computer.directory : "This computer is unavailable."}>
        <Select value={computer.id} disabled={busy} onValueChange={id => { setSelectedComputer(id); setDraftAccount(undefined) }}>
          <SelectTrigger id="project-agent-computer"><SelectValue /></SelectTrigger>
          <SelectContent>{computers.map(row => <SelectItem key={row.id} value={row.id}><DeviceIcon computerId={row.id} kind={row.kind === "local" ? "computer" : "server"} />{row.name}</SelectItem>)}</SelectContent>
        </Select>
      </SettingRow>
      <SettingRow id="project-agent-account" title="Agent account" description="Use the app default or choose an account on this computer.">
        <Select value={account} disabled={busy} onValueChange={id => { if (id === "inherit") void choose(); else setDraftAccount(id) }}>
          <SelectTrigger id="project-agent-account"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="inherit">Inherit app default</SelectItem>
            {account !== "inherit" && !accountModel && <SelectItem value={account} disabled>Unavailable account</SelectItem>}
            {[...accounts].map(([id, model]) => <SelectItem key={id} value={id}>
              <AgentIcon agent={model.providerKind ?? "codex"} identity={model.agentId ?? model.provider} compact size={16} />{model.provider ?? id}
            </SelectItem>)}
          </SelectContent>
        </Select>
      </SettingRow>
      {account !== "inherit" && <SettingRow title="Model" description="Used when you start a new session with this project default.">
        {accountModel
          ? <ModelPicker models={computerModels.filter(model => model.id.startsWith(account + "/"))}
              model={account === currentAccount ? currentModel : undefined} disabled={busy} label="Choose a model" choose={model => void choose(model)} />
          : <span className="text-sm text-muted-foreground">Unavailable</span>}
      </SettingRow>}
    </div>
  </section>
}
