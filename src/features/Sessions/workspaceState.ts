import type { Change, CodexPermission, Mode, TranscriptPart } from "@/shared/runner"
import type { ChatAttachment } from "@/shared/chatAttachments"

export type Turn = {
  continuationOf?: string
  fileChanges?: import("@/shared/runner").TurnFileChange[]
  modelId?: string
  reasoningEffort?: string
  pendingAdmission?: true
  providerKind?: import("@/shared/runtime").ProviderKind
  commands?: import("@/shared/runtime").AgentCommand[]
  steers?: import("@/shared/runtime").RunSteer[]
  senderName?: string; runState?: import("@/shared/runtime").RunState
  participantId?: string
  participantName?: string
  contextStatus?: "preparing" | "ready" | "delivered"
  handoffFrom?: string
  id: string
  prompt: string
  parts: TranscriptPart[]
  images?: string[]
  attachments?: ChatAttachment[]
  startedAt?: number
  error?: string
  stopped?: true
}

export type SidePanel = "changes" | "files" | "browser"

export type FileRoot = { computerId: string; directory: string }

export type WorkbenchTab =
  | { id: string; kind: "file"; path: string; directory?: string; root?: FileRoot; staged?: true; fragment?: string }
  | { id: string; kind: "browser"; url?: string }
  | { id: string; kind: "side-chat"; chatId: string }
  | { id: string; kind: "plan"; markdown: string }

export type Session = {
  temporary?: boolean
  participantId?: string
  parentThreadId?: string
  importInfo?: import("@/shared/imports").ImportInfo
  id: string
  title: string
  dismissedPlanTurnId?: string
  draft: string
  draftAttachments?: ChatAttachment[]
  mode: Mode
  permission?: CodexPermission
  modelId?: string
  reasoningEffort?: string
  agentMode?: string
  queued?: { prompt: string; afterTurn: string; modelId: string; computerId?: string; participantId?: string; agentMode?: string; held?: boolean }
  fast?: boolean
  turns: Turn[]
  files: Change[]
  updatedAt?: number
  sidePanel?: SidePanel
  browserUrl?: string
  workbenchTabs?: WorkbenchTab[]
  activeWorkbenchTab?: string
  workbenchHistory?: string[]
}

export type SessionEdit = Partial<Session> | ((session: Session) => Partial<Session>)

export function sessionStatus(session: Session, running: boolean) {
  if (running) return { label: "Running", tone: "running" }
  const turn = session.turns.at(-1)
  if (session.importInfo && (!turn || turn.id.startsWith("import-"))) return { label: session.importInfo.providerKind === "cursor" ? "Cursor chat" : session.importInfo.providerKind === "antigravity" ? "Antigravity chat" : "Codex chat", tone: "neutral" }
  if (!turn) return { label: "Draft", tone: "neutral" }
  if (turn.error) return { label: "Failed", tone: "error" }
  if (turn.stopped) return { label: "Stopped", tone: "neutral" }
  if (session.files.length) return { label: "Review ready", tone: "success" }
  return { label: "Complete", tone: "neutral" }
}

export function recentSessions(sessions: Session[]) {
  return sessions.filter(session => session.title !== "New session" || session.turns.length || session.draft || session.importInfo || session.participantId)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

export function workbenchTabs(session: Session, visibleSideChats?: readonly Session[]): WorkbenchTab[] {
  const tabs = session.workbenchTabs ?? (session.browserUrl ? [{ kind: "browser" as const, id: session.id, url: session.browserUrl }] : [])
  return tabs.filter(tab => !(tab.kind === "browser" && tab.id === session.id && !tab.url) &&
    (tab.kind !== "side-chat" || !visibleSideChats || visibleSideChats.some(chat => chat.id === tab.chatId)))
}

export function openWorkbenchTab(session: Session, tab: WorkbenchTab, hasChanges: boolean): Session {
  const tabs = workbenchTabs(session)
  const existing = tabs.find(entry => entry.id === tab.id ||
    (entry.kind === "file" && tab.kind === "file" && entry.path === tab.path && entry.directory === tab.directory &&
      entry.root?.computerId === tab.root?.computerId && entry.root?.directory === tab.root?.directory) ||
    (entry.kind === "plan" && tab.kind === "plan" && entry.markdown === tab.markdown))
  return {
    ...selectWorkbenchTab(session, existing?.id ?? tab.id, hasChanges),
    workbenchTabs: existing ? tabs.map(entry => entry.id === existing.id ? { ...tab, id: existing.id } : entry) : [...tabs, tab],
  }
}

export function workbenchTabOrder(tabs: WorkbenchTab[], hasChanges: boolean) {
  return [...(hasChanges ? ["changes"] : []), "files", ...tabs.map(tab => tab.id)]
}

export function selectWorkbenchTab(session: Session, id: string, hasChanges: boolean): Session {
  const previous = activeWorkbenchTab(session, workbenchTabs(session), hasChanges)
  if (previous === id) return session
  return { ...session, activeWorkbenchTab: id,
    workbenchHistory: [previous, ...(session.workbenchHistory ?? []).filter(entry => entry !== previous && entry !== id)] }
}

export function closeWorkbenchTab(session: Session, id: string, hasChanges: boolean): Session {
  const tabs = workbenchTabs(session)
  const remaining = tabs.filter(tab => tab.id !== id)
  const available = workbenchTabOrder(remaining, hasChanges)
  const history = (session.workbenchHistory ?? []).filter(entry => available.includes(entry))
  const active = activeWorkbenchTab(session, tabs, hasChanges)
  const next = active === id ? history.shift() ?? available[0] : active
  return { ...session, workbenchTabs: remaining, activeWorkbenchTab: next, workbenchHistory: history }
}

export function activeWorkbenchTab(session: Session, tabs: WorkbenchTab[], hasChanges: boolean) {
  const active = session.activeWorkbenchTab
  if (active === "changes") return hasChanges ? "changes" : "files"
  if (active && (active === "files" || tabs.some((tab) => tab.id === active))) return active
  return session.sidePanel === "browser" && tabs[0]?.kind === "browser"
    ? tabs[0].id
    : hasChanges && session.sidePanel !== "files" ? "changes" : "files"
}

export type Project = import("@/shared/hub").ProjectPreferences & {
  id?: string
  workspaceId?: string
  hostId?: string
  directory: string
  sessions: Session[]
  tabs: string[]
  active?: string
}

export type DesktopState = { projects: Project[]; projectId?: string; draftProjectId?: string; newDrafts?: Record<string, Session> }

export const projectKey = (project: Project) => project.id ?? project.directory
export const registeredProjectFolders = (project: Project) => [{ hostId: project.hostId ?? "local", directory: project.directory }, ...project.folders ?? []]

export function sideChatParent(project: Project | undefined, chat: Session | undefined) {
  if (chat?.parentThreadId) return project?.sessions.find(parent => parent.id === chat.parentThreadId)
  const info = chat?.importInfo
  const parentId = info?.parentNativeId
  if (!chat || !info || !parentId) return undefined
  return project?.sessions.find(parent => parent.id !== chat.id && parent.importInfo?.nativeId === parentId &&
    parent.importInfo.sourceHost === info.sourceHost && parent.importInfo.sourceHome === info.sourceHome)
}

const storageKey = "helios.workspace.v1"

export function loadDesktop(): DesktopState {
  try {
    const saved: (DesktopState & { directory?: string; draftDirectory?: string }) | null = JSON.parse(localStorage.getItem(storageKey) ?? "null")
    if (saved && Array.isArray(saved.projects)) {
      const { directory, draftDirectory, ...state } = saved
      const fromPath = (path?: string) => state.projects.find(project => (project.hostId ?? "local") === "local" && project.directory === path)
      const keyForPath = (path?: string) => { const project = fromPath(path); return project && projectKey(project) }
      return { ...state, projectId: state.projectId ?? keyForPath(directory), draftProjectId: state.draftProjectId ?? keyForPath(draftDirectory),
        newDrafts: state.newDrafts && Object.fromEntries(Object.entries(state.newDrafts).map(([key, draft]) => [keyForPath(key) ?? key, draft])) }
    }
  } catch {
    // A fresh workspace is still usable if local storage is unavailable.
  }
  return { projects: [] }
}

export function desktopForStorage(state: DesktopState, hubConnected = false): DesktopState {
  return { ...state, projects: state.projects.map(project => ({
    ...project, sessions: project.sessions.map(session => {
      // Open plans can contain read-through transcript content, so keep their tabs in memory.
      const plans = new Set(session.workbenchTabs?.filter(tab => tab.kind === "plan").map(tab => tab.id))
      const history = session.workbenchHistory?.filter(id => !plans.has(id))
      return { ...session, ...(hubConnected ? { turns: [], files: [] } : {}),
        workbenchTabs: session.workbenchTabs?.filter(tab => tab.kind !== "plan"),
        workbenchHistory: history,
        activeWorkbenchTab: plans.has(session.activeWorkbenchTab ?? "") ? history?.[0] : session.activeWorkbenchTab,
      }
    }),
  })) }
}

export function saveDesktop(state: DesktopState, hubConnected = false) {
  localStorage.setItem(storageKey, JSON.stringify(desktopForStorage(state, hubConnected)))
}

export function uid() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16)).join("-")
}

export function copyTurns(turns: Turn[]) {
  const ids = new Map(turns.map(turn => [turn.id, uid()]))
  return turns.map(turn => ({ ...turn, id: ids.get(turn.id)!, participantId: undefined,
    continuationOf: turn.continuationOf ? ids.get(turn.continuationOf) ?? turn.continuationOf : undefined }))
}

export function projectName(project: string | Pick<Project, "directory" | "name">) {
  if (typeof project !== "string" && project.name) return project.name
  const directory = typeof project === "string" ? project : project.directory
  return directory.split(/[\\/]/).filter(Boolean).at(-1) ?? directory
}

export function editProject(state: DesktopState, id: string, edit: (project: Project) => Project): DesktopState {
  return { ...state, projects: state.projects.map(project => projectKey(project) === id ? edit(project) : project) }
}

export function newSessionDraft(id: string, defaults: Pick<Session, "mode" | "modelId">): Session {
  return { id, title: "New session", draft: "", ...defaults, turns: [], files: [] }
}

export function addSession(project: Project, id: string, defaults: Pick<Session, "mode" | "modelId">): Project {
  return openSession({ ...project, sessions: [{ ...newSessionDraft(id, defaults), updatedAt: Date.now() }, ...project.sessions] }, id)
}

export function openSession(project: Project, id: string): Project {
  return { ...project, active: id, tabs: project.tabs.includes(id) ? project.tabs : [...project.tabs, id] }
}

export function closeSession(project: Project, id: string): Project {
  const index = project.tabs.indexOf(id)
  const tabs = project.tabs.filter((tab) => tab !== id)
  const active = project.active === id ? tabs[index] ?? tabs[index - 1] : project.active
  return { ...project, tabs, active }
}

export function deleteSession(project: Project, id: string): Project {
  const parent = sideChatParent(project, project.sessions.find(session => session.id === id))
  const sessions = project.sessions.filter(session => session.id !== id).map(session => {
    if (session.parentThreadId === id) return { ...session, parentThreadId: undefined }
    if (session.id === parent?.id && workbenchTabs(session).some(tab => tab.kind === "side-chat" && tab.chatId === id)) {
      return closeWorkbenchTab(session, `side-chat:${id}`, session.files.length > 0)
    }
    return session
  })
  const next = { ...closeSession(project, id), sessions }
  return project.active === id && !next.active && sessions[0] ? openSession(next, sessions[0].id) : next
}

export function editSession(project: Project, id: string, edit: (session: Session) => Session): Project {
  return { ...project, sessions: project.sessions.map((session) => session.id === id ? edit(session) : session) }
}

export function mergeHistory(state: DesktopState, additions: import("@/shared/hub").SavedProject[]): DesktopState {
  if (!additions.length) return state
  const projects = [...state.projects]
  for (const entry of additions) {
    const index = projects.findIndex(project => project.id === entry.id)
    const existing = projects[index]
    const imported = entry.sessions.filter(thread => !existing?.sessions.some(session => session.id === thread.id))
      .map(thread => ({ ...thread, draft: "" }))
    if (existing) projects[index] = { ...existing, sessions: [...existing.sessions, ...imported] }
    else projects.push({ ...entry, sessions: imported, tabs: [] })
  }
  return { ...state, projects }
}
