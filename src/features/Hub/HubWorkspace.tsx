import { useEffect, useState } from "react"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { Desktop } from "@/app/Desktop"
import { HubConnectionStatus } from "./HubConnectionStatus"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { editProject, loadDesktop, projectKey } from "@/features/Sessions"
import type { DesktopState } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"
import { WorkspaceAccessContext } from "./Workspace/workspaceAccess"
import { ProjectsSettings, SettingRow } from "@/features/Settings"
import { PluginsPage } from "./Plugins/PluginsPage"
import { setAppLogoLoader } from "@/components/AppLogo"
import { ProjectSettings } from "./Projects/ProjectSettings"
import { UpdateSettings } from "./Updates/UpdateSettings"
import { DeviceIconPicker } from "./Devices/DeviceIconPicker"
import { HostSettings } from "./Devices/HostSettings"
import { RemoteImportSettings } from "./Imports/RemoteImportSettings"
import { ImportSettings } from "./Imports/ImportSettings"
import { HubClient } from "./client"
import { RuntimeSettings, useRuntimeControls } from "./Agents/RuntimeControls"
import { PendingApprovals } from "./Approvals/pendingApprovals"
import { RuntimeRequests } from "./Approvals/RuntimeRequests"
import { PlanApprovalActions } from "./Approvals/ApprovalCard"
import { useApprovalDrafts } from "./Approvals/useApprovalDrafts"
import { usePreferences } from "@/shared/PreferencesProvider"
import { useStartupUpdates } from "./Updates/useStartupUpdates"

const managedHubPort = 1422

async function connectHub(token: string, state: DesktopState, port?: number) {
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
  useStartupUpdates(client, controls)
  const approvalDrafts = useApprovalDrafts(controls.view.approvals)
  const { preferences } = usePreferences()
  useEffect(() => { if (client) client.visualReplies = preferences.visualReplies }, [client, preferences.visualReplies])
  // App logos and names come from the hub, for the Apps page and for @app mentions in chats.
  useEffect(() => {
    setAppLogoLoader(client && (slugs => client.api("/apps/logos", { slugs })))
    return () => setAppLogoLoader(undefined)
  }, [client])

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

  const desktop = <Desktop pluginsPage={client && <PluginsPage client={client} />} queuedRuns={controls.view.queued} initialState={initialState} runner={runner ?? client} persistence={client} projectFolderClient={client} connecting={busy} readSource={client?.readSource}
    runtimeRequests={client ? (thread, hiddenDelegations) => ({
      requests: inlinePlanId => <RuntimeRequests key={thread.id} client={client} view={controls.view} inlinePlanId={inlinePlanId}
        approvalDrafts={approvalDrafts} thread={thread} hiddenDelegations={hiddenDelegations} />,
      planActions: approval => <PlanApprovalActions key={approval.id} approval={approval}
        answer={body => void approvalDrafts.answer(client, body)} error={approvalDrafts.drafts.get(approval.id)?.error} />,
      queuedFollowUps: {
        items: controls.view.queued?.filter(item => item.threadId === thread.id) ?? [],
        change: input => client.changeQueuedFollowUp(input),
      },
    }) : undefined}
    settingsPanels={(state, restore, saveFolders, browse, hostId, initialProjectId, terminals) => ({
      project: <ProjectsSettings initialProjectId={initialProjectId} projects={state.projects} computerNames={project => {
        const hosts = new Set([
          project.hostId ?? "local",
          ...(project.folders ?? []).map(folder => folder.hostId),
          ...controls.devices.workspaces.filter(folder => folder.projectId === project.id).map(folder => folder.hostId),
        ])
        hosts.delete("local")
        return [...new Set([...hosts].map(id => client?.computerName(id) ?? id))]
      }}
        add={browse}
        update={(id, changes) => restore(current => editProject(
          changes.registration === "removed" && current.projectId === id ? { ...current, projectId: undefined } : current,
          id, project => ({ ...project, ...changes })))}
        renderProject={project => <ProjectSettings key={projectKey(project)} client={client} project={project} hostId={hostId}
          update={async changes => {
            if (changes.folders) await saveFolders(projectKey(project), changes.folders)
            else restore(current => editProject(current, projectKey(project), target => ({ ...target, ...changes })))
          }} />} />,
      connections: <>
      <div className="min-w-0 rounded-lg border bg-(--settings-surface)">
        <SettingRow title="Helios hub" description={client ? "Projects and conversations are saved in the hub on this computer." : "Connect to detect coding agents and save conversations in your hub. Your local conversations will be imported."}>
          <HubConnectionStatus client={client} />
        </SettingRow>
        {!client && <form className="flex flex-col gap-3 px-4 pb-4" onSubmit={event => { event.preventDefault(); void connect(state, restore) }}>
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
      updates: client ? <UpdateSettings client={client} controls={controls} terminals={terminals} /> : <p className="text-sm text-muted-foreground">Connect the hub in Connections to check for updates.</p>,
      devices: <>
        <div className="rounded-lg border bg-(--settings-surface)"><SettingRow title="This computer" description="Choose the icon for this device."><DeviceIconPicker computerId="local" name="This computer" /></SettingRow></div>
        {client ? <HostSettings client={client} devices={controls.devices} onDevicesChange={controls.setDevices} changed={() => { hostChanged(v=>v+1); void controls.refresh().catch(() => {}) }} /> : <p className="text-sm text-muted-foreground">Connect your hub in Connections to manage remote devices.</p>}
      </>,
      imports: client ? <>
        <ImportSettings client={client} accounts={controls.catalog.accounts.filter(account => account.identity && !account.error)} state={state} restore={restore} lock={setBusy} />
        <RemoteImportSettings client={client} state={state} restore={restore} lock={setBusy} />
      </> : <p className="text-sm text-muted-foreground">Connect your hub in Connections to import conversations.</p>,
    })} />
  return client ? <WorkspaceAccessContext.Provider value={client.workspace}>
    <PendingApprovals.Provider value={controls.pendingApprovals}>{desktop}</PendingApprovals.Provider>
  </WorkspaceAccessContext.Provider> : desktop
}
