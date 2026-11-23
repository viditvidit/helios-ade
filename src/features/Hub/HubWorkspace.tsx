import { useEffect, useState } from "react"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { Desktop } from "@/app/Desktop"
import { HubConnectionStatus } from "./HubConnectionStatus"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { addProject, desktopForStorage, editProject, loadDesktop } from "../Sessions/workspaceState"
import type { DesktopState } from "../Sessions/workspaceState"
import type { WorkspaceRunner } from "@/shared/runner"
import { WorkspaceAccessContext } from "./workspaceAccess"
import { ProjectsSettings } from "@/features/Settings/ProjectsSettings"
import { ProjectSettings } from "./ProjectSettings"
import { HostSettings } from "./HostSettings"
import { RemoteImportSettings } from "./RemoteImportSettings"
import { ImportSettings } from "./ImportSettings"
import { HubClient } from "./client"
import { RuntimeRequests, RuntimeSettings, useRuntimeControls } from "./RuntimeControls"

const managedHubPort = 1422

async function connectHub(token: string, state: DesktopState, port?: number) {
  if (!localStorage.getItem("helios.workspace.pre-hub")) localStorage.setItem("helios.workspace.pre-hub", JSON.stringify(desktopForStorage(state)))
  const client = new HubClient(token, port)
  return { client, state: await client.connect(state) }
}

export function HubWorkspace({ runner }: { runner?: WorkspaceRunner }) {
  const devHub = import.meta.env.DEV && import.meta.env.MODE === "tauri"
  const automaticHub = isTauri() && !runner && (devHub || !import.meta.env.DEV && navigator.platform.startsWith("Mac"))
  const hubTokenCommand = devHub ? "dev_hub_token" : "managed_hub_token"
  const [client, setClient] = useState<HubClient>()
  const [initialState, setInitialState] = useState<DesktopState>()
  const [starting, setStarting] = useState(automaticHub)
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [, hostChanged] = useState(0)
  const controls = useRuntimeControls(client)

  useEffect(() => {
    if (!automaticHub) return
    let cancelled = false
    void invoke<string>(hubTokenCommand).then(token => connectHub(token, loadDesktop(), devHub ? undefined : managedHubPort)).then(({ client, state }) => {
      if (cancelled) return
      setInitialState(state); setClient(client); setToken("")
    }).catch(error => {
      if (!cancelled) setError(error instanceof Error ? error.message : String(error))
    }).finally(() => { if (!cancelled) setStarting(false) })
    return () => { cancelled = true }
  }, [automaticHub, devHub, hubTokenCommand])

  async function connect(state: DesktopState, restore: (state: DesktopState) => void, automatic = false) {
    setBusy(true); setError("")
    try {
      const next = await connectHub(automatic ? await invoke<string>(hubTokenCommand) : token, state, automatic && !devHub ? managedHubPort : undefined)
      restore(next.state); setClient(next.client); setToken("")
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }

  if (starting) return <div role="status" className="flex h-screen items-center justify-center gap-2 text-sm text-muted-foreground"><Spinner className="motion-reduce:animate-none" />Connecting to Helios hub…</div>

  const desktop = <Desktop initialState={initialState} runner={runner ?? client} persistence={client} projectFolderClient={client} connecting={busy} readSource={client?.readSource}
    runtimeRequests={client ? threadId => <RuntimeRequests key={threadId} client={client} controls={controls} threadId={threadId} /> : undefined}
    settingsPanels={(state, restore, saveFolders, hostId) => ({
      project: <ProjectsSettings projects={state.projects} computerNames={project => {
        const hosts = new Set([
          ...(project.folders ?? []).map(folder => folder.hostId),
          ...controls.devices.workspaces.filter(folder => folder.projectId === project.id).map(folder => folder.hostId),
        ])
        hosts.delete("local")
        return [...new Set([...hosts].map(id => client?.computerName(id) ?? id))]
      }}
        add={async directories => {
          const checked = client ? await Promise.all(directories.map(directory => client.verifyProjectFolder("local", directory))) : directories
          const [directory, ...others] = checked
          restore(current => {
            const next = addProject(current, directory)
            return editProject(next, directory, project => ({ ...project, folders: [...(project.folders ?? []),
              ...[...new Set(others)].filter(path => path !== directory && !project.folders?.some(folder => folder.hostId === "local" && folder.directory === path))
                .map(directory => ({ hostId: "local", directory }))] }))
          })
          return directory
        }}
        update={(directory, changes) => restore(current => editProject(
          changes.registration === "removed" && current.directory === directory ? { ...current, directory: undefined } : current,
          directory, project => ({ ...project, ...changes })))}
        renderProject={project => <ProjectSettings key={project.directory} client={client} project={project} hostId={hostId}
          update={async changes => {
            if (changes.folders) await saveFolders(project.directory, changes.folders)
            else restore(current => editProject(current, project.directory, target => ({ ...target, ...changes })))
          }} />} />,
      connections: <>
      <div className="settings-card min-w-0 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">Helios hub</h3><HubConnectionStatus client={client} /></div>
        <p className="mt-1 text-sm text-muted-foreground">{client ? "Projects and conversations are saved in the hub on this computer." : "Connect to detect coding agents and save conversations in your hub. Your local conversations will be imported, with a recovery copy kept on this device."}</p>
        {!client && <form className="mt-4 flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void connect(state, restore) }}>
          {automaticHub && <Button className="self-start" type="button" variant="outline" disabled={busy} onClick={() => void connect(state, restore, true)}>Retry local hub</Button>}
          <Label htmlFor="hub-token">Standalone hub access token</Label>
          <div className="flex flex-wrap gap-2">
            <Input className="min-w-0 flex-1 basis-48" id="hub-token" type="password" autoComplete="off" required minLength={32} disabled={busy} value={token} onChange={event => setToken(event.target.value)} />
            <Button type="submit" size="sm" disabled={busy}>{busy ? "Connecting…" : "Connect"}</Button>
          </div>
          <p className="text-xs text-muted-foreground">Use a standalone hub on port 1421 to connect with a token. You can keep drafting while the hub is unavailable.</p>
          {error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
        </form>}
      </div>
      </>,
      agent: client ? <RuntimeSettings client={client} controls={controls} /> : <p className="text-sm text-muted-foreground">Connect your hub in Connections to manage coding agents.</p>,
      devices: client ? <HostSettings client={client} devices={controls.devices} onDevicesChange={controls.setDevices} changed={() => { hostChanged(v=>v+1); void controls.refresh().catch(() => {}) }} /> : <p className="text-sm text-muted-foreground">Connect your hub in Connections to manage remote devices.</p>,
      imports: client ? <>
        <ImportSettings client={client} accounts={controls.catalog.accounts.filter(account => account.identity && !account.error)} state={state} restore={restore} lock={setBusy} />
        <RemoteImportSettings client={client} state={state} restore={restore} lock={setBusy} />
      </> : <p className="text-sm text-muted-foreground">Connect your hub in Connections to import conversations.</p>,
    })} />
  return client ? <WorkspaceAccessContext.Provider value={client.workspace}>{desktop}</WorkspaceAccessContext.Provider> : desktop
}
