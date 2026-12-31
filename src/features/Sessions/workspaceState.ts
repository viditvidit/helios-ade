import type { Change, ChatPermission, Mode, TranscriptPart } from "@/shared/runner"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { sameGitHubRef, type GitHubItemStatus } from "@/shared/github"
import { maxChangedPaths, summarizeThread, type ChatSummary } from "@/shared/chatSummary"
import { isHeliosContextTitle, promptTitle } from "@/shared/previewText"
export { promptTitle }

export type Turn = {
  nativeTitle?: string
  skillNames?: string[]
  replacesTurnId?: string
  continuationOf?: string
  implementationPlanId?: string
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
  /** Images and videos the agent attached to this reply. */
  media?: import("@/shared/replyMedia").ReplyMedia[]
  startedAt?: number
  finishedAt?: number
  error?: string
  stopped?: true
}

export type SidePanel = "changes" | "files" | "browser"

export type FileRoot = { computerId: string; directory: string }

export type TurnReview = { turnId: string; path: string }

export type SidebarImage = {
  source: string
  alt: string
  directory?: string
  clipboard?: boolean
  computerId?: string
  access?: import("@/shared/hosts").WorkspaceAccess
  readSourceImage?: (path: string) => Promise<string>
}
export type SidebarMedia =
  | { file: import("@/shared/replyMedia").ReplyMedia; image?: never }
  | { image: SidebarImage; file?: never }

export type WorkbenchTab =
  | { id: "changes"; kind: "panel"; chatId?: string; review?: TurnReview; source?: "turn" | "uncommitted" }
  | { id: "files"; kind: "panel" }
  | { id: string; kind: "file"; path: string; directory?: string; root?: FileRoot; staged?: true; fragment?: string }
  | { id: string; kind: "browser"; url?: string; preview?: import("@/shared/previewPorts").PreviewRoute
      /** A browser profile ID, or `private`; unset tabs follow the chat and project. */
      profile?: string }
  | { id: string; kind: "side-chat"; chatId: string }
  | { id: string; kind: "plan"; markdown: string }
  /** An image or video attached to a chat message. */
  | ({ id: string; kind: "media"; gallery?: SidebarMedia[]; selected?: number } & SidebarMedia)
  | { id: string; kind: "scratchpad"; scratchpadId?: string; draftId?: string }
  /** A PR, issue, or commit read through the GitHub login on its recorded checkout. */
  | { id: string; kind: "github"; ref: import("@/shared/github").GitHubRef; root: FileRoot; threadId: string; title?: string; pull?: boolean; status?: GitHubItemStatus }
  /** A live iOS Simulator or Android Emulator tab bound to a computer and device. */
  | { id: string; kind: "simulator"; computerId?: string; platform?: import("@/shared/simulator").SimulatorPlatform; deviceId?: string; deviceName?: string }

export type Session = {
  history?: "complete" | "partial" | "none"
  historyBefore?: string
  /** Identifies the latest applied page while a history load is in flight. */
  historyPageToken?: number
  historyError?: string
  summary?: ChatSummary
  temporary?: boolean
  /** The new chat's Local or New worktree choice. Unset follows the project default. */
  worktree?: boolean
  /** Set when the user renames the chat; agent titles no longer replace it. */
  titleRenamed?: true
  participantId?: string
  parentThreadId?: string
  importInfo?: import("@/shared/imports").ImportInfo
  id: string
  title: string
  dismissedPlanTurnId?: string
  draft: string
  /** Send the draft as soon as the chat can run. A side chat opened by Ask sets this. */
  autoSend?: boolean
  draftAttachments?: ChatAttachment[]
  mode: Mode
  permission?: ChatPermission
  modelId?: string
  reasoningEffort?: string
  agentMode?: string
  queued?: { prompt: string; afterTurn: string; modelId: string; computerId?: string; participantId?: string; agentMode?: string; settings?: import("@/shared/runtime").QueuedTurnSettings; held?: boolean }
  fast?: boolean
  turns: Turn[]
  files: Change[]
  updatedAt?: number
  workbenchTabs?: WorkbenchTab[]
  activeWorkbenchTab?: string
  workbenchHistory?: string[]
}

export type SessionEdit = Partial<Session> | ((session: Session) => Partial<Session>)

const summaries = new WeakMap<Turn[], ChatSummary>()
export function summaryOf(session: Session): ChatSummary {
  if (session.history === "none") return session.summary ?? summarizeThread(session)
  let summary = summaries.get(session.turns)
  if (!summary) {
    summary = summarizeThread(session)
    if (session.history === "partial" && session.summary) {
      const previous = session.summary
      const loaded = new Set(session.turns.map(turn => turn.id))
      summary = { ...summary, hasHistory: summary.hasHistory || previous.hasHistory,
        hasFileChanges: summary.hasFileChanges || previous.hasFileChanges || (previous.lastTurn?.changedFiles ? true : undefined),
        changedPaths: [...new Set([...summary.changedPaths ?? [], ...previous.changedPaths ?? []])].slice(0, maxChangedPaths),
        lastAcceptedPromptAt: Math.max(summary.lastAcceptedPromptAt ?? 0, previous.lastAcceptedPromptAt ?? 0) || undefined,
        ancestry: [...previous.ancestry.filter(turn => !loaded.has(turn.id)), ...summary.ancestry],
        githubRefs: [...summary.githubRefs, ...previous.githubRefs.filter(ref => !loaded.has(ref.runId))],
        pullRequests: [...new Set([...previous.pullRequests, ...summary.pullRequests])],
        branch: summary.branch ?? previous.branch, branchTurn: summary.branchTurn ?? previous.branchTurn }
    }
    summaries.set(session.turns, summary)
  }
  return summary
}

export function sessionStatus(session: Session, running: boolean) {
  if (running) return { label: "Running", tone: "running" }
  const turn = summaryOf(session).lastTurn
  if (session.importInfo && (!turn || turn.id.startsWith("import-"))) return { label: session.importInfo.providerKind === "cursor" ? "Cursor chat" : session.importInfo.providerKind === "antigravity" ? "Antigravity chat" : session.importInfo.providerKind === "claude" ? "Claude Code chat" : session.importInfo.providerKind === "acp" ? "ACP chat" : "Codex chat", tone: "neutral" }
  if (!turn) return { label: "Draft", tone: "neutral" }
  if (turn.error) return { label: "Failed", tone: "error" }
  if (turn.stopped) return { label: "Stopped", tone: "neutral" }
  if (session.files.length) return { label: "Review ready", tone: "success" }
  return { label: "Complete", tone: "neutral" }
}

export function recentSessions(sessions: Session[]) {
  return sessions.filter(session => session.title !== "New session" || summaryOf(session).hasHistory || session.draft || session.importInfo || session.participantId)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
}

export function workbenchTabs(session: Session, visibleSideChats?: readonly Session[]): WorkbenchTab[] {
  const tabs: WorkbenchTab[] = session.workbenchTabs ?? (session.activeWorkbenchTab === "" ? [] : [{ kind: "browser", id: `new-tab-${session.id}` }])
  return visibleSideChats ? tabs.filter(tab => tab.kind !== "side-chat" || visibleSideChats.some(chat => chat.id === tab.chatId)) : tabs
}

export function openWorkbenchTab(session: Session, tab: WorkbenchTab): Session {
  const tabs = workbenchTabs(session)
  const existing = tabs.find(entry => entry.id === tab.id ||
    (entry.kind === "file" && tab.kind === "file" && entry.path === tab.path && entry.directory === tab.directory &&
      entry.root?.computerId === tab.root?.computerId && entry.root?.directory === tab.root?.directory) ||
    (entry.kind === "plan" && tab.kind === "plan" && entry.markdown === tab.markdown) ||
    (entry.kind === "media" && tab.kind === "media" && (entry.file && tab.file
      ? entry.file.hash === tab.file.hash && entry.file.name === tab.file.name
      : Boolean(entry.image && tab.image && entry.image.source === tab.image.source &&
        entry.image.directory === tab.image.directory && entry.image.clipboard === tab.image.clipboard &&
        entry.image.computerId === tab.image.computerId))) ||
    (entry.kind === "scratchpad" && tab.kind === "scratchpad" &&
      ((tab.scratchpadId && entry.scratchpadId === tab.scratchpadId) ||
       (tab.draftId && entry.draftId === tab.draftId))) ||
    (entry.kind === "github" && tab.kind === "github" && sameGitHubRef(entry.ref, tab.ref) &&
      entry.root.computerId === tab.root.computerId && entry.root.directory === tab.root.directory) ||
    (entry.kind === "simulator" && tab.kind === "simulator" &&
      ((tab.deviceId && entry.deviceId === tab.deviceId && entry.computerId === tab.computerId) || (!tab.deviceId && !entry.deviceId))))
  const updated = existing && tab.kind !== "panel" ? { ...existing.kind === "github" && existing, ...tab, id: existing.id } : tab
  return {
    ...selectWorkbenchTab(session, updated.id),
    workbenchTabs: existing ? tabs.map(entry => entry.id === existing.id ? updated : entry) : [...tabs, updated],
  }
}

export function selectWorkbenchTab(session: Session, id: string): Session {
  const tabs = workbenchTabs(session)
  const previous = activeWorkbenchTab(session, tabs)
  if (previous === id) return session
  return { ...session, activeWorkbenchTab: id, workbenchTabs: tabs,
    workbenchHistory: [previous, ...(session.workbenchHistory ?? []).filter(entry => entry !== previous)].filter(entry => entry && entry !== id) }
}

export function closeWorkbenchTab(session: Session, id: string, visibleSideChats?: readonly Session[]): Session {
  const tabs = workbenchTabs(session)
  const remaining = tabs.filter(tab => tab.id !== id)
  const visible = workbenchTabs({ ...session, activeWorkbenchTab: "", workbenchTabs: remaining }, visibleSideChats)
  const history = (session.workbenchHistory ?? []).filter(entry => visible.some(tab => tab.id === entry))
  const active = activeWorkbenchTab(session, workbenchTabs(session, visibleSideChats))
  const next = active === id ? history.shift() ?? visible[0]?.id ?? "" : active
  return { ...session, workbenchTabs: remaining, activeWorkbenchTab: next, workbenchHistory: history }
}

export function activeWorkbenchTab(session: Session, tabs: WorkbenchTab[]) {
  const active = session.activeWorkbenchTab
  if (active && tabs.some(tab => tab.id === active)) return active
  return tabs[0]?.id ?? ""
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

type OldSession = Session & { sidePanel?: SidePanel; browserUrl?: string }
type SavedDesktop = DesktopState & { layoutVersion?: 2; directory?: string; draftDirectory?: string }

function upgradeSession({ sidePanel, browserUrl, ...session }: OldSession): Session {
  if (session.activeWorkbenchTab === "") return session
  const tabs: WorkbenchTab[] = (session.workbenchTabs ?? (browserUrl ? [{ kind: "browser", id: session.id, url: browserUrl }] : []))
    .filter(tab => tab.kind !== "browser" || tab.id !== session.id || Boolean(tab.url))
  const panel = session.activeWorkbenchTab ?? sidePanel
  if ((panel === "changes" || panel === "files") && !tabs.some(tab => tab.id === panel)) tabs.unshift({ kind: "panel", id: panel })
  if (panel === "home" || (!tabs.length && (panel === undefined || panel === "browser"))) {
    tabs.unshift({ kind: "browser", id: `new-tab-${session.id}` })
  }
  const active = panel === "home" ? tabs[0]?.id : panel
  return { ...session, workbenchTabs: tabs, activeWorkbenchTab: activeWorkbenchTab({ ...session, activeWorkbenchTab: active }, tabs) }
}

export function loadDesktop(): DesktopState {
  try {
    const saved: SavedDesktop | null = JSON.parse(localStorage.getItem(storageKey) ?? "null")
    if (saved && Array.isArray(saved.projects)) {
      const { directory, draftDirectory, layoutVersion, ...state } = saved
      if (layoutVersion === 2) return state
      const fromPath = (path?: string) => state.projects.find(project => (project.hostId ?? "local") === "local" && project.directory === path)
      const keyForPath = (path?: string) => { const project = fromPath(path); return project && projectKey(project) }
      const projects = state.projects.map(project => {
        const next = { ...project, sessions: project.sessions.map(upgradeSession) }
        const selected = next.sessions.find(session => session.id === next.active)
        const parent = sideChatParent(next, selected)
        return selected && parent ? editSession(openSession(closeSession(next, selected.id), parent.id), parent.id,
          session => openWorkbenchTab(session, { kind: "side-chat", id: `side-chat:${selected.id}`, chatId: selected.id })) : next
      })
      return { ...state, projects, projectId: state.projectId ?? keyForPath(directory), draftProjectId: state.draftProjectId ?? keyForPath(draftDirectory),
        newDrafts: state.newDrafts && Object.fromEntries(Object.entries(state.newDrafts).map(([key, draft]) => [keyForPath(key) ?? key, upgradeSession(draft)])) }
    }
  } catch {
    // A fresh workspace is still usable if local storage is unavailable.
  }
  return { projects: [] }
}

export function desktopForStorage(state: DesktopState, hubConnected = false, browserRemember = true): DesktopState {
  const storedTabs = (tabs: Session["workbenchTabs"]) => browserRemember ? tabs : tabs?.map(tab =>
    tab.kind === "browser" ? { ...tab, url: undefined, preview: undefined } : tab)
  const newDrafts = !browserRemember && state.newDrafts ? Object.fromEntries(Object.entries(state.newDrafts).map(([id, draft]) =>
    [id, { ...draft, workbenchTabs: storedTabs(draft.workbenchTabs) }])) : state.newDrafts
  return { ...state, newDrafts, projects: state.projects.map(project => ({
    ...project, sessions: project.sessions.map(session => {
      // Open plans and non-artifact images can contain transcript content or data URLs, so keep their tabs in memory.
      const ephemeral = new Set(session.workbenchTabs?.filter(tab => tab.kind === "plan" || (tab.kind === "media" && (!tab.file || tab.gallery?.some(item => item.image)))).map(tab => tab.id))
      const history = session.workbenchHistory?.filter(id => !ephemeral.has(id))
      const { summary: _summary, history: _history, historyBefore: _historyBefore, historyPageToken: _historyPageToken, historyError: _historyError, ...stored } = session
      return { ...stored, ...(hubConnected ? { turns: [], files: [] } : {}),
        workbenchTabs: storedTabs(session.workbenchTabs?.filter(tab => !ephemeral.has(tab.id))),
        workbenchHistory: history,
        activeWorkbenchTab: ephemeral.has(session.activeWorkbenchTab ?? "") ? history?.[0] ?? "" : session.activeWorkbenchTab,
      }
    }),
  })) }
}

export function saveDesktop(state: DesktopState, hubConnected: boolean, browserRemember: boolean) {
  localStorage.setItem(storageKey, JSON.stringify({ ...desktopForStorage(state, hubConnected, browserRemember), layoutVersion: 2 }))
}

export function uid() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16)).join("-")
}

export function projectName(project: string | Pick<Project, "directory" | "name">) {
  if (typeof project !== "string" && project.name) return project.name
  const directory = typeof project === "string" ? project : project.directory
  return directory.split(/[\\/]/).filter(Boolean).at(-1) ?? directory
}

export function editProject(state: DesktopState, id: string, edit: (project: Project) => Project): DesktopState {
  return { ...state, projects: state.projects.map(project => projectKey(project) === id ? edit(project) : project) }
}

/** Moves a delegated chat's composer to the model and mode of its newest delegation. */
export function withDelegatedSettings(session: Session, { modelId, mode, permission, reasoningEffort }: Pick<Session, "modelId" | "mode" | "permission" | "reasoningEffort">): Session {
  return { ...session, modelId, mode, permission, reasoningEffort, agentMode: undefined, participantId: undefined, fast: undefined }
}

/** Adopts the latest agent-given title until the user renames the chat. */
export function withNativeTitle(session: Session, previous: readonly Turn[]): Session {
  const title = [...session.turns].reverse().find(turn => turn.nativeTitle && !isHeliosContextTitle(turn.nativeTitle))?.nativeTitle
  const first = previous[0] ?? session.turns[0]
  if (session.titleRenamed || !first) return session
  const fallback = promptTitle(first.prompt, first.attachments?.[0]?.name, session.parentThreadId ? "Side chat" : "New session")
  if (!title) return isHeliosContextTitle(session.title) && fallback !== session.title ? { ...session, title: fallback } : session
  if (title === session.title) return session
  const unchanged = isHeliosContextTitle(session.title) ||
    session.title === promptTitle(first.prompt, first.attachments?.[0]?.name, session.title) ||
    session.title === (first.prompt || first.attachments?.[0]?.name || session.title).replace(/\s+/g, " ").slice(0, 80) ||
    previous.some(turn => turn.nativeTitle === session.title)
  return unchanged ? { ...session, title } : session
}

export type NewSessionDraftDefaults = Pick<Session, "mode" | "modelId"> &
  Partial<Pick<Session, "agentMode" | "permission" | "reasoningEffort" | "fast" | "worktree">>

export function newSessionDraft(id: string, defaults: NewSessionDraftDefaults): Session {
  return { id, title: "New session", draft: "", ...defaults, history: "complete", turns: [], files: [] }
}

/** Keeps the current route/model/mode/worktree settings for the next prompt while clearing text, attachments, and temporary mode. */
export function nextDraftFrom(session: Session, id: string): Session {
  return newSessionDraft(id, {
    mode: session.mode,
    modelId: session.modelId,
    agentMode: session.agentMode,
    permission: session.permission,
    reasoningEffort: session.reasoningEffort,
    fast: session.fast,
    worktree: session.worktree,
  })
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
      return closeWorkbenchTab(session, `side-chat:${id}`)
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
    // A chat linked earlier and picked later keeps its place but gains its new import state, so it appears in the sidebar at once.
    const sources = new Map(entry.sessions.flatMap(thread => thread.importInfo ? [[thread.id, thread.importInfo] as const] : []))
    if (existing) projects[index] = { ...existing, sessions: [...existing.sessions.map(session => session.importInfo && sources.has(session.id) ? { ...session, importInfo: sources.get(session.id) } : session), ...imported] }
    else projects.push({ ...entry, sessions: imported, tabs: [] })
  }
  return { ...state, projects }
}
