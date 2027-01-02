import { localWeb } from "@/shared/localWeb"
import {
  ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, Clock01Icon, FolderAddIcon,
  MessageMultiple01Icon, MoreHorizontalIcon, Settings01Icon, SidebarLeftIcon, SidebarRightIcon, Tick02Icon,
} from "@hugeicons/core-free-icons"
import { useRef, useState } from "react"
import type { ReactNode, Ref } from "react"
import { DropdownMenu } from "radix-ui"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { TitlebarNotices } from "@/components/TitlebarNotices"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { FadingText } from "@/components/FadingText"
import { projectKey, projectName, SessionTime, summaryOf, ThreadMenuItems } from "@/features/Sessions"
import type { Project, Session, ThreadAction, ThreadMenuOptions } from "@/features/Sessions"
import { cn } from "@/lib/utils"

export const navButtonClass = "size-7 shrink-0 rounded-md text-muted-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
const historyButtonClass = `${navButtonClass} hover:bg-transparent disabled:bg-transparent`

export function NavHistoryButtons({ canGoBack, canGoForward, onBack, onForward }: {
  canGoBack: boolean
  canGoForward: boolean
  onBack: () => void
  onForward: () => void
}) {
  const mac = navigator.platform.startsWith("Mac")
  return <div className="flex shrink-0 items-center gap-0.5">
    <IconButton className={historyButtonClass} label="Back" title={`Back (${mac ? "⌘[" : "Ctrl+["})`} disabled={!canGoBack} onClick={onBack}>
      <Icon icon={ArrowLeft01Icon} size={15} />
    </IconButton>
    <IconButton className={historyButtonClass} label="Forward" title={`Forward (${mac ? "⌘]" : "Ctrl+]"})`} disabled={!canGoForward} onClick={onForward}>
      <Icon icon={ArrowRight01Icon} size={15} />
    </IconButton>
  </div>
}

export function ProjectBreadcrumbPicker({
  projects,
  project,
  onSelectProject,
  onProjectSettings,
  onOpenProject,
  pill = false,
}: {
  projects: Project[]
  project?: Project
  onSelectProject: (project: Project) => void
  onProjectSettings?: (project: Project) => void
  onOpenProject?: () => void
  pill?: boolean
}) {
  const currentKey = project ? projectKey(project) : undefined
  const label = project ? projectName(project) : "Select project"
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <button
        type="button"
        aria-label={`Project menu, ${label}`}
        className={cn(
          "inline-flex max-w-[22ch] min-w-0 shrink-0 items-center gap-1 rounded-full text-[length:13px] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
          pill
            ? "h-7 px-1.5 text-muted-foreground hover:text-foreground"
            : "px-1 py-0.5 text-muted-foreground hover:text-foreground",
        )}
      >
        <span className="truncate">{label}</span>
        <Icon icon={ArrowDown01Icon} size={13} className="shrink-0 opacity-75" />
      </button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <WorkspaceMenu variant="project" align="start" sideOffset={6} className="border-border/30">
        {projects.length > 0 && <>
          <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Projects</DropdownMenu.Label>
          {projects.map(item => {
            const key = projectKey(item)
            const active = key === currentKey
            return <DropdownMenu.Item key={key} onSelect={() => onSelectProject(item)} aria-current={active || undefined}>
              <span className="min-w-0 flex-1 truncate">{projectName(item)}</span>
              {active && <Icon icon={Tick02Icon} size={14} className="ms-auto shrink-0 text-muted-foreground" />}
            </DropdownMenu.Item>
          })}
        </>}
        {((project && onProjectSettings) || onOpenProject) && <>
          {projects.length > 0 && <DropdownMenu.Separator />}
          {project && onProjectSettings && <DropdownMenu.Item onSelect={() => onProjectSettings(project)}><Icon icon={Settings01Icon} />Project settings</DropdownMenu.Item>}
          {onOpenProject && <DropdownMenu.Item onSelect={onOpenProject}><Icon icon={FolderAddIcon} />New project…</DropdownMenu.Item>}
        </>}
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

type HomeFloatingHeaderProps = {
  projects: Project[]
  project?: Project
  session?: Session
  temporary?: boolean
  nativeOverlay: boolean
  navigation?: ReactNode
  actions?: ReactNode
  onSelectProject: (project: Project) => void
  onProjectSettings: (project: Project) => void
  onOpenProject: () => void
  /** Renames the open chat; double-clicking its title edits it in place. */
  onRename?: (title: string) => void
  /** The open chat's actions, offered beside its title. */
  chatMenu?: Omit<ThreadMenuOptions, "closeable"> & { onAction: (action: ThreadAction, trigger: HTMLElement) => void }
}

function ChatMenuButton({ menu }: { menu: NonNullable<HomeFloatingHeaderProps["chatMenu"]> }) {
  const trigger = useRef<HTMLButtonElement>(null)
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <IconButton ref={trigger} className={cn(navButtonClass, "-ms-1")} label="Chat actions" title="Chat actions"><Icon icon={MoreHorizontalIcon} size={16} /></IconButton>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <WorkspaceMenu variant="thread" align="end" sideOffset={5}>
        <ThreadMenuItems {...menu} closeable={false} choose={action => {
          const element = trigger.current
          if (element) requestAnimationFrame(() => menu.onAction(action, element))
        }} />
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

function EditableTitle({ title, current, onRename }: { title: string; current: boolean; onRename?: (title: string) => void }) {
  const [editing, setEditing] = useState<string>()
  if (editing !== undefined && onRename) {
    const commit = () => {
      const next = editing.trim()
      setEditing(undefined)
      if (next && next !== title) onRename(next)
    }
    return <input autoFocus aria-label="Chat title" value={editing} size={Math.max(8, Math.min(editing.length + 1, 48))}
      className="min-w-0 rounded-sm bg-transparent px-0.5 font-medium text-foreground outline-none focus-visible:bg-muted/60"
      onFocus={event => event.currentTarget.select()}
      onChange={event => setEditing(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={event => {
        if (event.key === "Enter") { event.preventDefault(); commit() }
        else if (event.key === "Escape") { event.preventDefault(); setEditing(undefined) }
      }} />
  }
  return <FadingText className="max-w-[32ch] font-medium text-foreground" aria-current={current ? "page" : undefined}
    title={onRename ? "Double-click to rename" : undefined}
    onDoubleClick={onRename ? () => setEditing(title) : undefined}>{title}</FadingText>
}

const webName = localWeb && <span className="me-1 shrink-0 text-sm font-semibold tracking-tight text-foreground">Helios</span>

export function HomeHeaderNavigation({ nativeOverlay, toggleSidebar, ...history }: {
  nativeOverlay: boolean
  toggleSidebar: () => void
} & Parameters<typeof NavHistoryButtons>[0]) {
  const mac = navigator.platform.startsWith("Mac")
  return <div className={cn("flex shrink-0 items-center gap-1.5", nativeOverlay ? "ps-[34px]" : localWeb ? "ps-2" : "ps-3")} data-tauri-drag-region={nativeOverlay || undefined}>
    {webName}
    <IconButton className={navButtonClass} label="Show sidebar" title={`Show sidebar (${mac ? "⌘B" : "Ctrl+B"})`} onClick={toggleSidebar}>
      <Icon icon={SidebarLeftIcon} size={16} />
    </IconButton>
    <NavHistoryButtons {...history} />
  </div>
}

export function HomeFloatingHeader({
  projects, project, session, temporary, nativeOverlay, navigation, actions,
  onSelectProject, onProjectSettings, onOpenProject, onRename, chatMenu,
}: HomeFloatingHeaderProps) {
  const chat = session && (session.importInfo || summaryOf(session).hasHistory || session.title !== "New session") ? session : undefined
  const title = chat?.title ?? (session ? "New chat" : project ? "Chats" : "Workspace")

  return <header
    className="absolute inset-x-0 top-0 z-30 flex h-[44px] min-w-0 items-center gap-2 pe-3 select-none"
    data-tauri-drag-region={nativeOverlay || undefined}
  >
    <div className="flex min-w-0 items-center gap-1.5" data-tauri-drag-region={nativeOverlay || undefined}>
      {/* The navigation renders nothing while the sidebar is open, so the breadcrumb takes the edge inset only when it comes first. */}
      {navigation}
      {(project || session) && <div className="inline-flex h-7 max-w-full min-w-0 items-center gap-1 ps-1 text-[length:13px] first:ms-3 [&>button]:shrink">
        {project && <>
          <ProjectBreadcrumbPicker
            projects={projects}
            project={project}
            onSelectProject={onSelectProject}
            onProjectSettings={onProjectSettings}
            onOpenProject={onOpenProject}
          />
          <span aria-hidden="true" className="me-1 shrink-0 text-muted-foreground/60">/</span>
        </>}
        {temporary && <span role="img" aria-label="Temporary chat" title="Temporary chat" className="shrink-0 text-muted-foreground"><Icon icon={Clock01Icon} size={13} /></span>}
        <EditableTitle key={chat?.id} title={title} current={Boolean(chat)} onRename={chat ? onRename : undefined} />
      </div>}
      {chat && chatMenu && <ChatMenuButton menu={chatMenu} />}
    </div>
    <div className="flex-1 self-stretch" data-tauri-drag-region={nativeOverlay || undefined} />
    {actions}
  </header>
}

export function HomeHeaderActions({ sideChats, visibleSideChatId, openSideChat, quickActions, children }: {
  sideChats: Session[]
  quickActions?: ReactNode
  visibleSideChatId?: string
  openSideChat: (id: string) => void
  children?: ReactNode
}) {
  return <div className="flex shrink-0 items-center gap-1">
    <TitlebarNotices />
    {quickActions}
    {sideChats.length > 0 && <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <IconButton className={navButtonClass} label="Side chats" title="Side chats"><Icon icon={MessageMultiple01Icon} size={16} /></IconButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <WorkspaceMenu align="end" sideOffset={5} className="border-border/30">
          <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Side chats</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={visibleSideChatId ?? ""} onValueChange={openSideChat}>
            {sideChats.map(item => <DropdownMenu.RadioItem key={item.id} value={item.id} textValue={item.title}>
              <span className="min-w-0 flex-1 truncate" title={item.title}>{item.title}</span>
              <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
              <SessionTime timestamp={item.updatedAt ?? summaryOf(item).lastTurn?.startedAt} />
            </DropdownMenu.RadioItem>)}
          </DropdownMenu.RadioGroup>
        </WorkspaceMenu>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>}
    {children}
  </div>
}

export function RightSidebarToggle({ sidePane, toggleSidePane, sidePaneToggleRef }: {
  sidePane: boolean
  toggleSidePane: () => void
  sidePaneToggleRef: Ref<HTMLButtonElement>
}) {
  const mac = navigator.platform.startsWith("Mac")
  return <IconButton
    className="size-7 shrink-0 rounded-md aria-[pressed=false]:text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    ref={sidePaneToggleRef}
    label="Toggle right sidebar"
    title={`Toggle right sidebar (${mac ? "⌘⌥B" : "Ctrl+Alt+B"})`}
    aria-pressed={sidePane}
    onClick={toggleSidePane}
  >
    <Icon icon={SidebarRightIcon} size={16} />
  </IconButton>
}

/** The top row of a destination's sidebar: the traffic-light band with Back/Forward at its right edge. */
export function SidebarHeader({ nativeOverlay, start, canGoBack, canGoForward, onBack, onForward }: {
  nativeOverlay: boolean
  start?: ReactNode
  canGoBack: boolean
  canGoForward: boolean
  onBack: () => void
  onForward: () => void
}) {
  return <div className={cn("flex h-[44px] shrink-0 items-center pe-2.5 select-none", localWeb && "gap-1.5", nativeOverlay ? "ps-[34px]" : localWeb ? "ps-2" : "ps-2.5")}
    data-tauri-drag-region={nativeOverlay || undefined}>
    {webName}
    {start}
    <div className="min-w-2 flex-1 self-stretch" data-tauri-drag-region={nativeOverlay || undefined} />
    <NavHistoryButtons canGoBack={canGoBack} canGoForward={canGoForward} onBack={onBack} onForward={onForward} />
  </div>
}

export function DestinationHeader({
  nativeOverlay,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  start,
  end,
  floating = false,
}: {
  nativeOverlay: boolean
  /** Omit the history props when another row (such as a sidebar header) already holds Back/Forward. */
  canGoBack?: boolean
  canGoForward?: boolean
  onBack?: () => void
  onForward?: () => void
  start?: ReactNode
  end?: ReactNode
  floating?: boolean
}) {
  const history = onBack && onForward
  return <header
    className={cn(
      "flex h-[44px] min-w-0 shrink-0 items-center gap-2 pe-3 select-none",
      nativeOverlay && history ? "ps-[34px]" : "ps-3",
      floating && "pointer-events-auto absolute inset-x-0 top-0 z-20",
    )}
    data-tauri-drag-region={nativeOverlay || undefined}
  >
    <div className="flex min-w-0 items-center gap-1.5" data-tauri-drag-region={nativeOverlay || undefined}>
      {history && <NavHistoryButtons canGoBack={Boolean(canGoBack)} canGoForward={Boolean(canGoForward)} onBack={onBack} onForward={onForward} />}
      {start}
    </div>
    <div className="min-w-4 flex-1 self-stretch" data-tauri-drag-region={nativeOverlay || undefined} />
    <div className="flex shrink-0 items-center gap-1.5">
      {end}
      <TitlebarNotices />
    </div>
  </header>
}
