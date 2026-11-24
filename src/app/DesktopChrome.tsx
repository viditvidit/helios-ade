import {
  ArrowRight01Icon, MessageMultiple01Icon, SidebarLeftIcon, SidebarRightIcon,
} from "@hugeicons/core-free-icons"
import type { Ref } from "react"
import { DropdownMenu } from "radix-ui"
import { Icon } from "@/components/ui/icon"
import type { WorkingTree } from "@/features/Workbench"
import { TitlebarBrand } from "@/components/HeliosMark"
import { IconButton } from "@/components/IconButton"
import { FadingText } from "@/components/FadingText"
import { projectName } from "@/features/Sessions"
import type { Project, Session } from "@/features/Sessions"

type TitlebarProps = {
  newSession: () => void
  project?: Project
  session?: Session
  trees: WorkingTree[]
  processing: boolean
  loading: boolean
  sidebar: boolean
  nativeOverlay: boolean
  sidePane: boolean
  sideChats: Session[]
  openSideChat: (id: string) => void
  toggleSidebar: () => void
  toggleSidePane: () => void
  sidePaneToggleRef: Ref<HTMLButtonElement>
}

export function Titlebar({ newSession, project, session, trees, processing, loading, sidebar, nativeOverlay, sidePane, sideChats, openSideChat, toggleSidebar, toggleSidePane, sidePaneToggleRef }: TitlebarProps) {
  const chat = session && (session.importInfo || session.turns.length || session.title !== "New session") ? session : undefined
  const title = chat?.title ?? (session ? "New session" : project ? "Sessions" : "Workspace")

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
        <FadingText className="titlebar-chat-title" aria-current={chat ? "page" : undefined}>{title}</FadingText>
      </div>
    </div>
    <TitlebarBrand nativeOverlay={nativeOverlay} loading={loading || processing || trees.some(tree => tree.busy)} />
    <div className="titlebar-actions">
      {sideChats.length > 0 && <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <IconButton label="Side chats" title="Side chats"><Icon icon={MessageMultiple01Icon} /></IconButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="workspace-menu" data-slot="workspace-menu" align="end" sideOffset={5}>
            <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Side chats</DropdownMenu.Label>
            {sideChats.map(chat => <DropdownMenu.Item key={chat.id} onSelect={() => openSideChat(chat.id)}>
              <span className="truncate" title={chat.title}>{chat.title}</span>
            </DropdownMenu.Item>)}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>}
      {session &&
        <IconButton ref={sidePaneToggleRef} label="Toggle right sidebar" aria-pressed={sidePane} onClick={toggleSidePane}><Icon icon={SidebarRightIcon} /></IconButton>
      }
    </div>
  </header>
}
