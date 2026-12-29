import type { StartChatDrag } from "../useSplitChatDrag"
import type { ChatPane, SplitSide } from "../useSplitView"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { activityGroups, activityStatuses, type ActivityRow } from "./activityGroups"
import { CompletedChats } from "./CompletedChats"
import { ActivityRowText, ChatPreview, sidebarTrailingClass, sidebarTrailingLineClass } from "./ActivityRowText"
import { chatGitQueries } from "./chatGitQueries"
import { ScrollEdges } from "@/components/ScrollEdges"
import { cn } from "@/lib/utils"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import {
  Add01Icon, Cancel01Icon, Clock01Icon, ComputerTerminal01Icon, Folder01Icon, FolderAddIcon, FolderOpenIcon,
  MoreHorizontalIcon, PinIcon, Settings01Icon, SidebarLeftIcon, Edit03Icon, Delete02Icon, HelpCircleIcon, Tick02Icon,
} from "@hugeicons/core-free-icons"
import { SidebarHeader } from "../DesktopChrome"
import { ChatHoverDetails } from "./ChatHoverDetails"
import { closeChatPreview } from "./chatPreview"
import { chatTitleText } from "@/shared/previewText"
import { modelNameWithoutReasoning, recordedModelName } from "@/shared/recordedModel"
import { activeSidebarLayout, slotOf, type SidebarElement, type SidebarSlot } from "@/shared/sidebarLayout"
import type { TerminalTabs } from "@/features/Terminal"
import type { WorkspaceRunner } from "@/shared/runner"
import { accountDevice } from "@/shared/devices"
import { DropdownMenu } from "radix-ui"
import { Fragment, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Kbd } from "@/components/ui/kbd"
import { IconButton } from "@/components/IconButton"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { DiffCounts } from "@/features/Workbench"
import { projectKey, projectName, recentSessions, SessionExpiry, SessionStatus, sessionStatus, SessionTime, SessionIndicator, sideChatParent, summaryOf, ThreadMenu } from "@/features/Sessions"
import type { Project, Session, ThreadAction } from "@/features/Sessions"
import { useWorkspacePreferences, type ChatLifecycle } from "@/shared/PreferencesProvider"
import { PendingApprovals } from "@/features/Hub"
import { useChatSelection } from "./useChatSelection"

const projectActionClass = cn(
  "shrink-0 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0",
  "group-hover/project:pointer-events-auto group-hover/project:opacity-100",
  "group-has-[:focus-visible]/project:pointer-events-auto group-has-[:focus-visible]/project:opacity-100",
)
const sidebarShortcut = "ms-auto min-w-0 bg-transparent p-0 text-[length:11px] font-normal"

type ProjectAction = "settings" | "rename" | "folders" | "delete"
type OnProjectAction = (project: Project, action: ProjectAction, trigger: HTMLElement) => void

function ProjectMenu({ project, onAction, newSession }: { project: Project; onAction: OnProjectAction; newSession: (project: Project) => void }) {
  const trigger = useRef<HTMLButtonElement>(null)
  function select(action: ProjectAction) {
    const button = trigger.current
    if (button) requestAnimationFrame(() => onAction(project, action, button))
  }
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <IconButton ref={trigger} data-project-menu className={cn(projectActionClass, "hover:bg-transparent aria-expanded:bg-transparent data-[state=open]:pointer-events-auto data-[state=open]:opacity-100")} label={`More actions for ${projectName(project)}`}>
        <Icon icon={MoreHorizontalIcon} />
      </IconButton>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <WorkspaceMenu variant="project" side="right" align="start" sideOffset={5}>
        <DropdownMenu.Item onSelect={() => newSession(project)}><Icon icon={Add01Icon} />New session</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("settings")}><Icon icon={Settings01Icon} />Project settings</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("rename")}><Icon icon={Edit03Icon} />Rename project</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("folders")}><Icon icon={FolderAddIcon} />Add folders</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={() => select("delete")} className="text-destructive"><Icon icon={Delete02Icon} />Delete project…</DropdownMenu.Item>
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

type SidebarProps = {
  lifecycle: ReadonlyMap<string, ChatLifecycle>
  planDecisions: ReadonlySet<string>
  delegations: readonly import("@/shared/delegation").DelegationView[]
  queue: readonly import("@/shared/runtime").QueuedRun[]
  chatTerminals: Record<string, TerminalTabs>
  lastChatRun?: WorkspaceRunner["lastChatRun"]
  chatWorktree?: WorkspaceRunner["chatWorktree"]
  readSource?: import("@/shared/imports").ReadSourceChat
  workspaceFor?: WorkspaceRunner["workspaceFor"]
  projects: Project[]
  project?: Project
  drafting: boolean
  opening: boolean
  running: ReadonlySet<string>
  remoteHost: (project: Project, session: Session) => string | undefined
  connected: boolean
  browse: () => void
  selectSession: (id: string, project: Project) => void
  /** Opens a pull request from a chat's preview card in that chat's workbench. */
  openPullRequest?: (id: string, project: Project, url: string, root: { computerId: string; directory: string }) => void
  temporarySession: () => void
  addSession: () => void
  newProjectSession: (project: Project) => void
  onProjectAction: OnProjectAction
  onChatAction: (id: string, action: ThreadAction, trigger: HTMLElement, project: Project) => void
  /** Whether a chat can move to its own window. */
  movable?: (chat: Session) => boolean
  splittable: (chat: Session, project: Project) => boolean
  startChatDrag: StartChatDrag
  splitView?: {
    panes: readonly { pane: ChatPane; side: SplitSide; chat: Session; active: boolean; close: () => void }[]
    focus: (pane: ChatPane) => void
    closeAll: () => void
  }
  markCompleted: (ids: readonly string[]) => void
  nativeOverlay: boolean
  toggleSidebar: () => void
  canGoBack: boolean
  canGoForward: boolean
  onBack: () => void
  onForward: () => void
}

export function ProjectSidebar({ lifecycle, planDecisions, delegations, queue, chatTerminals, lastChatRun, readSource, workspaceFor, chatWorktree, projects, project, drafting, opening, running, connected, remoteHost, browse, selectSession, openPullRequest, temporarySession, addSession, newProjectSession, onProjectAction, onChatAction, movable, splittable, startChatDrag, splitView, markCompleted, nativeOverlay, toggleSidebar, canGoBack, canGoForward, onBack, onForward }: SidebarProps) {
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"
  const pendingApprovals = useContext(PendingApprovals)
  const { preferences, update } = useWorkspacePreferences()
  const { expandedProjects, pinnedChats, archivedChats, expiresAt, sidebarView, sidebarLayout, chatGitWork, collapsedActivityGroups } = preferences
  const rowLayout = activeSidebarLayout(sidebarLayout)
  const id = useId()
  useEffect(() => {
    window.addEventListener("helios-preview-pointer-enter", closeChatPreview)
    return () => window.removeEventListener("helios-preview-pointer-enter", closeChatPreview)
  }, [])
  const selection = useChatSelection(drafting ? undefined : project?.active)
  // While Command (Control elsewhere) is held, the first nine listed chats show the digit that opens them.
  const mac = navigator.platform.startsWith("Mac")
  const [chatNumbers, setChatNumbers] = useState<Record<string, number>>()
  useEffect(() => {
    const held = (event: KeyboardEvent) => mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
    const sync = (event: KeyboardEvent) => {
      // Only modifier transitions change whether the numbers show, so ignore other keys and auto-repeat.
      if (event.repeat || !["Meta", "Control", "Alt", "Shift"].includes(event.key)) return
      if (!held(event) || event.altKey || event.shiftKey || selection.sidebar.current?.closest("[hidden]")) {
        return setChatNumbers(current => current ? undefined : current)
      }
      const ids = [...document.querySelectorAll<HTMLElement>('[data-slot="sidebar-chat-row"]')].slice(0, 9).map(row => row.dataset.chatRowId ?? "")
      const next = Object.fromEntries(ids.map((id, index) => [id, index + 1]).reverse())
      setChatNumbers(current => {
        if (!current) return next
        const keys = Object.keys(next)
        return keys.length === Object.keys(current).length && keys.every(key => current[key] === next[key]) ? current : next
      })
    }
    const clear = () => setChatNumbers(current => current ? undefined : current)
    window.addEventListener("keydown", sync)
    window.addEventListener("keyup", sync)
    window.addEventListener("blur", clear)
    return () => {
      window.removeEventListener("keydown", sync)
      window.removeEventListener("keyup", sync)
      window.removeEventListener("blur", clear)
    }
  }, [mac, selection.sidebar])
  const current = project?.sessions.find(session => session.id === project.active)
  const currentHost = project && current && remoteHost(project, current)
  const expanded = new Set(expandedProjects)
  const archived = new Set(archivedChats)
  const archivedRows = projects.flatMap(item => item.sessions.filter(chat => archived.has(chat.id) && !sideChatParent(item, chat)).map(session => ({ item, session })))
  const pins = new Set(pinnedChats)
  const isTemporary = (session: Session) => Boolean(session.temporary || expiresAt[session.id])

  const runningSideChatParents = new Set<string>()
  const waitingSideChatParents = new Set<string>()
  const pinnedRows: { item: Project; session: Session }[] = []
  const temporaryRows: typeof pinnedRows = []
  for (const item of projects) {
    for (const chat of item.sessions) {
      if (running.has(chat.id)) {
        const parent = sideChatParent(item, chat)
        const request = pendingApprovals.get(chat.id)
        if (parent) (request && !request.sending ? waitingSideChatParents : runningSideChatParents).add(parent.id)
      }
    }
    const grouped = item.sessions.filter(session =>
      (pins.has(session.id) || isTemporary(session)) && !archived.has(session.id) && !sideChatParent(item, session))
    for (const session of recentSessions(grouped)) {
      const rows = isTemporary(session) ? temporaryRows : pinnedRows
      rows.push({ item, session })
    }
  }

  const [clockRevision, refreshClock] = useState(0)
  const { reviewStartedAt, readReplies } = preferences
  const { rows, nextDeadline } = useMemo(() => {
    const archivedSet = new Set(archivedChats)
    const pinSet = new Set(pinnedChats)
    return activityGroups(projects, archivedSet, running, pendingApprovals, planDecisions, delegations, queue,
      { reviewStartedAt, readReplies }, lifecycle,
      chat => (chat.temporary || expiresAt[chat.id]) ? "Temporary" : pinSet.has(chat.id) ? "Pinned" : undefined, Date.now())
  }, [projects, archivedChats, running, pendingApprovals, planDecisions, delegations, queue, reviewStartedAt, readReplies, lifecycle, expiresAt, pinnedChats, clockRevision])
  useEffect(() => {
    const refresh = () => refreshClock(revision => revision + 1)
    const timer = nextDeadline === undefined ? undefined
      : window.setTimeout(refresh, Math.min(2_147_483_647, Math.max(0, nextDeadline - Date.now())))
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [nextDeadline, clockRevision])
  const rowsByChat = new Map(rows.map(row => [row.chat.id, row]))
  const activityRows = sidebarView === "activity" ? rows : undefined
  const selectedCompletable = [...selection.selected].filter(id => rowsByChat.get(id)?.canComplete)

  function complete(ids: readonly string[], focusId: string, restoreFocus: boolean) {
    markCompleted(ids)
    selection.clear()
    if (restoreFocus) requestAnimationFrame(() => {
      const row = document.getElementById(`${id}-chat-${focusId}`)
      const target = row?.querySelector<HTMLButtonElement>('[data-slot="sidebar-chat-select"]') ?? selection.sidebar.current
      target?.focus({ preventScroll: true })
    })
  }

  function chatRow(item: Project, session: Session, entry?: ActivityRow) {
    const target = entry?.source ?? session
    const clickId = entry?.status === "Needs Attention" ? target.id : session.id
    const receipt = lastChatRun?.(session.id)
    const summary = summaryOf(session)
    const lastTurn = summary.lastTurn
    const remoteName = remoteHost(item, session)
    const hostId = receipt?.hostId ?? summary.computerId ?? session.importInfo?.sourceHost
    const isRemote = hostId ? hostId !== "local" : Boolean(remoteName || (item.hostId && item.hostId !== "local"))
    const deviceId = hostId ?? (isRemote
      ? accountDevice(session.modelId?.split("/")[0] ?? "")?.hostId ?? (item.hostId !== "local" ? item.hostId : undefined)
      : "local")
    const deviceLabel = receipt?.device ?? remoteName ?? (isRemote ? "Remote device" : "This computer")
    const shown = (element: SidebarElement) => slotOf(rowLayout, element) !== "hidden"
    const branch = shown("branch") ? chatGitQueries(item, session, lastChatRun, chatGitWork[session.id], workspaceFor).branch : undefined
    const branchNode = branch ? (
      <span className="shrink-0" title={`Branch: ${branch}`}>{branch}</span>
    ) : null
    const showDevice = shown("device") && (rowLayout.device === "always" || isRemote)
    const deviceNode = showDevice ? (
      <span role="img" aria-label={deviceLabel} title={deviceLabel} className="inline-flex shrink-0 items-center gap-1 text-muted-foreground">
        <DeviceIcon computerId={deviceId} kind={isRemote ? "server" : "computer"} size={12} className="size-3 shrink-0" />
        {rowLayout.deviceLabel === "name" && <span>{deviceLabel}</span>}
      </span>
    ) : null
    const provider = receipt?.provider ?? lastTurn?.providerKind ?? session.importInfo?.providerKind ?? (session.importInfo ? "codex" : undefined)
    const agentNode = shown("agentIcon") && provider ? (
      <AgentIcon agent={provider} identity={receipt?.agentId ?? lastTurn?.participantName} size={13} />
    ) : null
    const rawModel = receipt?.model
      ? (receipt.model.includes(" ") ? receipt.model : recordedModelName(receipt.model))
      : recordedModelName(lastTurn?.modelId ?? session.modelId)
    const modelName = shown("model") ? modelNameWithoutReasoning(rawModel) : undefined
    const modelNode = modelName ? <span className="shrink-0" title={modelName}>{modelName}</span> : null
    const title = session.titleRenamed ? session.title : chatTitleText(session.title)
    const selected = selection.selected.has(session.id)
    const bulk = selected && selection.selected.size > 1
    const activityRow = rowsByChat.get(session.id)
    const showComplete = Boolean(activityRow?.canComplete && (activityRow.status === "Working" || activityRow.status === "Pinned"))
    const pinned = pins.has(session.id)
    const temporary = isTemporary(session)
    const showProject = Boolean(entry) || pinned || (temporary && !archived.has(session.id))
    const rowState = entry ?? activityRow
    const previewNode = shown("preview") && (rowState?.action || summary.preview)
      ? <ChatPreview message={rowState?.action} source={session} className={rowState?.status === "Needs Attention" ? "text-(--attention)" : undefined} /> : null
    const expiry = expiresAt[session.id]
    const canSplit = splittable(session, item)
    const inSplit = Boolean(splitView?.panes.some(pane => pane.chat.id === session.id))
    const activeSplitChatId = splitView?.panes.find(pane => pane.active)?.chat.id
    const isCurrent = activeSplitChatId
      ? activeSplitChatId === session.id
      : !drafting && project && projectKey(project) === projectKey(item) && project.active === session.id
    const chatRunning = running.has(session.id)
    const request = pendingApprovals.get(session.id)
    const pending = request?.sending ? undefined : request?.approval
    const processing = chatRunning && !pending || runningSideChatParents.has(session.id)
    const activity = processing ? chatRunning && !pending ? "Running" : "Side chat running"
      : pending ? pending.questions ? "Waiting for your answer" : "Waiting for approval"
      : planDecisions.has(session.id) ? "Waiting for plan review"
      : waitingSideChatParents.has(session.id) ? "Side chat waiting for a response" : undefined
    const status = sessionStatus(session, chatRunning)
    const cue = entry
      ? entry.status === "Needs Attention" ? <Icon icon={HelpCircleIcon} size={14} className="size-3.5 shrink-0 text-(--attention)" />
        : entry.active && entry.status !== "Completed" ? <span className="grid size-3.5 shrink-0 place-content-center"><HeliosMark size={28} cubesOnly decorative loading /></span> : null
      : activity ? <span role="img" aria-label={activity} title={activity} className="grid size-4 shrink-0 place-items-center">
        {processing ? <HeliosMark size={18} cubesOnly decorative loading /> : <Icon icon={HelpCircleIcon} size={14} />}
      </span> : null
    const timeAllowed = entry ? entry.status !== "Needs Attention" && !entry.active : !activity
    const showExpiry = Boolean(expiry) && (!entry || entry.status === "Temporary")
    const timeNode = !timeAllowed ? null : showExpiry ? <SessionExpiry timestamp={expiry} />
      : <SessionTime sidebar timestamp={entry ? entry.updatedAt || undefined : session.updatedAt} />
    const actionsBesideStatus = !!entry && !timeAllowed
    const actionsOverTime = !entry || timeAllowed
    const inlineActions = actionsBesideStatus
    // Pinning moves a manually completed chat out of Completed and into Pinned.
    const togglePin = () => update(current => {
      if (pinned) return { pinnedChats: current.pinnedChats.filter(id => id !== session.id) }
      const { [session.id]: _completed, ...chatLifecycle } = current.chatLifecycle
      return { pinnedChats: [...current.pinnedChats, session.id], chatLifecycle }
    })
    return <ChatHoverDetails key={session.id} project={item} session={session} terminalChat={session} delegations={delegations} activity={entry?.status} showDiff={shown("diffCounts")} lastChatRun={lastChatRun} readSource={readSource} workspaceFor={workspaceFor} chatWorktree={chatWorktree} chatTerminals={chatTerminals}
      openPullRequest={openPullRequest && ((url, root) => openPullRequest(target.id, item, url, root))}>{({ pullRequest, diff, previewing }) => {
      const diffNode = !diff ? null : diff.additions || diff.deletions
        ? <DiffCounts additions={diff.additions} deletions={diff.deletions} label="Uncommitted changes" compact />
        : <span className="shrink-0 font-mono text-[length:11px]/[1.4] text-muted-foreground tabular-nums" title={`${diff.files} uncommitted ${diff.files === 1 ? "file" : "files"}`}>{diff.files}f</span>
      const nodes: Record<SidebarElement, ReactNode> = {
        title, project: showProject ? <span className="shrink-0">{projectName(item)}</span> : null,
        preview: previewNode, agentIcon: agentNode, model: modelNode, device: deviceNode, branch: branchNode, prStatus: pullRequest, diffCounts: diffNode, timestamp: timeNode,
      }
      const pick = (slot: SidebarSlot) => rowLayout[slot].flatMap(element => nodes[element] && (slot !== "trailing" || element !== "timestamp")
        ? [{ element, node: nodes[element] }] : [])
      const lines = [pick("lead"), pick("context"), pick("meta")], trailingRest = pick("trailing")
      const statusDot = !entry && !chatRunning && status.tone !== "neutral" && <SessionStatus session={session} running={false} dotOnly />
      const temporaryIcon = !entry && temporary && <span role="img" aria-label="Temporary chat" title="Temporary chat"><Icon icon={Clock01Icon} size={13} /></span>
      const shortcut = chatNumbers?.[session.id]
      const trailingTimeOnly = Boolean(timeNode) && !showExpiry && !statusDot && !temporaryIcon && !cue
      const trailingFirst = Boolean(statusDot || temporaryIcon || cue || timeNode)
      const trailing = !shortcut && (trailingFirst || trailingRest.length > 0) ? <span className={cn(sidebarTrailingClass,
        actionsBesideStatus && "ms-2 col-start-2")}>
        {trailingFirst && <span className={cn(sidebarTrailingLineClass,
          trailingTimeOnly && "@max-[185px]:hidden in-[html:not([data-preview-pointer])]:group-hover/chat:hidden [@media(hover:hover)]:group-has-[:focus-visible]/chat:hidden group-has-[[data-thread-menu-open]]/chat:hidden")}>
          {statusDot}{temporaryIcon}{cue}{timeNode}
        </span>}
        {trailingRest.length > 0 && <span className={cn(sidebarTrailingLineClass,
          "in-[html:not([data-preview-pointer])]:group-hover/chat:hidden [@media(hover:hover)]:group-has-[:focus-visible]/chat:hidden group-has-[[data-thread-menu-open]]/chat:hidden")}>{trailingRest.map(({ element, node }) => <Fragment key={element}>{node}</Fragment>)}</span>}
      </span> : null
      const rowCount = lines.filter(line => line.length > 0).length
      const isMultiRow = rowCount > 1 || (trailingFirst && trailingRest.length > 0)
      return <li id={`${id}-chat-${session.id}`} className={cn(
        "group/chat relative flex min-w-0 items-center rounded-lg transition-opacity duration-150 data-chat-dragging:opacity-40 [&+li]:mt-0.5",
        actionsBesideStatus && "grid grid-cols-[minmax(0,1fr)_auto_auto] [&>div]:col-span-full [&>div]:row-start-1 [&>div]:grid [&>div]:grid-cols-subgrid",
        "data-current:bg-sidebar-accent data-current:text-sidebar-accent-foreground",
        "data-selected:bg-sidebar-accent data-selected:text-sidebar-accent-foreground data-selected:ring-1 data-selected:ring-inset data-selected:ring-ring",
        "[&:not([data-current]):is(:focus-within,:has([data-thread-menu-open]),[data-previewing])]:bg-[color-mix(in_srgb,var(--sidebar-accent)_75%,var(--sidebar))]",
        "in-[html:not([data-preview-pointer])]:hover:[&:not([data-current])]:bg-[color-mix(in_srgb,var(--sidebar-accent)_75%,var(--sidebar))]",
      )} data-slot="sidebar-chat-row" data-chat-row-id={session.id} data-selected={selected || undefined} data-current={isCurrent || undefined} data-previewing={previewing || undefined} data-pinned={pinned || undefined} data-show-project={isMultiRow || undefined}>
      <ThreadMenu archived={archived.has(session.id)} closeable={false} movable={!isCurrent && movable?.(session)} splittable={!isCurrent && !inSplit && canSplit}
        completable={activityRow?.canComplete}
        bulkCompletion={bulk ? { count: selectedCompletable.length, clear: selection.clear } : undefined}
        pin={temporary ? undefined : { pinned, toggle: togglePin }}
        onAction={(action, trigger) => {
          if (action === "complete") {
            const visible = bulk ? new Set(selection.visibleRows()) : undefined
            const ids = visible ? selectedCompletable.filter(id => visible.has(id)) : [session.id]
            complete(ids, session.id, true)
            return
          }
          onChatAction(session.id, action, trigger, item)
        }}>
        <Button variant="ghost" className={cn(
          "h-[30px] w-full min-w-0 flex-1 justify-start gap-2 px-[9px] font-normal hover:bg-transparent aria-[current=page]:font-medium",
          "in-data-[density=compact]:h-7 group-data-show-project/chat:h-auto group-data-show-project/chat:min-h-[44px] group-data-show-project/chat:py-1.5 group-data-show-project/chat:leading-[1.3]",
          rowCount === 3 && "group-data-show-project/chat:min-h-[60px]",
          actionsBesideStatus && "col-span-full grid grid-cols-subgrid gap-0",
          shortcut ? (mac ? "pe-9" : "pe-12") : actionsOverTime && (showComplete && !temporary
            ? (entry
              ? "in-[html:not([data-preview-pointer])]:group-hover/chat:pe-15 [@media(hover:hover)]:group-has-[:focus-visible]/chat:pe-15 group-has-[[data-thread-menu-open]]/chat:pe-15"
              : "in-[html:not([data-preview-pointer])]:group-hover/chat:pe-14 [@media(hover:hover)]:group-has-[:focus-visible]/chat:pe-14 group-has-[[data-thread-menu-open]]/chat:pe-14")
            : (entry
              ? "in-[html:not([data-preview-pointer])]:group-hover/chat:pe-8 [@media(hover:hover)]:group-has-[:focus-visible]/chat:pe-8 group-has-[[data-thread-menu-open]]/chat:pe-8"
              : "in-[html:not([data-preview-pointer])]:group-hover/chat:pe-7 [@media(hover:hover)]:group-has-[:focus-visible]/chat:pe-7 group-has-[[data-thread-menu-open]]/chat:pe-7")),
        )} type="button" data-slot="sidebar-chat-select" aria-current={isCurrent ? "page" : undefined} aria-keyshortcuts={`${mac ? "Meta" : "Control"}+Enter Shift+Enter ${mac ? "Meta" : "Control"}+Shift+Enter Shift+F10`}
          onPointerDown={canSplit && !bulk ? event => startChatDrag(event, session, item, closeChatPreview) : undefined}
          onKeyDown={event => {
            const toggle = mac ? event.metaKey : event.ctrlKey
            if (event.key !== "Enter" || (!event.shiftKey && !toggle)) return
            event.preventDefault()
            if ((event.metaKey || event.ctrlKey) && event.shiftKey) {
              selection.clear()
              onChatAction(session.id, "split", event.currentTarget, item)
            } else if (event.shiftKey) selection.selectRange(session.id)
            else selection.toggle(session.id)
          }}
          onClick={event => {
            if ((event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey) {
              selection.clear()
              onChatAction(session.id, "split", event.currentTarget, item)
            } else if (event.altKey && movable?.(session)) {
              onChatAction(session.id, "window", event.currentTarget, item)
            } else if (event.shiftKey) selection.selectRange(session.id)
            else if (mac ? event.metaKey : event.ctrlKey) selection.toggle(session.id)
            else {
              selection.open(session.id)
              selectSession(clickId, item)
            }
          }}>
          {selected && <span className="sr-only">Selected</span>}
          {inSplit && <span className="sr-only">Open in split view</span>}
          <span className={actionsBesideStatus ? "contents" : "flex min-w-0 flex-1 items-center gap-2"}>
            <ActivityRowText rows={lines} />
            {trailing}
          </span>
        </Button>
      </ThreadMenu>
      {shortcut && <Kbd className="absolute end-2 top-1/2 -translate-y-1/2 bg-sidebar-accent text-foreground">{mac ? "⌘" : "Ctrl"}{shortcut}</Kbd>}
      {(!temporary || showComplete) && <span className={cn(
        "flex shrink-0 text-muted-foreground",
        "[@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0",
        actionsOverTime && "[@media(hover:hover)]:absolute [@media(hover:hover)]:end-0",
        entry && actionsOverTime && "[@media(hover:hover)]:end-1",
        actionsBesideStatus && "relative col-start-3 row-start-1 me-1 self-center",
        inlineActions && "overflow-hidden [@media(hover:hover)]:w-0",
        inlineActions && !shortcut && (showComplete && !temporary
          ? "in-[html:not([data-preview-pointer])]:group-hover/chat:w-14 group-has-[:focus-visible]/chat:w-14 group-has-[[data-thread-menu-open]]/chat:w-14"
          : "in-[html:not([data-preview-pointer])]:group-hover/chat:w-7 group-has-[:focus-visible]/chat:w-7 group-has-[[data-thread-menu-open]]/chat:w-7"),
        !shortcut && "in-[html:not([data-preview-pointer])]:group-hover/chat:pointer-events-auto in-[html:not([data-preview-pointer])]:group-hover/chat:opacity-100 group-has-[:focus-visible]/chat:pointer-events-auto group-has-[:focus-visible]/chat:opacity-100 group-has-[[data-thread-menu-open]]/chat:opacity-100",
      )}>
        {!temporary && <IconButton className="shrink-0 hover:bg-transparent focus-visible:ring-inset group-data-pinned/chat:[&>svg]:fill-current"
          data-slot="sidebar-pin" label={`${pinned ? "Unpin" : "Pin"} ${title}`} title={pinned ? "Unpin" : "Pin"}
          onClick={event => {
            const keyboard = event.detail === 0
            togglePin()
            if (keyboard) requestAnimationFrame(() => {
              const row = document.getElementById(`${id}-chat-${session.id}`)
              const target = row?.querySelector<HTMLButtonElement>('[data-slot="sidebar-pin"]') ?? document.getElementById(`${id}-toggle-${projectKey(item)}`) ?? selection.sidebar.current
              target?.focus()
            })
          }}><Icon icon={PinIcon} size={14} /></IconButton>}
        {showComplete && <IconButton className="shrink-0 hover:bg-transparent focus-visible:ring-inset"
          data-slot="sidebar-complete" label={`Mark as completed · ${title}`} title="Mark as completed"
          onClick={event => complete([session.id], session.id, event.detail === 0)}><Icon icon={Tick02Icon} size={14} /></IconButton>}
      </span>}
    </li>}}</ChatHoverDetails>
  }

  function setExpanded(key: string, open: boolean) {
    selection.clear()
    update({ expandedProjects: open ? [...expandedProjects, key] : expandedProjects.filter(id => id !== key) })
  }

  return <aside ref={selection.sidebar} data-workspace-focus tabIndex={-1} className="@container flex h-full w-full min-w-0 flex-col bg-sidebar text-sidebar-foreground" aria-label="Project sidebar"
    onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || !selection.selected.size) return
      event.preventDefault()
      selection.clear()
    }}>
    <span className="sr-only" role="status">{selection.selected.size > 0 ? `${selection.selected.size} selected` : ""}</span>
    <SidebarHeader nativeOverlay={nativeOverlay} canGoBack={canGoBack} canGoForward={canGoForward} onBack={onBack} onForward={onForward}
      start={<IconButton
        className="size-7 shrink-0 rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        label="Hide sidebar"
        title={`Hide sidebar (${modifier}B)`}
        onClick={toggleSidebar}
      >
        <Icon icon={SidebarLeftIcon} size={16} />
      </IconButton>} />
    <header className="flex items-center gap-1 px-2.5 pt-2 pb-1">
      <Button className="h-[34px] w-full min-w-0 flex-1 justify-start gap-2 px-[9px] in-data-[density=compact]:h-7 [&>svg]:text-muted-foreground" variant="ghost" onClick={project ? addSession : browse} disabled={opening}>
        <Icon icon={project ? Add01Icon : FolderAddIcon} /><span>{project ? "New chat" : "Open project"}</span>
        {!project && <Kbd className={cn(sidebarShortcut, "@max-[230px]:hidden")}>{modifier} ⇧ O</Kbd>}
      </Button>
      {project && <IconButton label="New temporary chat" title="New temporary chat" onClick={temporarySession} disabled={opening}><Icon icon={Clock01Icon} /></IconButton>}
    </header>
    <ScrollEdges sidebar transcriptFade role="navigation" label={activityRows ? "Activity" : "Projects"} viewportClassName="scroll-py-6 px-2.5 py-2">
      {splitView && <section aria-label="Open in split view" className="mb-3">
        <div className="flex min-h-7 items-center justify-between ps-2 text-[length:12px] font-medium text-muted-foreground">
          <h2>Open in split view</h2>
          <IconButton label="Close split view" title="Close split view" onClick={splitView.closeAll}><Icon icon={Cancel01Icon} size={14} /></IconButton>
        </div>
        <ul className="space-y-0.5">
          {splitView.panes.map(({ pane, side, chat, active, close }) => {
            const title = chat.titleRenamed ? chat.title : chatTitleText(chat.title)
            const chatRunning = running.has(chat.id)
            const request = pendingApprovals.get(chat.id)
            const pending = request?.sending ? undefined : request?.approval
            const processing = chatRunning && !pending || runningSideChatParents.has(chat.id)
            const needsInput = Boolean(pending || planDecisions.has(chat.id) || waitingSideChatParents.has(chat.id))
            const sideLabel = side === "left" ? "Left" : "Right"
            return <li key={pane} data-slot="sidebar-split-row" data-current={active || undefined} className={cn(
              "group/split relative flex min-w-0 items-center rounded-lg",
              "data-current:bg-sidebar-accent data-current:text-sidebar-accent-foreground",
              "[&:not([data-current]):is(:focus-within)]:bg-[color-mix(in_srgb,var(--sidebar-accent)_75%,var(--sidebar))]",
              "hover:[&:not([data-current])]:bg-[color-mix(in_srgb,var(--sidebar-accent)_75%,var(--sidebar))]",
            )}>
              <Button type="button" variant="ghost" aria-current={active ? "page" : undefined}
                onClick={() => {
                  selection.clear()
                  splitView.focus(pane)
                }}
                className="h-[30px] w-full min-w-0 flex-1 justify-start gap-2 px-[9px] font-normal hover:bg-transparent aria-[current=page]:font-medium in-data-[density=compact]:h-7 [@media(hover:hover)]:group-hover/split:pe-7 [@media(hover:hover)]:group-has-[:focus-visible]/split:pe-7">
                <span className="min-w-0 flex-1 truncate text-start" title={title}>{title}</span>
                {(processing || needsInput) && <span role="img" aria-label={processing ? "Running" : "Needs attention"} className="grid size-4 shrink-0 place-items-center">
                  {processing ? <HeliosMark size={22} cubesOnly decorative loading /> : <Icon icon={HelpCircleIcon} size={14} className="text-(--attention)" />}
                </span>}
                <span className="shrink-0 text-[length:11px] font-normal text-muted-foreground [@media(hover:hover)]:group-hover/split:hidden [@media(hover:hover)]:group-has-[:focus-visible]/split:hidden">{sideLabel}</span>
              </Button>
              <IconButton label={`Close ${sideLabel.toLowerCase()} pane · ${title}`} title={`Close ${sideLabel.toLowerCase()} pane`} onClick={close}
                className="shrink-0 text-muted-foreground hover:bg-transparent focus-visible:ring-inset [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:absolute [@media(hover:hover)]:end-0 [@media(hover:hover)]:opacity-0 group-hover/split:pointer-events-auto group-hover/split:opacity-100 group-has-[:focus-visible]/split:pointer-events-auto group-has-[:focus-visible]/split:opacity-100">
                <Icon icon={Cancel01Icon} size={13} />
              </IconButton>
            </li>
          })}
        </ul>
      </section>}
      {activityRows ? <>
        {activityStatuses.map((group, index) => {
          const rows = activityRows.filter(row => row.status === group)
          if (!rows.length) return null
          const expanded = !collapsedActivityGroups.includes(group)
          const renderRow = (row: ActivityRow) => chatRow(row.project, row.chat, row)
          const listId = `${id}-activity-${index}`
          return <section key={group} aria-label={group}>
            <h2><button type="button" aria-expanded={expanded} aria-controls={listId}
              className={cn("flex min-h-[31px] w-full cursor-pointer items-center px-[9px] text-start text-[length:12px] font-medium text-muted-foreground hover:text-foreground focus-visible:text-foreground",
                !expanded && "text-foreground")}
              onClick={() => {
                selection.clear()
                update(current => ({ collapsedActivityGroups: current.collapsedActivityGroups.includes(group)
                  ? current.collapsedActivityGroups.filter(name => name !== group) : [...current.collapsedActivityGroups, group] }))
              }}>{group}</button></h2>
            <div id={listId} hidden={!expanded}>
              {expanded && (group === "Completed"
                ? <CompletedChats rows={rows} renderRow={renderRow} />
                : <ul>{rows.map(renderRow)}</ul>)}
            </div>
          </section>
        })}
        {!activityRows.length && <p className="px-[9px] py-2 text-xs text-muted-foreground">No chat activity yet</p>}
      </> : <>
      {[{ title: "Pinned", rows: pinnedRows }, { title: "Temporary", rows: temporaryRows }].map(({ title, rows }) => rows.length > 0 &&
        <section key={title} aria-label={`${title} chats`} className="mb-3">
          <div className="flex min-h-7 items-center justify-between ps-2 text-[length:12px] font-medium text-muted-foreground"><h2>{title}</h2></div>
          <ul>{rows.map(({ item, session }) => chatRow(item, session))}</ul>
        </section>)}
      <div className="flex min-h-7 items-center justify-between ps-2 text-[length:12px] font-medium text-muted-foreground">
        <h2>Projects</h2>
        {project && <IconButton label="Open project" onClick={browse} disabled={opening}><Icon icon={Add01Icon} size={14} /></IconButton>}
      </div>
      <ul className="space-y-0.5">
        {projects.map((item, index) => {
          const name = projectName(item)
          const key = projectKey(item)
          const open = expanded.has(key)
          const selected = project && projectKey(project) === key
          const chatListId = `${id}-project-${index}`
          const sessions = open ? recentSessions(item.sessions).filter(session => !pins.has(session.id) && !isTemporary(session) && !archived.has(session.id) && !sideChatParent(item, session)) : []
          return <li key={key}>
            <div className="group/project relative flex min-w-0 items-center rounded-lg hover:bg-muted has-[:focus-visible]:bg-muted has-[[data-project-menu][data-state=open]]:bg-muted [&_svg]:text-muted-foreground">
              <Button type="button" variant="ghost" className="h-8 w-full min-w-0 flex-1 justify-start gap-1.5 px-[9px] font-semibold hover:bg-transparent aria-expanded:bg-transparent" id={`${id}-toggle-${key}`} aria-current={selected ? "true" : undefined}
                aria-expanded={open} aria-controls={chatListId} onClick={() => {
                  setExpanded(key, !open)
                }}>
                <Icon icon={open ? FolderOpenIcon : Folder01Icon} />
                <span className="truncate">{name}</span>
              </Button>
              <ProjectMenu project={item} onAction={onProjectAction} newSession={newProjectSession} />
              <IconButton className={cn(projectActionClass,
                "group-has-[[data-project-menu][data-state=open]]/project:pointer-events-auto group-has-[[data-project-menu][data-state=open]]/project:opacity-100")} label={`New session in ${name}`} onClick={() => newProjectSession(item)}>
                <Icon icon={Add01Icon} />
              </IconButton>
            </div>
            <div id={chatListId} hidden={!open} className="ms-[22px] mt-0.5 mb-1.5">
              {open && (sessions.length ? <ul>{sessions.map(session => chatRow(item, session))}</ul> : item.sessions.some(chat => pins.has(chat.id) || isTemporary(chat)) ? null : <p className="px-[9px] py-1 text-[length:12px] text-muted-foreground">No chats yet</p>)}
            </div>
          </li>
        })}
      </ul>
      {archivedRows.length > 0 && <details><summary className="flex min-h-7 items-center justify-between ps-2 text-[length:12px] font-medium text-muted-foreground cursor-pointer">Archived chats</summary>
        <ul>{archivedRows.map(({ item, session }) => chatRow(item, session))}</ul>
      </details>}
      </>}
    </ScrollEdges>
    {(!connected || (!activityRows && currentHost)) && <footer className="mx-2.5 flex flex-col gap-1 py-2">
      <div className="flex min-h-[27px] items-center gap-2 px-[9px] text-[length:12px] text-muted-foreground">
        <SessionIndicator connected={connected} />
        {connected && currentHost && <Icon icon={ComputerTerminal01Icon} size={14} />}
        <span className="truncate">{connected ? `Execution on ${currentHost}` : "Runner disconnected"}</span>
      </div>
    </footer>}
  </aside>
}
