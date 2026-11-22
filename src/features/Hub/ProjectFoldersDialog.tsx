import { Folder01Icon, FolderAddIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { open } from "@tauri-apps/plugin-dialog"
import { useEffect, useState, type ReactNode } from "react"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { projectName, type Project } from "@/features/Sessions"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { ProjectFolder } from "@/shared/hub"
import type { HubClient } from "./client"

export type ProjectFolderClient = Pick<HubClient, "computers" | "verifyProjectFolder" | "addProjectToDevice">

export function projectFolderGroups(project: Project, computers: WorkspaceComputer[]) {
  const groups = new Map<string, string[]>([["local", [project.directory]]])
  for (const computer of computers) {
    if (computer.kind !== "local") groups.set(computer.id, computer.folders ?? [computer.directory].filter(Boolean))
  }
  for (const { hostId, directory } of project.folders ?? []) {
    const paths = groups.get(hostId) ?? []
    if (!paths.includes(directory)) groups.set(hostId, [...paths, directory])
  }
  return groups
}

function FolderRow({ path, children, highlighted }: {
  path: string; children?: ReactNode; highlighted?: boolean
}) {
  return <li className={`flex min-w-0 items-center gap-3 rounded-lg px-3 py-2 ${highlighted ? "bg-muted" : ""}`}>
    <Icon icon={Folder01Icon} className="shrink-0 text-muted-foreground" />
    <div className="min-w-0 flex-1">
      <p className="font-medium wrap-anywhere">{projectName(path)}</p>
      <p className="text-xs text-muted-foreground wrap-anywhere">{path}</p>
    </div>
    {children}
  </li>
}

export function ProjectFoldersDialog({ project, client, editing, update, close, returnFocus, onCheckoutAdded }: {
  project: Project
  client?: ProjectFolderClient
  editing?: ProjectFolder
  update: (folders: ProjectFolder[]) => void | Promise<void>
  close: () => void
  returnFocus: HTMLElement | null
  onCheckoutAdded?: (computers: WorkspaceComputer[]) => void
}) {
  const [rows, setRows] = useState<WorkspaceComputer[]>([])
  const [selected, setSelected] = useState([editing?.hostId ?? "local"])
  const [pendingLocal, setPendingLocal] = useState<string[]>([])
  const [destinations, setDestinations] = useState<Record<string, string>>(editing ? { [editing.hostId]: editing.directory } : {})
  const [checkout, setCheckout] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [added, setAdded] = useState<ProjectFolder[]>()
  const { directory } = project

  useEffect(() => {
    if (!client) return
    let live = true
    void client.computers(directory).then(computers => { if (live) setRows(computers) })
      .catch(error => { if (live) setError(String(error)) })
    return () => { live = false }
  }, [client, directory])

  const computers = rows.length ? rows : [{ id: "local", name: "This computer", directory, kind: "local" as const, available: true }]
  const groups = projectFolderGroups(project, computers)
  const targets = computers.filter(computer => selected.includes(computer.id))
  const remoteTargets = targets.filter(computer => computer.kind !== "local")
  const localSelected = selected.includes("local")
  const cloning = Boolean(client && !editing && targets.length === 1 && remoteTargets[0] && !remoteTargets[0].directory)
  const pathFor = (id: string) => destinations[id]?.trim() ?? ""
  const count = (localSelected ? pendingLocal.length : 0) + remoteTargets.length
  const valid = Boolean(count && targets.length === selected.length && targets.every(computer => {
    if (!computer.available) return false
    if (computer.kind === "local") return pendingLocal.length > 0
    const path = pathFor(computer.id)
    return path.startsWith("/") || (checkout && cloning ? !path : path.startsWith("~/"))
  }))

  async function chooseLocal() {
    setBusy(true)
    setError("")
    try {
      const picked = editing
        ? await open({ directory: true, title: "Choose project folder", defaultPath: editing.hostId === "local" ? editing.directory : directory })
        : await open({ directory: true, multiple: true, title: "Choose project folders", defaultPath: directory })
      if (picked) {
        const paths = typeof picked === "string" ? [picked] : picked
        const alreadyLinked = groups.get("local") ?? []
        const fresh = paths.filter(path => !alreadyLinked.includes(path) || (editing?.hostId === "local" && path === editing.directory))
        setPendingLocal(current => editing ? fresh : [...new Set([...current, ...fresh])])
        if (!fresh.length) setError("These folders are already linked. Choose different folders to add.")
      }
    } catch (error) { setError(String(error)) }
    finally { setBusy(false) }
  }

  async function save() {
    if (added || !valid || busy) return
    setBusy(true)
    setError("")
    try {
      if (checkout && cloning && client) {
        const hostId = remoteTargets[0].id
        await client.addProjectToDevice(directory, hostId, pathFor(hostId))
        const next = await client.computers(directory)
        setRows(next)
        onCheckoutAdded?.(next)
        const path = next.find(computer => computer.id === hostId)?.directory
        setAdded(path ? [{ hostId, directory: path }] : [])
        return
      }
      const requested = [
        ...(localSelected ? pendingLocal.map(directory => ({ hostId: "local", directory })) : []),
        ...remoteTargets.map(computer => ({ hostId: computer.id, directory: pathFor(computer.id) })),
      ]
      const verified = await Promise.all(requested.map(async folder => {
        try { return { ...folder, directory: await client?.verifyProjectFolder(folder.hostId, folder.directory) ?? folder.directory } }
        catch (error) {
          const name = computers.find(computer => computer.id === folder.hostId)?.name ?? folder.hostId
          throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }))
      const same = (a: ProjectFolder, b?: ProjectFolder) => a.hostId === b?.hostId && a.directory === b.directory
      const next = (project.folders ?? []).filter(folder => !same(folder, editing))
      const linked: ProjectFolder[] = []
      for (const folder of verified) {
        if (next.some(item => same(folder, item)) || (groups.get(folder.hostId)?.includes(folder.directory) && !same(folder, editing))) {
          if (editing) throw new Error(`This folder is already in the project: ${folder.directory}`)
          continue
        }
        next.push(folder)
        linked.push(folder)
      }
      if (!linked.length) throw new Error("These folders are already linked. Choose different folders to add.")
      if (next.length > 64) throw new Error("A project can have up to 64 additional folders.")
      await update(next)
      setAdded(linked)
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }

  const name = projectName(project)
  const title = added
    ? editing ? `Folder updated in ${name}` : checkout ? `Checkout added to ${name}` : `${added.length === 1 ? "Folder" : "Folders"} added to ${name}`
    : editing ? `Edit folder in ${name}` : `Add folders to ${name}`
  const shown = editing && !added ? [] : targets

  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent showCloseButton={!busy} aria-describedby={undefined}
      className="min-h-[min(26.625rem,calc(100dvh-2rem))] max-h-[calc(100dvh-2rem)] grid-rows-[auto_1fr] overflow-auto gap-5 p-6 shadow-xl sm:max-w-lg"
      onCloseAutoFocus={event => { if (returnFocus?.isConnected) { event.preventDefault(); returnFocus.focus() } }}>
      <DialogHeader><DialogTitle aria-live="polite" className="pe-5 text-xl leading-tight font-semibold wrap-anywhere">{title}</DialogTitle></DialogHeader>
      <form className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); void save() }}>
        <div className="flex flex-wrap gap-2 border-b pb-3" role="group" aria-label={added ? "Selected computers" : "Choose computers"}>
          {(added ? targets : computers).map(computer => {
            const pressed = selected.includes(computer.id)
            const device = <DeviceIcon kind={computer.kind === "local" ? "computer" : "server"} />
            return added
              ? <span key={computer.id} className="inline-flex min-h-7 items-center gap-2 rounded-md bg-muted px-2.5 text-sm">{device}{computer.name}</span>
              : <Button key={computer.id} type="button" variant={pressed ? "secondary" : "outline"} size="sm" aria-pressed={pressed}
                  disabled={busy || !computer.available} onClick={() => {
                    setCheckout(false)
                    setError("")
                    setSelected(current => editing ? [computer.id] : pressed ? current.filter(id => id !== computer.id) : [...current, computer.id])
                  }}>{device}{computer.name}{!computer.available && " · Unavailable"}</Button>
          })}
        </div>
        {shown.length > 0 && <div className="space-y-2">
          <h3 className="font-medium">Project folders</h3>
          {shown.map(computer => {
            const newPaths = added?.filter(folder => folder.hostId === computer.id).map(folder => folder.directory) ?? []
            const existing = (groups.get(computer.id) ?? []).filter(path => !added || editing?.hostId !== computer.id || path !== editing.directory)
            const paths = [...new Set([...existing, ...newPaths])]
            if (!paths.length) return null
            return <div key={computer.id}>
              {shown.length > 1 && <p className="px-3 text-xs text-muted-foreground">{computer.name}</p>}
              <ul className="space-y-1">{paths.map(path => <FolderRow key={path} path={path} highlighted={newPaths.includes(path)}>
                {newPaths.includes(path) && <><Icon icon={Tick02Icon} className="shrink-0" /><span className="sr-only">{editing ? "Updated" : "Added"}</span></>}
              </FolderRow>)}</ul>
            </div>
          })}
        </div>}
        {!added && <>
          {localSelected && <div className="space-y-2">
            {pendingLocal.length > 0 && <ul className="space-y-1" aria-label="Folders to add">{pendingLocal.map(path => <FolderRow key={path} path={path} highlighted>
              <Button type="button" variant="ghost" size="sm" disabled={busy} aria-label={`Remove ${path} from selection`}
                onClick={() => setPendingLocal(current => current.filter(entry => entry !== path))}>Remove</Button>
            </FolderRow>)}</ul>}
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void chooseLocal()}>
              <Icon icon={FolderAddIcon} />{editing ? "Choose folder" : "Choose local folders"}
            </Button>
          </div>}
          {remoteTargets.map(computer => <div key={computer.id} className="space-y-2">
            <Label htmlFor={`folder-on-${computer.id}`}>Folder on {computer.name}</Label>
            <Input id={`folder-on-${computer.id}`} placeholder="~/services/backend" disabled={busy} value={destinations[computer.id] ?? ""}
              onChange={event => setDestinations({ ...destinations, [computer.id]: event.target.value })} />
          </div>)}
          {cloning && <label className="flex items-center gap-2">
            <input type="checkbox" disabled={busy} checked={checkout} onChange={event => setCheckout(event.target.checked)} /> Set up a checkout of the original project
          </label>}
        </>}
        {error && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error}</p>}
        <div className="mt-auto flex flex-wrap justify-end gap-2 pt-3">
          {added ? <Button type="button" autoFocus onClick={close}>Done</Button> : <>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy ? "Working…" : editing ? "Save folder" : checkout ? "Set up checkout" : count > 0 ? `Add ${count} ${count === 1 ? "folder" : "folders"}` : "Add folders"}
            </Button>
          </>}
        </div>
      </form>
    </DialogContent>
  </Dialog>
}
