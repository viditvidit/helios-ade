import {
  ArrowRight01Icon, ComputerTerminal01Icon, MessageMultiple01Icon, SidebarLeftIcon, SidebarRightIcon,
} from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useLayoutEffect, useRef } from "react"
import type { ReactNode } from "react"
import { Icon } from "@/components/ui/icon"
import { GitMenu } from "@/features/Workbench"
import type { WorkingTree } from "@/features/Workbench"
import { TitlebarBrand } from "@/components/HeliosMark"
import { IconButton } from "@/components/IconButton"
import { projectKey, projectName, ThreadMenu } from "@/features/Sessions"
import type { Project, Session, ThreadAction } from "@/features/Sessions"

type ChatAction = (id: string, action: ThreadAction, trigger: HTMLElement) => void

function MenuContent({ children }: { children: ReactNode }) {
  return <DropdownMenu.Portal>
    <DropdownMenu.Content className="workspace-menu" data-slot="workspace-menu" align="end" sideOffset={5}>
      {children}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
}

type TitlebarProps = {
  newSession: () => void
  workspaceKey?: string
  computerSelector?: ReactNode
  project?: Project
  session?: Session
  workingTree: WorkingTree
  running: boolean
  processing: boolean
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

export function Titlebar({ newSession, workspaceKey, computerSelector, project, session, workingTree, running, processing, loading, sidebar, nativeOverlay, sidePane, terminal, sideChats, openSideChat, onSideChatAction, toggleSidebar, toggleSidePane, toggleTerminal }: TitlebarProps) {
  const chat = session && (session.importInfo || session.turns.length || session.title !== "New session") ? session : undefined
  const title = chat?.title ?? (session ? "New session" : project ? "Sessions" : "Workspace")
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
      <IconButton label={sidebar ? "Hide project sidebar" : "Show project sidebar"} onClick={toggleSidebar}>
        <Icon icon={SidebarLeftIcon} />
      </IconButton>
      <div className="workspace-location" data-tauri-drag-region={nativeOverlay || undefined}>
        {project && <>
          <button type="button" className="titlebar-project-name" onClick={newSession} title={`New session in ${projectName(project)}`}>{projectName(project)}</button>
          <Icon icon={ArrowRight01Icon} size={14} />
        </>}
        <span ref={titleClip} className="titlebar-chat-title" aria-current={chat ? "page" : undefined}><span>{title}</span></span>
      </div>
    </div>
    <TitlebarBrand nativeOverlay={nativeOverlay} loading={loading || processing || workingTree.busy} />
    <div className="titlebar-actions">
      {computerSelector}
      {project && workingTree.data?.repository && <GitMenu key={`${projectKey(project)}:${workspaceKey ?? "default"}`} directory={project.directory} workingTree={workingTree} running={running} />}
      {sideChats.length > 0 && <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild><IconButton label="Side chats"><Icon icon={MessageMultiple01Icon} /></IconButton></DropdownMenu.Trigger>
        <MenuContent>
          <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Side chats</DropdownMenu.Label>
          {sideChats.map(chat => <ThreadMenu key={chat.id} closeable={false} onAction={(action, trigger) => onSideChatAction(chat.id, action, trigger)}><DropdownMenu.Item onSelect={() => openSideChat(chat.id)}>
            <span className="wrap-anywhere">{chat.title}</span>
          </DropdownMenu.Item></ThreadMenu>)}
        </MenuContent>
      </DropdownMenu.Root>}
      <IconButton label="Toggle terminal" aria-pressed={terminal} disabled={!session} onClick={toggleTerminal}><Icon icon={ComputerTerminal01Icon} /></IconButton>
      {session &&
        <IconButton label="Toggle workbench" aria-pressed={sidePane} onClick={toggleSidePane}><Icon icon={SidebarRightIcon} /></IconButton>
      }
    </div>
  </header>
}
