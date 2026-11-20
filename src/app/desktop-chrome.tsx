import {
  Add01Icon, ArrowDown01Icon, ArrowRight01Icon, ComputerTerminal01Icon, Folder01Icon, FolderAddIcon,
  GitBranchIcon, MoreHorizontalIcon, Search01Icon, SidebarLeftIcon, SidebarRightIcon, Tick02Icon,
} from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useRef } from "react"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Kbd } from "@/components/ui/kbd"
import { HeliosMark } from "@/components/helios-mark"
import { IconButton } from "@/components/icon-button"
import { projectName, recentSessions, SessionStatus, sessionStatus, SessionTime, ThreadMenu } from "@/features/sessions"
import type { Project, Session, ThreadAction } from "@/features/sessions"

type ChatAction = (id: string, action: ThreadAction, trigger: HTMLElement) => void

function MenuContent({ align = "end", children }: { align?: "start" | "end"; children: ReactNode }) {
  return <DropdownMenu.Portal>
    <DropdownMenu.Content className="workspace-menu" data-slot="workspace-menu" align={align} sideOffset={5}>
      {children}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
}

type TitlebarProps = {
  project?: Project
  session?: Session
  branch?: string
  sidebar: boolean
  nativeOverlay: boolean
  sidePane: boolean
  terminal: boolean
  toggleSidebar: () => void
  toggleSidePane: () => void
  toggleTerminal: () => void
  add: () => void
  select: (id: string) => void
  search: () => void
  onChatAction: ChatAction
  openSettings: () => void
}

export function Titlebar({ project, session, branch, sidebar, nativeOverlay, sidePane, terminal, toggleSidebar, toggleSidePane, toggleTerminal, add, select, search, onChatAction, openSettings }: TitlebarProps) {
  const started = Boolean(session?.turns.length)
  const openSessions = project?.tabs.flatMap((id) => project.sessions.find((item) => item.id === id) ?? []) ?? []
  const optionsTrigger = useRef<HTMLButtonElement>(null)

  function sessionAction(action: ThreadAction) {
    const trigger = optionsTrigger.current
    if (session && trigger) requestAnimationFrame(() => onChatAction(session.id, action, trigger))
  }

  return <header className="titlebar" data-mac={nativeOverlay && !sidebar || undefined} data-tauri-drag-region={nativeOverlay || undefined}>
    {!sidebar && <IconButton label="Show project sidebar" tooltip={false} onClick={toggleSidebar}><Icon icon={SidebarLeftIcon} /></IconButton>}
    <div className="workspace-location" data-tauri-drag-region={nativeOverlay || undefined}>
      {project && <>
        <span className="truncate" title={project.directory}>{projectName(project.directory)}</span>
        <Icon icon={ArrowRight01Icon} size={14} />
      </>}
      <span>{project ? started ? "Session" : "Sessions" : "Workspace"}</span>
    </div>
    <div className="window-drag" data-tauri-drag-region={nativeOverlay || undefined} />
    <div className="titlebar-actions">
      {!started && branch && <span className="workspace-branch" title={branch}><Icon icon={GitBranchIcon} size={14} /><span className="truncate">{branch}</span></span>}
      <IconButton label="Toggle terminal" tooltip={false} aria-pressed={terminal} disabled={!session} onClick={toggleTerminal}><Icon icon={ComputerTerminal01Icon} /></IconButton>
      {session &&
        <IconButton label="Toggle workbench" tooltip={false} aria-pressed={sidePane} onClick={toggleSidePane}><Icon icon={SidebarRightIcon} /></IconButton>
      }
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><IconButton ref={optionsTrigger} label="Workspace options"><Icon icon={MoreHorizontalIcon} /></IconButton></DropdownMenu.Trigger>
        <MenuContent>
          <DropdownMenu.Item onSelect={add}>{project ? "New session" : "Open project"}</DropdownMenu.Item>
          {!sidebar && <DropdownMenu.Item onSelect={() => requestAnimationFrame(search)}>Search sessions</DropdownMenu.Item>}
          {openSessions.length > 0 && <>
            <DropdownMenu.Separator />
            <DropdownMenu.Label>Open sessions</DropdownMenu.Label>
            <DropdownMenu.RadioGroup value={session?.id ?? ""} onValueChange={select}>
              {openSessions.map((entry) => <DropdownMenu.RadioItem key={entry.id} value={entry.id} title={entry.title}>
                <span className="truncate">{entry.title}</span><DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>)}
            </DropdownMenu.RadioGroup>
            <DropdownMenu.Separator />
          </>}
          {session && <>
            <DropdownMenu.Item onSelect={() => sessionAction("close")}>Close session</DropdownMenu.Item>
            <DropdownMenu.Item onSelect={() => sessionAction("rename")}>Rename session…</DropdownMenu.Item>
            <DropdownMenu.Item onSelect={() => sessionAction("delete")}>Delete session…</DropdownMenu.Item>
            <DropdownMenu.Separator />
          </>}
          <DropdownMenu.Item onSelect={() => requestAnimationFrame(openSettings)}>Settings</DropdownMenu.Item>
        </MenuContent>
      </DropdownMenu.Root>
    </div>
  </header>
}

type SidebarProps = {
  projects: Project[]
  project?: Project
  opening: boolean
  nativeOverlay: boolean
  running: ReadonlySet<string>
  connected: boolean
  browse: () => void
  selectProject: (directory: string) => void
  selectSession: (id: string) => void
  addSession: () => void
  search: () => void
  toggle: () => void
  onChatAction: ChatAction
  openSettings: () => void
}

export function Sidebar({ projects, project, opening, nativeOverlay, running, connected, browse, selectProject, selectSession, addSession, search, toggle, onChatAction, openSettings }: SidebarProps) {
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"
  const sessions = recentSessions(project?.sessions ?? [])
  const current = sessions.find((session) => session.id === project?.active)
  const active = sessions.filter((session) => {
    const { tone } = sessionStatus(session, running.has(session.id))
    return tone === "running" || tone === "success"
  })
  const activeIds = new Set(active.map((session) => session.id))
  const groups = [
    { label: "Active", sessions: active },
    { label: "Recent", sessions: sessions.filter((session) => !activeIds.has(session.id) && (session.id !== project?.active || session.turns.length > 0 || session.title !== "New session")) },
  ]

  return <aside className="workspace-sidebar" aria-label="Project sidebar">
    <header>
      <div className="sidebar-brand" data-mac={nativeOverlay || undefined} data-tauri-drag-region={nativeOverlay || undefined}>
        <HeliosMark /><strong>Helios</strong>
        <IconButton label="Hide project sidebar" tooltip={false} className="ml-auto" onClick={toggle}><Icon icon={SidebarLeftIcon} /></IconButton>
      </div>
      <div className="sidebar-actions">
        <Button className="sidebar-command" data-current={current?.title === "New session" && !current.turns.length || undefined}
          variant="ghost" onClick={project ? addSession : browse} disabled={opening}>
          <Icon icon={project ? Add01Icon : FolderAddIcon} /><span>{project ? "New session" : "Open project"}</span>
          <Kbd>{project ? modifier + " T" : modifier + " ⇧ O"}</Kbd>
        </Button>
        <Button className="sidebar-command" variant="ghost" onClick={search} aria-keyshortcuts="Meta+K Control+K">
          <Icon icon={Search01Icon} /><span>Search sessions</span><Kbd>{modifier} K</Kbd>
        </Button>
      </div>
    </header>
    <div className="project-navigation no-scrollbar">
      {projects.length > 0 && <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="outline" className="project-picker" aria-label={project ? "Switch project, " + projectName(project.directory) : "Choose project"}>
            <Icon icon={Folder01Icon} />
            <span className="truncate">{project ? projectName(project.directory) : "Choose project"}</span>
            <Icon icon={ArrowDown01Icon} className="ml-auto" />
          </Button>
        </DropdownMenu.Trigger>
        <MenuContent align="start">
          <DropdownMenu.RadioGroup value={project?.directory ?? ""} onValueChange={selectProject}>
            {projects.map((item) => <DropdownMenu.RadioItem key={item.directory} value={item.directory} aria-description={item.directory}>
              <span className="truncate">{projectName(item.directory)}</span><DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.Item disabled={opening} onSelect={browse}><Icon icon={FolderAddIcon} />Open project…</DropdownMenu.Item>
        </MenuContent>
      </DropdownMenu.Root>}
      {groups.filter((group) => group.sessions.length > 0).map((group) => <section key={group.label} className="sidebar-sessions" aria-label={group.label + " sessions"}>
        <h2>{group.label}</h2>
        <ul>{group.sessions.map((session) => <li key={session.id}>
          <ThreadMenu closeable={project?.tabs.includes(session.id) ?? false} onAction={(action, trigger) => onChatAction(session.id, action, trigger)}>
            <Button variant="ghost" className="sidebar-chat" type="button"
              aria-current={project?.active === session.id ? "page" : undefined} onClick={() => selectSession(session.id)}>
              <SessionStatus session={session} running={running.has(session.id)} dotOnly />
              <span className="sidebar-chat-name truncate">{session.title}</span>
              <SessionTime timestamp={session.updatedAt} tooltip={false} />
            </Button>
          </ThreadMenu>
        </li>)}</ul>
      </section>)}
    </div>
    <footer className="workspace-sidebar-footer">
      <div className="sidebar-runner">
        <span className="session-status" data-tone={connected ? "success" : "neutral"}><span className="status-dot" aria-hidden="true" /></span>
        <span>{connected ? "Local runner connected" : "Runner disconnected"}</span>
      </div>
      <Button className="sidebar-command" variant="ghost" onClick={openSettings}>
        <Icon icon={MoreHorizontalIcon} /><span>Settings</span><Kbd>{modifier} ,</Kbd>
      </Button>
    </footer>
  </aside>
}
