import { useEffect, useState } from "react"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { Desktop } from "@/app/Desktop"
import { chatWindowHandoff, chatWindowPersistence, ownChatWindow } from "@/app/useChatWindows"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Button } from "@/components/ui/button"
import { editProject, loadDesktop, projectKey } from "@/features/Sessions"
import type { DesktopState } from "@/features/Sessions"
import type { WorkspaceRunner } from "@/shared/runner"
import { WorkspaceAccessContext } from "./Workspace/workspaceAccess"
import { ProjectsSettings, SettingRow } from "@/features/Settings"
import { PluginsPage } from "./Plugins/PluginsPage"
import { setAppLogoLoader } from "@/components/AppLogo"
import { findProjectByFolders } from "./Projects/ProjectFoldersDialog"
import { projectVisible } from "@/shared/hub"
import { ProjectSettings } from "./Projects/ProjectSettings"
import { UpdateSettings } from "./Updates/UpdateSettings"
import { DeviceIconPicker } from "./Devices/DeviceIconPicker"
import { HostSettings } from "./Devices/HostSettings"
import { RemoteImportSettings } from "./Imports/RemoteImportSettings"
import { ImportSettings } from "./Imports/ImportSettings"
import { DesktopWebSettings, DesktopWebPreferences } from "./DesktopWebSettings"
import { localWeb } from "@/shared/localWeb"
import { WebSession, type BrowserSession } from "./WebSession"
import { HubClient } from "./client"
import { RuntimeSettings, useRuntimeControls } from "./Agents/RuntimeControls"
import { PendingApprovals } from "./Approvals/pendingApprovals"
import { WorktreeSettings } from "./WorktreeSettings"
import { SetupRequest, WorktreeActivity } from "./WorktreeSetup"
import { RuntimeRequests } from "./Approvals/RuntimeRequests"
import { PlanApprovalActions } from "./Approvals/ApprovalCard"
import { useApprovalDrafts } from "./Approvals/useApprovalDrafts"
import { usePreference } from "@/shared/PreferencesProvider"
import { useStartupUpdates } from "./Updates/useStartupUpdates"

import { listen } from "@tauri-apps/api/event"
import { BackgroundHub } from "@/features/Settings"

async function connectHub(token: string, port?: number, browser?: BrowserSession) {
  const client = new HubClient(token, port, browser?.disconnect)
  client.chatLink = browser ? {
    name: "app", open: chatId => client.api<void>("/web/app", { chatId }, AbortSignal.timeout(35_000)),
  } : {
    name: "web", open: async chatId => {
      const result = await client.api<{ opened?: boolean }>("/web/launch", { chatId, open: true })
      if (!result.opened) throw new Error("Could not open the browser. Get a code in Settings → General → Local Web.")
    },
  }
  // A chat window starts from the chat the main window handed it, in the main window's desktop session.
  const handoff = ownChatWindow ? await chatWindowHandoff() : undefined
  const state = await client.connect(handoff?.state ?? loadDesktop(), handoff?.startedAt)
  let initialFolder = browser?.directory
  if (browser?.projectId) {
    const project = state.projects.find(item => item.id === browser.projectId && projectVisible(item))
    if (browser.chatId && !project?.sessions.some(item => item.id === browser.chatId)) {
      throw new Error("This chat is no longer available in the requested project.")
    }
    if (project) {
      state.projectId = project.id
      state.draftProjectId = undefined
    }
  }
  if (initialFolder) {
    const { workspaces } = await client.folderCatalog("")
    const match = findProjectByFolders(state.projects, [{ hostId: "local", directory: initialFolder }], workspaces)
    if (match && projectVisible(match)) {
      state.projectId = projectKey(match)
      state.draftProjectId = undefined
      initialFolder = undefined
    }
  }
  return { client, state, initialFolder }
}

export function HubWorkspace({ runner }: { runner?: WorkspaceRunner }) {
  if (localWeb && !runner) return <WebSession>{browser => <ConnectedWorkspace browser={browser} />}</WebSession>
  return <ConnectedWorkspace runner={runner} />
}

function ConnectedWorkspace({ runner, browser }: { runner?: WorkspaceRunner; browser?: BrowserSession }) {
  const [initialFolder, setInitialFolder] = useState<string>()
  const devHub = import.meta.env.DEV && import.meta.env.MODE === "tauri"
  const automaticHub = isTauri() && !runner && (devHub || !import.meta.env.DEV && navigator.platform.startsWith("Mac"))
  const [client, setClient] = useState<HubClient>()
  const [initialState, setInitialState] = useState<DesktopState>()
  const [starting, setStarting] = useState(automaticHub || !!browser)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [, hostChanged] = useState(0)
  const controls = useRuntimeControls(client)
  useStartupUpdates(ownChatWindow ? undefined : client, controls)
  const approvalDrafts = useApprovalDrafts(controls.view.approvals)
  const visualReplies = usePreference(state => state.preferences.visualReplies)
  useEffect(() => { if (client) client.visualReplies = visualReplies }, [client, visualReplies])
  // App logos and names come from the hub, for the Apps page and for @app mentions in chats.
  useEffect(() => {
    setAppLogoLoader(client && (slugs => client.api("/apps/logos", { slugs })))
    return () => setAppLogoLoader(undefined)
  }, [client])

  useEffect(() => {
    if (!automaticHub && !browser) return
    let cancelled = false
    const connection = browser ? connectHub(browser.token, Number(location.port || 80), browser) : devHub
      ? invoke<string>("dev_hub_token").then(token => connectHub(token))
      : invoke<{ token: string; port: number }>("managed_hub_token").then(({ token, port }) => connectHub(token, port))
    void connection.then(({ client, state, initialFolder }) => {
      if (cancelled) return
      setInitialFolder(initialFolder); setInitialState(state); setClient(client)
    }).catch(error => {
      if (!cancelled) setError(error instanceof Error ? error.message : String(error))
    }).finally(() => { if (!cancelled) setStarting(false) })
    return () => { cancelled = true }
  }, [automaticHub, devHub, attempt, browser])

  // The background hub restarted with a new connection, so start over with a fresh token.
  useEffect(() => {
    if (!automaticHub || devHub) return
    const listening = listen("hub-reconnect", () => {
      setClient(undefined)
      retry()
    })
    return () => { void listening.then(unlisten => unlisten()) }
  }, [automaticHub, devHub])

  function retry() {
    setError(""); setStarting(true); setAttempt(value => value + 1)
  }

  if (starting) return <div role="status" aria-label="Connecting to Helios hub" className="flex h-screen items-center justify-center"><HeliosMark cubesOnly size={64} decorative loading /></div>

  if ((automaticHub || browser) && !client && error) return <div role="alert" className="flex h-screen flex-col items-center justify-center gap-3 px-6 text-center">
    <p className="text-sm font-medium">{browser ? "Could not connect to the local hub" : "The Helios hub did not start"}</p>
    <p className="max-w-md text-sm text-muted-foreground wrap-anywhere">{error}</p>
    <Button type="button" variant="outline" onClick={retry}>Retry</Button>
    {browser && <Button variant="ghost" onClick={browser.disconnect}>Use another code</Button>}
  </div>

  const desktop = <Desktop initialChatId={browser?.chatId} initialFolder={initialFolder} pluginsPage={client && ((sidebarHeader, header, active, project) => <PluginsPage client={client} sidebarHeader={sidebarHeader} header={header} active={active} project={project} />)} queuedRuns={controls.view.queued} devices={controls.devices} hubClient={client} initialState={initialState} runner={runner ?? client} persistence={client && (ownChatWindow ? chatWindowPersistence : client)} projectFolderClient={client} listDevicePorts={client && ((projectId, { computerId, directory }) => client.api<number[]>(
    "/project/preview-ports?" + new URLSearchParams({ projectId, computerId, directory }),
  ))} connecting={busy} readSource={client?.readSource}
    worktreeActivity={client && (owns => <WorktreeActivity view={controls.view} client={client} owns={owns} />)}
    runtimeRequests={client ? (thread, hiddenDelegations) => ({
      setups: controls.view.setups?.filter(job => job.threadId === thread.id || job.parent === thread.id),
      setupRow: (id, compact) => {
        const job = controls.view.setups?.find(row => row.threadId === id)
        if (!job || job.state === "done" && (compact || job.duration === undefined)) return null
        return <SetupRequest key={job.attempt} job={job} client={client} compact={compact} />
      },
      requests: inlinePlanId => <RuntimeRequests key={thread.id} client={client} view={controls.view} inlinePlanId={inlinePlanId}
        approvalDrafts={approvalDrafts} thread={thread} hiddenDelegations={hiddenDelegations} />,
      planActions: approval => <PlanApprovalActions key={approval.id} approval={approval}
        answer={body => void approvalDrafts.answer(client, body)} error={approvalDrafts.drafts.get(approval.id)?.error} />,
      queuedFollowUps: {
        items: controls.view.queued?.filter(item => item.threadId === thread.id) ?? [],
        change: input => client.changeQueuedFollowUp(input),
      },
    }) : undefined}
    settingsPanels={(state, restore, saveFolders, browse, hostId, initialProjectId, terminals, focusHost) => ({
      general: automaticHub && client ? <DesktopWebSettings client={client} state={state} /> : browser && client && <SettingRow title="Local browser session" description="Signing out leaves the hub and ongoing work running.">
        <Button variant="outline" onClick={() => void client.api("/web/logout", {}).then(browser.disconnect).catch(() => setError("Could not sign out. Reconnect and try again."))}>Sign out</Button>
        {error && <span role="alert">{error}</span>}
      </SettingRow>,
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
      agent: client ? <RuntimeSettings client={client} controls={controls} focusHost={focusHost} /> : <p className="text-sm text-muted-foreground">The Helios hub is not connected.</p>,
      worktrees: client && <WorktreeSettings client={client} terminals={terminals} />,
      updates: client ? <UpdateSettings client={client} controls={controls} terminals={terminals} focusHost={focusHost} /> : <p className="text-sm text-muted-foreground">The Helios hub is not connected.</p>,
      devices: <>
        <div className="rounded-lg border bg-(--settings-surface)"><SettingRow title="This computer" description="Choose the icon for this device."><DeviceIconPicker computerId="local" name="This computer" /></SettingRow></div>
        {client ? <HostSettings client={client} devices={controls.devices} onDevicesChange={controls.setDevices} focusHost={focusHost} changed={() => { hostChanged(v=>v+1); void controls.refresh().catch(() => {}) }} /> : <p className="text-sm text-muted-foreground">The Helios hub is not connected.</p>}
      </>,
      imports: client ? <>
        <ImportSettings client={client} accounts={controls.catalog.accounts.filter(account => account.identity && !account.error)} state={state} restore={restore} lock={setBusy} />
        <RemoteImportSettings client={client} state={state} restore={restore} lock={setBusy} />
      </> : <p className="text-sm text-muted-foreground">The Helios hub is not connected.</p>,
    })} />
  return client ? <WorkspaceAccessContext.Provider value={client.workspace}>
    <PendingApprovals.Provider value={controls.pendingApprovals}>
      {automaticHub && !ownChatWindow && <DesktopWebPreferences client={client} />}
      {automaticHub && !devHub ? <BackgroundHub client={client}>{desktop}</BackgroundHub> : desktop}
    </PendingApprovals.Provider>
  </WorkspaceAccessContext.Provider> : desktop
}
