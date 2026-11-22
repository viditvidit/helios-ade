import { ArtificialIntelligence04Icon, ComputerIcon, Folder01Icon, PlusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Icon } from "@/components/ui/icon"
import { open } from "@tauri-apps/plugin-dialog"
import { useEffect, useRef, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { ProjectFolder, ProjectPreferences } from "@/shared/hub"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { Project } from "../Sessions/workspaceState"
import { PreviewTunnels } from "./PreviewTunnels"
import { ProjectAgentDefaults } from "./ProjectAgentDefaults"
import type { HubClient } from "./client"

export function ProjectSettings({ client, project, hostId, update }: {
  client?: HubClient; project: Project; hostId?: string; update: (changes: Partial<ProjectPreferences>) => Promise<void>
}) {
  const { directory, folders = [] } = project
  const [rows, setRows] = useState<WorkspaceComputer[]>([])
  const [selected, setSelected] = useState<string[]>(["local"])
  const [destinations, setDestinations] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<ProjectFolder>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [showFolderForm, setShowFolderForm] = useState(false)
  const [copyCheckout, setCopyCheckout] = useState(false)
  const folderFormHeading = useRef<HTMLLegendElement>(null)
  const addFoldersButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!client) return
    let live = true
    void client.computers(directory).then(rows => { if (live) setRows(rows) }).catch(e => { if (live) setError(String(e)) })
    return () => { live = false }
  }, [client, directory, project.folders])

  useEffect(() => {
    if (showFolderForm) folderFormHeading.current?.focus()
  }, [editing, showFolderForm])

  const computers: WorkspaceComputer[] = rows.length ? rows : [{ id: "local", name: "This computer", directory, kind: "local", available: true }]
  const visibleFolders = new Map([["local", [directory]], ...computers.filter(row => row.kind !== "local").map(row => [row.id, row.folders ?? [row.directory].filter(Boolean)] as const)] as const)
  for (const folder of folders) {
    const current = visibleFolders.get(folder.hostId) ?? []
    if (!current.includes(folder.directory)) visibleFolders.set(folder.hostId, [...current, folder.directory])
  }

  async function perform(action: () => Promise<void>) {
    setBusy(true); setError("")
    try { await action(); return true }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); return false }
    finally { setBusy(false) }
  }

  const targets = computers.filter(computer => selected.includes(computer.id))
  const cloning = targets.length === 1 && targets[0].kind !== "local" && !targets[0].directory && !editing
  const location = (id: string) => destinations[id]?.trim() ?? ""
  const valid = targets.length > 0 && targets.every(computer => {
    const path = location(computer.id)
    return computer.available && (computer.kind === "local" || path.startsWith("/") ||
      (copyCheckout && cloning ? !path : path.startsWith("~/")))
  })

  function toggleComputer(id: string) {
    setCopyCheckout(false)
    setSelected(current => editing ? [id] : current.includes(id) ? current.filter(host => host !== id) : [...current, id])
  }

  function resetForm() {
    setEditing(undefined)
    setSelected(["local"])
    setDestinations({})
    setCopyCheckout(false)
    setShowFolderForm(false)
    requestAnimationFrame(() => addFoldersButton.current?.focus())
  }

  async function saveFolders() {
    if (!valid) return
    await perform(async () => {
      if (copyCheckout && cloning && client) {
        const { id } = targets[0]
        await client.addProjectToDevice(directory, id, location(id))
        setRows(await client.computers(directory))
      } else {
        const wantsLocal = selected.includes("local")
        const picked = wantsLocal ? editing
          ? await open({ directory: true, title: "Choose project folder" })
          : await open({ directory: true, multiple: true, title: "Choose project folders" }) : undefined
        if (wantsLocal && !picked) return
        const localPaths = typeof picked === "string" ? [picked] : picked ?? []
        const candidates = [
          ...localPaths.map(directory => ({ hostId: "local", directory })),
          ...targets.filter(computer => computer.kind !== "local").map(({ id }) => ({ hostId: id, directory: location(id) })),
        ]
        const checked = await Promise.all(candidates.map(async folder => {
          try {
            return { ...folder, directory: client ? await client.verifyProjectFolder(folder.hostId, folder.directory) : folder.directory }
          } catch (error) {
            const name = computers.find(computer => computer.id === folder.hostId)?.name ?? folder.hostId
            throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`)
          }
        }))
        const rest = folders.filter(folder => folder !== editing)
        for (const folder of checked) {
          const alreadyRegistered = visibleFolders.get(folder.hostId)?.includes(folder.directory) &&
            (editing?.directory !== folder.directory || editing.hostId !== folder.hostId)
          if (alreadyRegistered) throw new Error(`This folder is already in the project: ${folder.directory}`)
          if (!rest.some(item => item.hostId === folder.hostId && item.directory === folder.directory)) rest.push(folder)
        }
        await update({ folders: rest })
      }
      resetForm()
    })
  }

  return <Tabs defaultValue="computers">
    <TabsList aria-label="Project settings">
      <TabsTrigger value="computers"><Icon icon={ComputerIcon} />Computers</TabsTrigger>
      <TabsTrigger value="agents"><Icon icon={ArtificialIntelligence04Icon} />Agents</TabsTrigger>
    </TabsList>
    <TabsContent value="computers" className="space-y-4">
      <section className="settings-card">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h3 className="font-medium">Project folders</h3>
          <Button ref={addFoldersButton} type="button" size="sm" variant="outline" disabled={busy}
            aria-expanded={showFolderForm} aria-controls={showFolderForm ? "project-folder-form" : undefined} onClick={() => {
            if (showFolderForm) resetForm()
            else setShowFolderForm(true)
          }}><Icon icon={PlusSignIcon} />Add folders</Button>
        </header>
        <ul className="divide-y divide-border">
          {[...visibleFolders].filter(([, paths]) => paths.length).map(([id, paths]) => {
            const computer = computers.find(row => row.id === id)
            return <li key={id} className="space-y-2 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><DeviceIcon kind={id === "local" ? "computer" : "server"} className="size-4" /></span>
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
                      <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Edit folder ${path}`} onClick={() => {
                        setEditing(added); setSelected([id]); setDestinations({ [id]: path }); setCopyCheckout(false); setShowFolderForm(true)
                      }}>Edit</Button>
                      <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Remove folder ${path}`}
                        onClick={() => void perform(() => update({ folders: folders.filter(folder => folder !== added) }))}>Remove</Button>
                    </div>}
                  </li>
                })}
              </ul>
            </li>
          })}
        </ul>
        {showFolderForm && <form id="project-folder-form" className="space-y-3 rounded-b-lg border-t bg-muted/30 p-4"
          onSubmit={event => { event.preventDefault(); void saveFolders() }}>
          <fieldset className="space-y-2" disabled={busy}>
            <legend ref={folderFormHeading} tabIndex={-1} className="mb-2 font-medium outline-none">{editing ? "Move or edit folder" : "Choose computers"}</legend>
            <div className="flex flex-wrap gap-2" role="group" aria-label={editing ? "Computer" : "Computers to add folders on"}>
              {computers.map(computer => {
                const pressed = selected.includes(computer.id)
                return <Button key={computer.id} type="button" size="sm" variant={pressed ? "secondary" : "outline"}
                  aria-pressed={pressed} disabled={!computer.available} onClick={() => toggleComputer(computer.id)}>
                  {pressed ? <Icon icon={Tick02Icon} /> : <DeviceIcon kind={computer.kind === "local" ? "computer" : "server"} />}
                  {computer.name}{!computer.available && " · Unavailable"}
                </Button>
              })}
            </div>
            {targets.filter(computer => computer.kind !== "local").map(computer => <div key={computer.id} className="space-y-2">
              <Label htmlFor={`project-destination-${computer.id}`}>Folder on {computer.name}</Label>
              <Input id={`project-destination-${computer.id}`} placeholder="~/services/backend"
                value={destinations[computer.id] ?? ""} onChange={event => {
                  const value = event.target.value
                  setDestinations(current => ({ ...current, [computer.id]: value }))
                }} />
            </div>)}
            {cloning && <label className="flex items-center gap-2">
              <input type="checkbox" checked={copyCheckout} onChange={event => setCopyCheckout(event.target.checked)} /> Set up a checkout of the original project
            </label>}
          </fieldset>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !valid}>
              {busy ? "Saving…" : editing ? "Save folder" : targets.length === 1 && targets[0].kind === "local" ? "Choose local folders" : "Add folders"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={resetForm}>Cancel</Button>
          </div>
        </form>}
      </section>
      {client && <PreviewTunnels client={client} directory={directory} devices={computers.filter(row => row.kind !== "local" && row.directory)} />}
    </TabsContent>
    <TabsContent value="agents" forceMount className="data-[state=inactive]:hidden">
      {client ? <ProjectAgentDefaults computers={computers.filter(row => row.directory)} hostId={hostId}
        models={client.models} defaults={project.agentDefaults} busy={busy} save={agentDefaults => perform(() => update({ agentDefaults }))} />
        : <p className="settings-card p-4 text-muted-foreground">Connect your hub to set project agent defaults.</p>}
    </TabsContent>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </Tabs>
}
