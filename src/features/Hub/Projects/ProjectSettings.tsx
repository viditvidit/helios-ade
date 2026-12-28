import { SetupOverride } from "../WorktreeSetup"
import { ProjectEnvironment } from "./ProjectEnvironment"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { SettingRow } from "@/features/Settings/components/SettingRow"
import { ArtificialIntelligence04Icon, ComputerIcon, DashboardSquare01Icon, Folder01Icon, PlayIcon, PlusSignIcon } from "@hugeicons/core-free-icons"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Icon } from "@/components/ui/icon"
import { useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { ProjectFolder, ProjectPreferences } from "@/shared/hub"
import type { WorkspaceComputer } from "@/shared/hosts"
import { projectKey, type Project } from "@/features/Sessions"
import { PreviewTunnels } from "./PreviewTunnels"
import { ProjectAgentDefaults } from "./ProjectAgentDefaults"
import { ProjectDelegation } from "./ProjectDelegation"
import { ProjectRunScripts } from "./ProjectRunScripts"
import { ProjectPlugins } from "../Plugins/ProjectPlugins"
import { ProjectFoldersDialog, projectFolderGroups } from "./ProjectFoldersDialog"
import type { HubClient } from "../client"

export function ProjectSettings({ client, project, hostId, update }: {
  client?: HubClient; project: Project; hostId?: string; update: (changes: Partial<ProjectPreferences>) => Promise<void>
}) {
  const { folders = [] } = project
  const id = projectKey(project)
  const [rows, setRows] = useState<WorkspaceComputer[]>([])
  const [dialog, setDialog] = useState<{ editing?: ProjectFolder; trigger: HTMLElement }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!client) return
    let live = true
    void client.computers(id).then(rows => { if (live) setRows(rows) }).catch(e => { if (live) setError(String(e)) })
    return () => { live = false }
  }, [client, id, project.folders])

  const catalog: WorkspaceComputer[] = rows.length ? rows : [{ id: "local", name: "This computer", directory: "", kind: "local", available: true }]
  const visibleFolders = projectFolderGroups(project, catalog)
  const computers = catalog.map(computer => ({ ...computer, directory: visibleFolders.get(computer.id)?.[0] ?? "" }))

  async function perform(action: () => Promise<void>) {
    setBusy(true); setError("")
    try { await action(); return true }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); return false }
    finally { setBusy(false) }
  }

  return <Tabs defaultValue="computers">
    <TabsList aria-label="Project settings">
      <TabsTrigger value="computers"><Icon icon={ComputerIcon} />Computers</TabsTrigger>
      <TabsTrigger value="agents"><Icon icon={ArtificialIntelligence04Icon} />Agents</TabsTrigger>
      <TabsTrigger value="run-scripts"><Icon icon={PlayIcon} />Run Scripts</TabsTrigger>
      {client && project.id && <TabsTrigger value="plugins"><Icon icon={DashboardSquare01Icon} />Apps</TabsTrigger>}
    </TabsList>
    <TabsContent value="computers" className="space-y-4">
      <section className="rounded-lg border bg-(--settings-surface)">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h3 className="font-medium">Project folders</h3>
          <Button type="button" size="sm" variant="outline" disabled={busy} aria-haspopup="dialog"
            onClick={event => setDialog({ trigger: event.currentTarget })}><Icon icon={PlusSignIcon} />Add computer or folder</Button>
        </header>
        <ul className="divide-y divide-border">
          {[...visibleFolders].filter(([, paths]) => paths.length).map(([id, paths]) => {
            const computer = computers.find(row => row.id === id)
            return <li key={id} className="space-y-2 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><DeviceIcon computerId={id} kind={id === "local" ? "computer" : "server"} className="size-4" /></span>
                <span className="min-w-0 font-medium wrap-anywhere">{computer?.name ?? id}</span>
                {!computer?.available && <Badge>Unavailable</Badge>}
              </div>
              <ul className="ms-4 space-y-1 border-s ps-5">
                {paths.map(path => {
                  const added = folders.find(folder => folder.hostId === id && folder.directory === path)
                  return <li key={path} className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <div className="flex min-w-0 flex-1 items-center gap-2 text-muted-foreground">
                      <Icon icon={Folder01Icon} className="size-4 shrink-0" />
                      <code className="text-xs wrap-anywhere">{path}</code>
                    </div>
                    {added && <div className="flex shrink-0 gap-1">
                      <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Edit folder ${path}`} aria-haspopup="dialog"
                        onClick={event => setDialog({ editing: added, trigger: event.currentTarget })}>Edit</Button>
                      <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Remove folder ${path}`}
                        onClick={() => void perform(() => update({ folders: folders.filter(folder => folder !== added) }))}>Remove</Button>
                    </div>}
                  </li>
                })}
              </ul>
            </li>
          })}
        </ul>
      </section>
      {dialog && <ProjectFoldersDialog project={project} client={client} editing={dialog.editing}
        update={folders => update({ folders })} close={() => setDialog(undefined)} returnFocus={dialog.trigger} />}
      {client && <PreviewTunnels client={client} projectId={id} devices={computers.filter(row => row.kind !== "local" && row.directory)} />}
    </TabsContent>
    <TabsContent value="agents" forceMount className="data-[state=inactive]:hidden">
      {client ? <div className="space-y-4"><ProjectAgentDefaults computers={computers.filter(row => row.directory)} hostId={hostId}
        mode={project.defaultMode} saveMode={defaultMode => perform(() => update({ defaultMode }))}
        worktree={project.defaultWorktree} saveWorktree={defaultWorktree => perform(() => update({ defaultWorktree }))}
        models={client.models} defaults={project.agentDefaults} busy={busy} save={agentDefaults => perform(() => update({ agentDefaults }))} />
        {computers.flatMap(row => (row.folders?.length ? row.folders : [row.directory]).filter(Boolean).map(folder =>
          <div key={row.id + folder}><SetupOverride client={client} computerId={row.id} checkout={folder} />
            <ProjectEnvironment client={client} computerId={row.id} directory={folder} /></div>))}
        <div className="rounded-lg border bg-(--settings-surface)">
          <SettingRow title="PR writing model" description="Defaults to the chat model. The selected account receives committed branch changes to write the title and description.">
            <ModelPicker models={client.models} usage={client.usage} model={project.prWritingModelId ?? undefined} disabled={busy}
              onRefresh={client.refreshModels} label={project.prWritingModelId ? "Model unavailable" : "Current chat model"} inheritLabel="Current chat model"
              choose={model => void perform(() => update({ prWritingModelId: model ?? null }))} />
          </SettingRow>
        </div>
        <ProjectDelegation computers={computers.filter(row => row.directory)} models={client.models} policy={project.delegation} busy={busy}
          save={delegation => perform(() => update({ delegation }))} /></div>
        : <p className="rounded-lg border bg-(--settings-surface) p-4 text-muted-foreground">Connect your hub to set project agent defaults.</p>}
    </TabsContent>
    <TabsContent value="run-scripts">
      <ProjectRunScripts scripts={project.runScripts} busy={busy} save={runScripts => perform(() => update({ runScripts }))}
        folders={[...visibleFolders].flatMap(([hostId, paths]) => paths.map(directory => ({
          hostId, directory, computer: computers.find(row => row.id === hostId)?.name ?? hostId,
        })))} />
    </TabsContent>
    {client && project.id && <TabsContent value="plugins"><ProjectPlugins client={client} projectId={project.id} /></TabsContent>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </Tabs>
}
