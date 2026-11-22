import {
  Add01Icon, ArrowDown01Icon, ArrowRight01Icon, ComputerTerminal01Icon, Folder01Icon, FolderAddIcon,
  MessageMultiple01Icon, Search01Icon, Settings01Icon, SidebarLeftIcon, SidebarRightIcon, Tick02Icon,
} from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useLayoutEffect, useRef } from "react"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { GitMenu } from "@/features/Workbench"
import type { WorkingTree } from "@/features/Workbench"
import { Kbd } from "@/components/ui/kbd"
import { TitlebarBrand } from "@/components/HeliosMark"
import { IconButton } from "@/components/IconButton"
import { projectName, recentSessions, SessionStatus, sessionStatus, SessionTime, sideChatParent, ThreadMenu } from "@/features/Sessions"
import type { Project, Session, ThreadAction } from "@/features/Sessions"

type ChatAction = (id: string, action: ThreadAction, trigger: HTMLElement) => void

function MenuContent({ align = "end", children }: { align?: "start" | "end"; children: ReactNode }) {
  return <DropdownMenu.Portal>
    <DropdownMenu.Content className="workspace-menu" data-slot="workspace-menu" align={align} sideOffset={5}>
      {children}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
}

type TitlebarProps = {
  workspaceKey?: string
  computerSelector?: ReactNode
  project?: Project
  session?: Session
  workingTree: WorkingTree
  running: boolean
  loading: boolean
  sidebar: boolean
  nativeOverlay: boolean
  sidePane: boolean
  terminal: boolean
  sideChats: Session[]
  openSideChat: (id: string) => void
  onSideChatAction: ChatAction
  toggleSidebar: () => void
  toggleSidePane: () => void
  toggleTerminal: () => void
}

export function Titlebar({ workspaceKey, computerSelector, project, session, workingTree, running, loading, sidebar, nativeOverlay, sidePane, terminal, sideChats, openSideChat, onSideChatAction, toggleSidebar, toggleSidePane, toggleTerminal }: TitlebarProps) {
  const chat = session && (session.importInfo || session.turns.length || session.title !== "New session") ? session : undefined
  const title = chat?.title ?? (project ? "Sessions" : "Workspace")
  const titleClip = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const clip = titleClip.current
    const text = clip?.firstElementChild
    if (!clip || !text) return
    const update = () => clip.toggleAttribute("data-overflow", clip.scrollWidth > clip.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(clip)
    observer.observe(text)
    return () => observer.disconnect()
  }, [title])

  return <header className="titlebar app-titlebar" data-mac={nativeOverlay || undefined} data-tauri-drag-region={nativeOverlay || undefined}>
    <div className="titlebar-start" data-tauri-drag-region={nativeOverlay || undefined}>
      <IconButton label={sidebar ? "Hide project sidebar" : "Show project sidebar"} tooltip={false} onClick={toggleSidebar}>
        <Icon icon={SidebarLeftIcon} />
      </IconButton>
      <div className="workspace-location" data-tauri-drag-region={nativeOverlay || undefined}>
        {project && <>
          <span className="truncate" title={project.directory}>{projectName(project.directory)}</span>
          <Icon icon={ArrowRight01Icon} size={14} />
        </>}
        <span ref={titleClip} className="titlebar-chat-title" title={chat?.title} aria-current={chat ? "page" : undefined}><span>{title}</span></span>
      </div>
    </div>
    <TitlebarBrand nativeOverlay={nativeOverlay} loading={loading || running || workingTree.busy} />
    <div className="titlebar-actions">
      {computerSelector}
      {project && workingTree.data?.repository && <GitMenu key={`${project.directory}:${workspaceKey ?? "default"}`} directory={project.directory} workingTree={workingTree} running={running} />}
      {sideChats.length > 0 && <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild><IconButton label="Side chats" tooltip={false}><Icon icon={MessageMultiple01Icon} /></IconButton></DropdownMenu.Trigger>
        <MenuContent>
          <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Side chats</DropdownMenu.Label>
          {sideChats.map(chat => <ThreadMenu key={chat.id} closeable={false} onAction={(action, trigger) => onSideChatAction(chat.id, action, trigger)}><DropdownMenu.Item onSelect={() => openSideChat(chat.id)}>
            <span className="wrap-anywhere">{chat.title}</span>
          </DropdownMenu.Item></ThreadMenu>)}
        </MenuContent>
      </DropdownMenu.Root>}
      <IconButton label="Toggle terminal" tooltip={false} aria-pressed={terminal} disabled={!session} onClick={toggleTerminal}><Icon icon={ComputerTerminal01Icon} /></IconButton>
      {session &&
        <IconButton label="Toggle workbench" tooltip={false} aria-pressed={sidePane} onClick={toggleSidePane}><Icon icon={SidebarRightIcon} /></IconButton>
      }
    </div>
  </header>
}

type SidebarProps = {
  projects: Project[]
  project?: Project
  opening: boolean
  running: ReadonlySet<string>
  remoteHost: (session: Session) => string | undefined
  connected: boolean
  browse: () => void
  selectProject: (directory: string) => void
  selectSession: (id: string) => void
  addSession: () => void
  search: () => void
  onChatAction: ChatAction
  openSettings: () => void
}

export function Sidebar({ projects, project, opening, running, connected, remoteHost, browse, selectProject, selectSession, addSession, search, onChatAction, openSettings }: SidebarProps) {
  const modifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl"
  const sessions = recentSessions(project?.sessions ?? []).filter(session => !sideChatParent(project, session))
  const current = sessions.find((session) => session.id === project?.active)
  const currentHost = current && remoteHost(current)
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
      <div className="sidebar-actions">
        <Button className="sidebar-command" data-current={current?.title === "New session" && !current.turns.length || undefined}
          variant="ghost" onClick={project ? addSession : browse} disabled={opening}>
          <Icon icon={project ? Add01Icon : FolderAddIcon} /><span>{project ? "New session" : "Open project"}</span>
          <Kbd>{project ? modifier + " T" : modifier + " ⇧ O"}</Kbd>
        </Button>
        <Button className="sidebar-command" variant="ghost" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K"
          onMouseDown={(event) => { if (event.button === 0) event.preventDefault() }} onClick={search}>
          <Icon icon={Search01Icon} /><span>Search sessions</span><Kbd>{modifier} K</Kbd>
        </Button>
      </div>
    </header>
    <div className="project-navigation no-scrollbar">
      {projects.length > 0 && <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <Button variant="outline" className="project-picker" aria-label={project ? "Switch project, " + projectName(project.directory) : "Choose project"}>
            <Icon icon={Folder01Icon} />
            <span className="truncate">{project ? projectName(project.directory) : "Choose project"}</span>
            <Icon icon={ArrowDown01Icon} className="ml-auto" />
          </Button>
        </DropdownMenu.Trigger>
        <MenuContent align="start">
          <DropdownMenu.RadioGroup value={project?.directory ?? ""} onValueChange={selectProject}>
            {projects.filter(item => item.registration !== "suggested").map((item) => <DropdownMenu.RadioItem key={item.directory} value={item.directory} aria-description={item.directory}>
              <span className="truncate">{projectName(item.directory)}</span><DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
          {projects.some(item => item.registration === "suggested") && <DropdownMenu.Group>
            <DropdownMenu.Separator />
            <DropdownMenu.Label className="px-2 py-1 text-xs text-muted-foreground">Suggested projects</DropdownMenu.Label>
            {projects.filter(item => item.registration === "suggested").map(item => <DropdownMenu.Item key={item.directory} onSelect={() => selectProject(item.directory)} aria-description={item.directory}>
              <span className="min-w-0 flex-1 truncate">{projectName(item.directory)}</span><span>Add</span>
            </DropdownMenu.Item>)}
          </DropdownMenu.Group>}
          <DropdownMenu.Separator />
          <DropdownMenu.Item disabled={opening} onSelect={browse}><Icon icon={FolderAddIcon} />Open project…</DropdownMenu.Item>
        </MenuContent>
      </DropdownMenu.Root>}
      {groups.filter((group) => group.sessions.length > 0).map((group) => <section key={group.label} className="sidebar-sessions" aria-label={group.label + " sessions"}>
        <h2>{group.label}</h2>
        <ul>{group.sessions.map((session) => {
          const host = remoteHost(session)
          return <li key={session.id}>
            <ThreadMenu closeable={project?.tabs.includes(session.id) ?? false} onAction={(action, trigger) => onChatAction(session.id, action, trigger)}>
              <Button variant="ghost" className="sidebar-chat" type="button"
                aria-current={project?.active === session.id ? "page" : undefined} onClick={() => selectSession(session.id)}>
                <SessionStatus session={session} running={running.has(session.id)} dotOnly />
                {host && <span className="inline-flex shrink-0" role="img" aria-label={`Execution on ${host}`} title={`Execution on ${host}`}><Icon icon={ComputerTerminal01Icon} size={14} /></span>}
                <span className="sidebar-chat-name truncate">{session.title}</span>
                <SessionTime timestamp={session.updatedAt} tooltip={false} />
              </Button>
            </ThreadMenu>
          </li>
        })}</ul>
      </section>)}
    </div>
    <footer className="workspace-sidebar-footer">
      {(!connected || currentHost) && <div className="sidebar-runner">
        <span className="session-status" data-tone={connected ? "success" : "neutral"}><span className="status-dot" aria-hidden="true" /></span>
        {connected && currentHost && <Icon icon={ComputerTerminal01Icon} size={14} />}
        <span className="truncate" title={currentHost}>{connected ? `Execution on ${currentHost}` : "Runner disconnected"}</span>
      </div>}
      <Button className="sidebar-command sidebar-settings" variant="ghost" onClick={openSettings} aria-keyshortcuts="Meta+, Control+,">
        <Icon icon={Settings01Icon} /><span>Settings</span><Kbd aria-hidden="true">{modifier} ,</Kbd>
      </Button>
    </footer>
  </aside>
}
