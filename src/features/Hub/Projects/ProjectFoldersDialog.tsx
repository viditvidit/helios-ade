import { Folder01Icon } from "@hugeicons/core-free-icons"
import { isTauri } from "@tauri-apps/api/core"
import { open } from "@tauri-apps/plugin-dialog"
import { useCallback, useEffect, useState } from "react"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { projectCopyExclusions, repositoryName, validRepositoryAddress } from "@/shared/projectClone"
import { compareProjectFolders, projectFolderSetKey, projectVisible, sameProjectFolder, type ProjectFolder } from "@/shared/hub"
import { projectKey, projectName, registeredProjectFolders, type Project } from "@/features/Sessions"
import { isGitAuthError, type WorkspaceComputer } from "@/shared/hosts"
import type { DeviceWorkspace } from "@/shared/devices"
import { RemoteFolderPicker } from "../Devices/RemoteFolderPicker"
import type { HubClient } from "../client"

export type ProjectFolderClient = Pick<HubClient, "folderCatalog" | "verifyProjectFolder" | "listProjectFolders" | "prepareDeviceCheckout" | "cloneProjectRepository">

export function projectFolderGroups(project: Project, computers: WorkspaceComputer[]) {
  const groups = new Map<string, string[]>()
  for (const computer of computers) groups.set(computer.id, computer.folders ?? [computer.directory].filter(Boolean))
  for (const { hostId, directory } of registeredProjectFolders(project)) {
    const paths = groups.get(hostId) ?? []
    if (!paths.includes(directory)) groups.set(hostId, [...paths, directory])
  }
  return groups
}

type DialogProps = { initialFolder?: string; client?: ProjectFolderClient; close: () => void; returnFocus: HTMLElement | null }

export function findProjectByFolders(projects: Project[], folders: ProjectFolder[], workspaces: DeviceWorkspace[]) {
  const key = projectFolderSetKey(folders)
  return projects.filter(project => projectFolderSetKey([
    ...registeredProjectFolders(project), ...workspaces.filter(workspace => workspace.projectId === project.id && workspace.hostId !== "local"),
  ]) === key)
    .sort((a, b) => Number(projectVisible(b)) - Number(projectVisible(a)))[0]
}

export function CreateProjectDialog(props: DialogProps & { projects: Project[]; save: (folders: ProjectFolder[], name: string, existing?: Project) => Promise<void> }) {
  return <FolderDialog {...props} submit={props.save} />
}

export function ProjectFoldersDialog({ project, update, ...props }: DialogProps & {
  project: Project
  editing?: ProjectFolder
  onGitSignIn?: (hostId: string) => void
  update: (folders: ProjectFolder[]) => void | Promise<void>
}) {
  return <FolderDialog {...props} project={project} submit={async folders => {
    const current = (project.folders ?? []).filter(folder => !props.editing || !sameProjectFolder(folder, props.editing))
    if (current.length + folders.length > 64) throw new Error("A project can have up to 64 additional folders.")
    await update([...current, ...folders])
  }} />
}

function FolderDialog({ initialFolder, project, projects = [], editing, onGitSignIn, client, submit, close, returnFocus }: DialogProps & {
  project?: Project
  projects?: Project[]
  editing?: ProjectFolder
  onGitSignIn?: (hostId: string) => void
  submit: (folders: ProjectFolder[], name: string, existing?: Project) => Promise<void>
}) {
  const id = project ? projectKey(project) : ""
  const [catalog, setCatalog] = useState<Awaited<ReturnType<ProjectFolderClient["folderCatalog"]>>>()
  const [hostId, setHostId] = useState(editing?.hostId ?? "local")
  const [folders, setFolders] = useState<ProjectFolder[]>([])
  const [remoteFolder, setRemoteFolder] = useState<ProjectFolder>()
  const [removedRemote, setRemovedRemote] = useState<ProjectFolder>()
  const [name, setName] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [catalogError, setCatalogError] = useState("")
  const [setup, setSetup] = useState<boolean>()
  const [allowCopy, setAllowCopy] = useState(false)
  const [sourceDirectory, setSourceDirectory] = useState<string>()
  const [destination, setDestination] = useState("")
  const [cloning, setCloning] = useState(false)
  const [repository, setRepository] = useState("")
  const [cloneParent, setCloneParent] = useState("")

  useEffect(() => {
    if (!client) return
    let live = true
    void client.folderCatalog(id).then(value => { if (live) setCatalog(value) })
      .catch(error => { if (live) setCatalogError(String(error)) })
    return () => { live = false }
  }, [client, id])

  const computers = catalog?.computers ?? [{ id: "local", name: "This computer", directory: "", kind: "local" as const, available: true }]
  const computer = computers.find(row => row.id === hostId)
  const groups = project ? projectFolderGroups(project, computers) : undefined
  const localFolders = groups?.get("local") ?? []
  const source = localFolders.find(path => path === sourceDirectory) ?? localFolders[0]
  const canSetup = Boolean(client && project && source && !folders.length && computer?.available && hostId !== "local")
  const checkout = canSetup && (setup ?? (!editing && !groups?.get(hostId)?.length))
  const currentRemote = !checkout && remoteFolder && !sameProjectFolder(remoteFolder, removedRemote ?? { hostId: "", directory: "" }) &&
    !folders.some(folder => sameProjectFolder(folder, remoteFolder)) &&
    (!groups?.get(remoteFolder.hostId)?.includes(remoteFolder.directory) || (editing && sameProjectFolder(editing, remoteFolder))) ? remoteFolder : undefined
  const selectedFolders = currentRemote && (hostId !== "local" || !folders.length) ? [...folders, currentRemote] : folders
  const showSelectedFolders = (!isTauri() && folders.length > 0) || selectedFolders.some(folder => folder.hostId !== selectedFolders[0]?.hostId)
  const existing = selectedFolders.length && !project ? findProjectByFolders(projects, selectedFolders, catalog?.workspaces ?? []) : undefined
  const suggestedFolder = [...selectedFolders].sort(compareProjectFolders)[0]
  const cloneActive = cloning && !project && !editing && hostId === "local" && Boolean(client)
  const suggested = cloneActive ? repositoryName(repository) : suggestedFolder ? projectName(suggestedFolder.directory).trim().slice(0, 120) : ""
  const projectLabel = existing ? projectName(existing) : name ?? suggested

  function computerName(hostId: string) {
    return computers.find(row => row.id === hostId)?.name ?? hostId
  }

  const onRemoteFolderChange = useCallback((directory: string | undefined) => {
    setRemoteFolder(directory ? { hostId, directory } : undefined)
    setRemovedRemote(undefined)
  }, [hostId])

  async function perform(action: () => Promise<void>) {
    setBusy(true)
    setError("")
    try { await action() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }

  async function verify(folder: ProjectFolder) {
    try { return { ...folder, directory: await client?.verifyProjectFolder(folder.hostId, folder.directory) ?? folder.directory } }
    catch (error) {
      throw new Error(`${computerName(folder.hostId)} · ${folder.directory}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async function stage(paths: string[]) {
    const verified = await Promise.all(paths.map(directory => verify({ hostId, directory })))
    const next = editing ? [] : [...folders]
    for (const folder of verified) {
      if (next.some(current => sameProjectFolder(current, folder))) continue
      if (groups?.get(folder.hostId)?.includes(folder.directory) && (!editing || !sameProjectFolder(editing, folder))) continue
      next.push(folder)
    }
    if (project && next.length === (editing ? 0 : folders.length)) throw new Error("These folders are already selected or linked.")
    if (next.length > (project ? 64 : 65)) throw new Error("A project can have up to 65 folders.")
    setFolders(next)
  }

  async function pickLocal() {
    const defaultPath = editing?.hostId === "local" ? editing.directory : source
    const selection = editing
      ? await open({ directory: true, title: "Choose project folder", defaultPath })
      : await open({ directory: true, multiple: true, title: "Choose project folders", defaultPath })
    if (selection) await stage(typeof selection === "string" ? [selection] : selection)
  }

  async function pickCloneParent() {
    const selection = await open({ directory: true, title: "Choose where to clone", defaultPath: cloneParent || undefined })
    if (typeof selection === "string") setCloneParent(selection)
  }

  async function save() {
    if (cloneActive && client) {
      const directory = await client.cloneProjectRepository(repository.trim(), cloneParent)
      await submit([{ hostId: "local", directory }], projectLabel.trim())
    } else if (checkout && client) {
      const { directory } = await client.prepareDeviceCheckout(id, hostId, destination.trim(), source, allowCopy)
      if (groups?.get(hostId)?.includes(directory) && directory !== editing?.directory) throw new Error("This folder is already linked.")
      await submit([{ hostId, directory }], projectLabel)
    } else {
      const verified = await Promise.all(selectedFolders.map(verify))
      if (verified.some((folder, index) => !sameProjectFolder(folder, selectedFolders[index]))) throw new Error("A folder moved. Select its new location before saving.")
      const workspaces = !project && client ? (await client.folderCatalog(id)).workspaces : []
      const match = project ? undefined : findProjectByFolders(projects, verified, workspaces)
      await submit(verified, (match ? projectName(match) : name ?? suggested).trim(), match)
    }
    if (project) close()
  }

  const title = !project ? "Open or create project"
    : `${editing ? "Edit folder in" : "Add folders to"} ${projectName(project)}`
  const action = cloneActive ? "Clone and create project" : checkout ? "Set up checkout" : editing ? "Save folder" : project ? "Add folders"
    : existing ? "Open project" : "Create project"
  const canSave = !busy && Boolean(project || !client || catalog || catalogError) && (checkout ? (!destination.trim() || destination.trim().startsWith("/"))
    : cloneActive ? validRepositoryAddress(repository) && Boolean(cloneParent && projectLabel.trim())
    : selectedFolders.length > 0 && selectedFolders.length <= (project ? 64 : 65) && Boolean(project || projectLabel.trim()))

  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent showCloseButton={!busy} aria-describedby={undefined} className="max-h-[calc(100dvh-2rem)] overflow-auto overscroll-contain sm:max-w-lg"
      onCloseAutoFocus={event => { if (returnFocus?.isConnected) { event.preventDefault(); returnFocus.focus() } }}>
      <DialogHeader><DialogTitle className="pe-5 wrap-anywhere">{title}</DialogTitle></DialogHeader>
      <form className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); if (canSave) void perform(save) }}>
        {!project && <div className="space-y-2">
          <Label htmlFor="new-project-name">Project name</Label>
          <Input id="new-project-name" className="border-border/50" value={projectLabel} maxLength={120} disabled={busy || Boolean(existing)}
            placeholder="Project name" onChange={event => setName(event.target.value)} />
        </div>}
        <div className="space-y-2">
          <Label htmlFor="project-folder-computer">Add a folder from</Label>
          <Select value={computer ? hostId : ""} disabled={busy} onValueChange={id => {
            if (currentRemote) setFolders(current => editing ? [currentRemote] : [...current, currentRemote])
            setRemoteFolder(undefined); setRemovedRemote(undefined); setHostId(id); setSetup(undefined); setAllowCopy(false); setDestination(""); setError("")
          }}>
            <SelectTrigger id="project-folder-computer" className="w-full border-border/50"><SelectValue placeholder={!catalog && !catalogError ? "Loading computers…" : "Computer unavailable"} /></SelectTrigger>
            <SelectContent>
              {computers.map(row => <SelectItem key={row.id} value={row.id} disabled={!row.available}>
                {row.name}{!row.available && " · Unavailable"}
              </SelectItem>)}
            </SelectContent>
          </Select>
          {hostId === "local" && <div className="flex justify-end gap-2">
            {!project && !editing && client && <Button type="button" size="sm" variant={cloning ? "secondary" : "outline"} disabled={busy} aria-pressed={cloning}
              onClick={() => setCloning(value => !value)}>Clone repository</Button>}
            {!cloneActive && isTauri() && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void perform(pickLocal)}>Choose folder</Button>}
            {!isTauri() && !cloneActive && !editing && currentRemote && <Button type="button" size="sm" variant="outline" disabled={busy}
              onClick={() => void perform(() => stage([currentRemote.directory]))}>Add folder</Button>}
          </div>}
          {cloneActive && <div className="space-y-2">
            <Label htmlFor="clone-repository">Repository</Label>
            <Input id="clone-repository" className="border-border/50" value={repository} disabled={busy} autoFocus placeholder="https://github.com/owner/repo or owner/repo"
              onChange={event => setRepository(event.target.value)} />
            <Label htmlFor="clone-parent">Clone into</Label>
            <div className="flex items-center gap-2">
              <Input id="clone-parent" className="border-border/50" value={cloneParent} readOnly={isTauri()} onChange={event => setCloneParent(event.target.value)} placeholder="Choose a folder" />
              {isTauri() && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void perform(pickCloneParent)}>Choose folder</Button>}
            </div>
            <p className="text-xs text-muted-foreground">Uses this computer's Git sign-in. The repository is cloned into a new folder named after it.</p>
          </div>}
          {canSetup && <div className="flex gap-2">
            <Button type="button" size="sm" variant={checkout ? "secondary" : "outline"} aria-pressed={checkout} disabled={busy}
              onClick={() => { setSetup(true); setRemoteFolder(undefined); setError("") }}>Set up checkout</Button>
            <Button type="button" size="sm" variant={checkout ? "outline" : "secondary"} aria-pressed={!checkout} disabled={busy}
              onClick={() => { setSetup(false); setAllowCopy(false); setError("") }}>Link existing folder</Button>
          </div>}
          {checkout ? <div className="space-y-2">
            <Label htmlFor="checkout-source">Source folder</Label>
            <Select value={source} onValueChange={path => { setSourceDirectory(path); setAllowCopy(false); setError("") }} disabled={busy || localFolders.length === 1}>
              <SelectTrigger id="checkout-source" className="w-full border-border/50"><SelectValue /></SelectTrigger>
              <SelectContent>{localFolders.map(path => <SelectItem key={path} value={path}>{path}</SelectItem>)}</SelectContent>
            </Select>
            <Label htmlFor="checkout-destination">Destination folder on {computer?.name}</Label>
            <Input id="checkout-destination" className="border-border/50" value={destination} disabled={busy} placeholder={`~/Projects/${projectName(source)}`} onChange={event => setDestination(event.target.value)} />
            {destination.trim() && !destination.trim().startsWith("/") && <p className="text-xs text-destructive">Enter an absolute path starting with / or leave blank for the default.</p>}
            <p className="text-xs text-muted-foreground">Clones the Git origin using the device’s sign-in or links a matching checkout. A clone excludes local edits and unpushed commits.</p>
            {editing && <p className="text-xs text-muted-foreground wrap-anywhere">Replaces the link to {editing.directory}. Its files stay in place.</p>}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowCopy} disabled={busy} onChange={event => setAllowCopy(event.target.checked)} />
              Copy local files if the source has no Git origin
            </label>
            <p className="text-xs text-muted-foreground wrap-anywhere">A one-time copy has no Git history and excludes {projectCopyExclusions.join(", ")}.</p>
          </div> : !cloneActive && (hostId !== "local" || !isTauri()) && client && computer?.available &&
            <RemoteFolderPicker key={hostId} client={client} hostId={hostId} name={computer.name} initialPath={editing?.hostId === hostId ? editing.directory : hostId === "local" ? initialFolder : undefined}
              busy={busy} onFolderChange={onRemoteFolderChange} />}
          {catalogError && <p role="alert" className="text-sm text-destructive wrap-anywhere">{catalogError}</p>}
        </div>
        {showSelectedFolders && <ul className="divide-y rounded-md border" aria-label="Selected folders">
          {selectedFolders.map(folder => <li key={JSON.stringify(folder)} className="flex min-w-0 items-center gap-2 p-2">
            <Icon icon={Folder01Icon} className="shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1 text-sm"><DeviceIcon computerId={folder.hostId} kind={folder.hostId === "local" ? "computer" : "server"} />{computerName(folder.hostId)}</p>
              <p className="text-xs text-muted-foreground wrap-anywhere">{folder.directory}</p>
            </div>
            <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Remove ${folder.directory} on ${computerName(folder.hostId)}`}
              onClick={() => { setFolders(current => current.filter(item => !sameProjectFolder(item, folder))); setRemovedRemote(folder) }}>Remove</Button>
          </li>)}
        </ul>}
        {error && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error}</p>}
        {checkout && onGitSignIn && isGitAuthError(error) && <Button type="button" variant="outline" size="sm"
          onClick={() => { close(); onGitSignIn(hostId) }}>Git sign-in on {computer?.name}</Button>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={!canSave}>{busy ? checkout ? "Setting up checkout…" : "Working…" : action}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
