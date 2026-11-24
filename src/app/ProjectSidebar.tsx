import {
  Add01Icon, Clock01Icon, ComputerTerminal01Icon, Folder01Icon, FolderAddIcon, FolderOpenIcon,
  MoreHorizontalIcon, PinIcon, Settings01Icon, Edit03Icon, Delete02Icon, HelpCircleIcon,
} from "@hugeicons/core-free-icons"
import { ChatHoverDetails } from "./ChatHoverDetails"
import type { WorkspaceRunner } from "@/shared/runner"
import { DropdownMenu } from "radix-ui"
import { useContext, useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Kbd } from "@/components/ui/kbd"
import { IconButton } from "@/components/IconButton"
import { HeliosMark } from "@/components/HeliosMark"
import { projectKey, projectName, recentSessions, SessionStatus, sessionStatus, SessionTime, sideChatParent, ThreadMenu } from "@/features/Sessions"
import type { Project, Session, ThreadAction } from "@/features/Sessions"
import { usePreferences } from "@/shared/PreferencesProvider"
import { PendingApprovals } from "@/features/Hub/pendingApprovals"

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
      <IconButton ref={trigger} className="sidebar-project-menu" label={`More actions for ${projectName(project)}`}>
        <Icon icon={MoreHorizontalIcon} />
      </IconButton>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="workspace-menu sidebar-project-popover" data-slot="workspace-menu" side="right" align="start" sideOffset={5}>
        <DropdownMenu.Item onSelect={() => newSession(project)}><Icon icon={Add01Icon} />New session</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("settings")}><Icon icon={Settings01Icon} />Project settings</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("rename")}><Icon icon={Edit03Icon} />Rename project</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("folders")}><Icon icon={FolderAddIcon} />Add folders</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={() => select("delete")} className="text-destructive"><Icon icon={Delete02Icon} />Delete project…</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

type SidebarProps = {
  lastChatRun?: WorkspaceRunner["lastChatRun"]
  projects: Project[]
  project?: Project
  drafting: boolean
  opening: boolean
  running: ReadonlySet<string>
  remoteHost: (project: Project, session: Session) => string | undefined
  connected: boolean
  browse: () => void
  selectSession: (id: string, project: Project) => void
  temporarySession: () => void
  addSession: () => void
  newProjectSession: (project: Project) => void
  onProjectAction: OnProjectAction
  onChatAction: (id: string, action: ThreadAction, trigger: HTMLElement, project: Project) => void
  openSettings: () => void
}

export function ProjectSidebar({ lastChatRun, projects, project, drafting, opening, running, connected, remoteHost, browse, selectSession, temporarySession, addSession, newProjectSession, onProjectAction, onChatAction, openSettings }: SidebarProps) {
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"
  const pendingApprovals = useContext(PendingApprovals)
  const { preferences: { expandedProjects, pinnedChats, archivedChats, expiresAt }, update } = usePreferences()
  const id = useId()
  const [previewChat, setPreviewChat] = useState<string | null>(null)
  const current = project?.sessions.find(session => session.id === project.active)
  const currentHost = project && current && remoteHost(project, current)
  const expanded = new Set(expandedProjects)
  const archived = new Set(archivedChats)
  const archivedRows = projects.flatMap(item => item.sessions.filter(chat => archived.has(chat.id) && !sideChatParent(item, chat)).map(session => ({ item, session })))
  const pins = new Set(pinnedChats)

  const runningSideChatParents = new Set<string>()
  const waitingSideChatParents = new Set<string>()
  const pinnedRows = projects.flatMap(item => {
    for (const chat of item.sessions) {
      if (running.has(chat.id)) {
        const parent = sideChatParent(item, chat)
        const request = pendingApprovals.get(chat.id)
        if (parent) (request && !request.sending ? waitingSideChatParents : runningSideChatParents).add(parent.id)
      }
    }
    return recentSessions(item.sessions.filter(chat => pins.has(chat.id) && !archived.has(chat.id) && !sideChatParent(item, chat)))
      .map(session => ({ item, session }))
  })

  function chatRow(item: Project, session: Session) {
    const host = remoteHost(item, session)
    const pinned = pins.has(session.id)
    const isCurrent = !drafting && project && projectKey(project) === projectKey(item) && project.active === session.id
    const chatRunning = running.has(session.id)
    const request = pendingApprovals.get(session.id)
    const pending = request?.sending ? undefined : request?.approval
    const processing = chatRunning && !pending || runningSideChatParents.has(session.id)
    const activity = processing ? chatRunning && !pending ? "Running" : "Side chat running"
      : pending ? pending.questions ? "Waiting for your answer" : "Waiting for approval"
      : waitingSideChatParents.has(session.id) ? "Side chat waiting for a response" : undefined
    const status = sessionStatus(session, chatRunning)
    const togglePin = () => update({ pinnedChats: pinned ? pinnedChats.filter(id => id !== session.id) : [...pinnedChats, session.id] })
    return <ChatHoverDetails key={session.id} project={item} session={session} lastChatRun={lastChatRun}
      open={previewChat === session.id} onOpenChange={open => {
        setPreviewChat(current => open ? session.id : current === session.id ? null : current)
      }}><li id={`${id}-chat-${session.id}`} className="sidebar-chat-row" data-current={isCurrent || undefined} data-pinned={pinned || undefined}>
      <ThreadMenu archived={archived.has(session.id)} closeable={item.tabs.includes(session.id)} pin={{ pinned, toggle: togglePin }}
        onAction={(action, trigger) => onChatAction(session.id, action, trigger, item)}>
        <Button variant="ghost" className="sidebar-chat" type="button" aria-current={isCurrent ? "page" : undefined} aria-keyshortcuts="Shift+F10"
          onClick={() => selectSession(session.id, item)}>
          {!chatRunning && status.tone !== "neutral" && <SessionStatus session={session} running={false} dotOnly />}
          {expiresAt[session.id] && <span role="img" aria-label="Temporary chat" title="Temporary chat"><Icon icon={Clock01Icon} size={14} /></span>}
          {host && <span className="inline-flex shrink-0" role="img" aria-label={`Execution on ${host}`}><Icon icon={ComputerTerminal01Icon} size={14} /></span>}
          <span className="sidebar-chat-name">
            <span className="block truncate">{session.title}</span>
            {pinned && <small className="block truncate text-muted-foreground">{projectName(item)}</small>}
          </span>
          {activity ? <span role="img" aria-label={activity} title={activity} className="grid size-6 shrink-0 place-items-center">
            {processing ? <HeliosMark size={24} cubesOnly decorative loading /> : <Icon icon={HelpCircleIcon} size={15} />}
          </span> : <SessionTime timestamp={session.updatedAt} />}
        </Button>
      </ThreadMenu>
      <IconButton className="sidebar-pin" label={`${pinned ? "Unpin" : "Pin"} ${session.title}`}
        onClick={event => {
          const keyboard = event.detail === 0
          togglePin()
          if (keyboard) requestAnimationFrame(() => {
            const row = document.getElementById(`${id}-chat-${session.id}`)
            const target = row?.querySelector<HTMLButtonElement>(".sidebar-pin") ?? document.getElementById(`${id}-toggle-${projectKey(item)}`)
            target?.focus()
          })
        }}><Icon icon={PinIcon} size={14} /></IconButton>
    </li></ChatHoverDetails>
  }

  function setExpanded(key: string, legacyKey: string, open: boolean) {
    update({ expandedProjects: open ? [...expandedProjects, key] : expandedProjects.filter(id => id !== key && id !== legacyKey) })
  }

  return <aside className="workspace-sidebar" aria-label="Project sidebar">
    <header className="sidebar-actions">
      <Button className="sidebar-command" variant="ghost" onClick={project ? addSession : browse} disabled={opening}>
        <Icon icon={project ? Add01Icon : FolderAddIcon} /><span>{project ? "New session" : "Open project"}</span>
        {!project && <Kbd>{modifier} ⇧ O</Kbd>}
      </Button>
      {project && <IconButton label="New temporary chat" title="New temporary chat" onClick={temporarySession} disabled={opening}><Icon icon={Clock01Icon} /></IconButton>}
    </header>
    <nav className="project-navigation" aria-label="Projects">
      {pinnedRows.length > 0 && <section aria-label="Pinned chats" className="mb-3">
        <div className="sidebar-list-heading"><h2>Pinned</h2></div>
        <ul>{pinnedRows.map(({ item, session }) => chatRow(item, session))}</ul>
      </section>}
      <div className="sidebar-list-heading">
        <h2>Projects</h2>
        {project && <IconButton label="Open project" onClick={browse} disabled={opening}><Icon icon={Add01Icon} size={14} /></IconButton>}
      </div>
      <ul className="sidebar-projects">
        {projects.map((item, index) => {
          const name = projectName(item)
          const key = projectKey(item)
          const legacyKey = (item.hostId ?? "local") === "local" ? item.directory : key
          const open = expanded.has(key) || expanded.has(legacyKey)
          const selected = project && projectKey(project) === key
          const chatListId = `${id}-project-${index}`
          const sessions = open ? recentSessions(item.sessions).filter(session => !pins.has(session.id) && !archived.has(session.id) && !sideChatParent(item, session)) : []
          return <li key={key}>
            <div className="sidebar-project">
              <Button type="button" variant="ghost" className="sidebar-project-toggle" id={`${id}-toggle-${key}`} aria-current={selected ? "true" : undefined}
                aria-expanded={open} aria-controls={chatListId} onClick={() => {
                  setExpanded(key, legacyKey, !open)
                }}>
                <Icon icon={open ? FolderOpenIcon : Folder01Icon} />
                <span className="truncate">{name}</span>
              </Button>
              <ProjectMenu project={item} onAction={onProjectAction} newSession={newProjectSession} />
              <IconButton className="sidebar-project-new-session" label={`New session in ${name}`} onClick={() => newProjectSession(item)}>
                <Icon icon={Add01Icon} />
              </IconButton>
            </div>
            <div id={chatListId} hidden={!open} className="sidebar-project-chats">
              {open && (sessions.length ? <ul>{sessions.map(session => chatRow(item, session))}</ul> : item.sessions.some(chat => pins.has(chat.id)) ? null : <p className="sidebar-empty">No chats yet</p>)}
            </div>
          </li>
        })}
      </ul>
      {archivedRows.length > 0 && <details><summary className="sidebar-list-heading cursor-pointer">Archived chats</summary>
        <ul>{archivedRows.map(({ item, session }) => chatRow(item, session))}</ul>
      </details>}
    </nav>
    <footer className="workspace-sidebar-footer">
      {(!connected || currentHost) && <div className="sidebar-runner">
        <span className="session-status" data-tone={connected ? "success" : "neutral"}><span className="status-dot" aria-hidden="true" /></span>
        {connected && currentHost && <Icon icon={ComputerTerminal01Icon} size={14} />}
        <span className="truncate">{connected ? `Execution on ${currentHost}` : "Runner disconnected"}</span>
      </div>}
      <Button className="sidebar-command sidebar-settings" variant="ghost" onClick={openSettings} aria-keyshortcuts="Meta+, Control+,">
        <Icon icon={Settings01Icon} /><span>Settings</span><Kbd aria-hidden="true">{modifier} ,</Kbd>
      </Button>
    </footer>
  </aside>
}
