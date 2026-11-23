import {
  Add01Icon, ComputerTerminal01Icon, Folder01Icon, FolderAddIcon, FolderOpenIcon,
  MoreHorizontalIcon, PinIcon, Settings01Icon, Edit03Icon, Delete02Icon,
} from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useId, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Kbd } from "@/components/ui/kbd"
import { IconButton } from "@/components/IconButton"
import { HeliosMark } from "@/components/HeliosMark"
import { projectKey, projectName, recentSessions, SessionStatus, sessionStatus, SessionTime, sideChatParent, ThreadMenu } from "@/features/Sessions"
import type { Project, Session, ThreadAction } from "@/features/Sessions"
import { usePreferences } from "@/shared/PreferencesProvider"

type ProjectAction = "rename" | "folders" | "delete"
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
      <DropdownMenu.Content className="workspace-menu sidebar-project-popover" data-slot="workspace-menu" align="end" sideOffset={5}>
        <DropdownMenu.Item onSelect={() => newSession(project)}><Icon icon={Add01Icon} />New session</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("rename")}><Icon icon={Edit03Icon} />Rename project</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => select("folders")}><Icon icon={FolderAddIcon} />Add folders</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={() => select("delete")} className="text-destructive"><Icon icon={Delete02Icon} />Delete project…</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

type SidebarProps = {
  projects: Project[]
  project?: Project
  drafting: boolean
  opening: boolean
  running: ReadonlySet<string>
  remoteHost: (project: Project, session: Session) => string | undefined
  connected: boolean
  browse: () => void
  selectSession: (id: string, project: Project) => void
  addSession: () => void
  newProjectSession: (project: Project) => void
  onProjectAction: OnProjectAction
  onChatAction: (id: string, action: ThreadAction, trigger: HTMLElement, project: Project) => void
  openSettings: () => void
}

export function ProjectSidebar({ projects, project, drafting, opening, running, connected, remoteHost, browse, selectSession, addSession, newProjectSession, onProjectAction, onChatAction, openSettings }: SidebarProps) {
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"
  const { preferences: { expandedProjects, pinnedChats }, update } = usePreferences()
  const id = useId()
  const current = project?.sessions.find(session => session.id === project.active)
  const currentHost = project && current && remoteHost(project, current)
  const expanded = new Set(expandedProjects)
  const pins = new Set(pinnedChats)

  function setExpanded(key: string, legacyKey: string, open: boolean) {
    update({ expandedProjects: open ? [...expandedProjects, key] : expandedProjects.filter(id => id !== key && id !== legacyKey) })
  }

  return <aside className="workspace-sidebar" aria-label="Project sidebar">
    <header className="sidebar-actions">
      <Button className="sidebar-command" data-current={drafting || undefined} variant="ghost" onClick={project ? addSession : browse} disabled={opening}>
        <Icon icon={project ? Add01Icon : FolderAddIcon} /><span>{project ? "New session" : "Open project"}</span>
        {!project && <Kbd>{modifier} ⇧ O</Kbd>}
      </Button>
    </header>
    <nav className="project-navigation" aria-label="Projects">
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
          const runningSideChatParents = new Set<string>()
          if (open) for (const chat of item.sessions) {
            if (!running.has(chat.id)) continue
            const parent = sideChatParent(item, chat)
            if (parent) runningSideChatParents.add(parent.id)
          }
          const sessions = open ? recentSessions(item.sessions).filter(session => !sideChatParent(item, session))
            .sort((a, b) => Number(pins.has(b.id)) - Number(pins.has(a.id))) : []
          return <li key={key}>
            <div className="sidebar-project">
              <Button type="button" variant="ghost" className="sidebar-project-toggle" aria-current={selected ? "true" : undefined}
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
              {open && (sessions.length ? <ul>{sessions.map(session => {
                const host = remoteHost(item, session)
                const pinned = pins.has(session.id)
                const isCurrent = selected && project.active === session.id
                const chatRunning = running.has(session.id)
                const activity = chatRunning ? "Running" : runningSideChatParents.has(session.id) ? "Side chat running" : undefined
                const status = sessionStatus(session, chatRunning)
                const togglePin = () => update({ pinnedChats: pinned ? pinnedChats.filter(id => id !== session.id) : [...pinnedChats, session.id] })
                return <li key={session.id} className="sidebar-chat-row" data-current={isCurrent || undefined} data-pinned={pinned || undefined}>
                  <ThreadMenu closeable={item.tabs.includes(session.id)} pin={{ pinned, toggle: togglePin }}
                    onAction={(action, trigger) => onChatAction(session.id, action, trigger, item)}>
                    <Button variant="ghost" className="sidebar-chat" type="button" aria-current={isCurrent ? "page" : undefined}
                      onClick={() => selectSession(session.id, item)}>
                      {!chatRunning && status.tone !== "neutral" && <SessionStatus session={session} running={false} dotOnly />}
                      {host && <span className="inline-flex shrink-0" role="img" aria-label={`Execution on ${host}`}><Icon icon={ComputerTerminal01Icon} size={14} /></span>}
                      <span className="sidebar-chat-name truncate">{session.title}</span>
                      {activity ? <span role="img" aria-label={activity} title={activity} className="shrink-0"><HeliosMark size={24} cubesOnly decorative loading /></span> : <SessionTime timestamp={session.updatedAt} />}
                    </Button>
                  </ThreadMenu>
                  <IconButton className="sidebar-pin" label={`${pinned ? "Unpin" : "Pin"} ${session.title}`}
                    onClick={event => {
                      const button = event.currentTarget
                      togglePin()
                      requestAnimationFrame(() => { if (document.activeElement === document.body) button.focus() })
                    }}><Icon icon={PinIcon} size={14} /></IconButton>
                </li>
              })}</ul> : <p className="sidebar-empty">No chats yet</p>)}
            </div>
          </li>
        })}
      </ul>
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
