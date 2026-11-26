import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { TitleBar } from "@/components/TitleBar"
import {
  ArrowRight01Icon, MessageMultiple01Icon, SidebarLeftIcon, SidebarRightIcon, Tick02Icon,
} from "@hugeicons/core-free-icons"
import type { Ref } from "react"
import { DropdownMenu } from "radix-ui"
import { Icon } from "@/components/ui/icon"
import type { WorkingTree } from "@/features/Workbench"
import { TitlebarBrand } from "@/components/Brand/HeliosMark"
import { IconButton } from "@/components/IconButton"
import { FadingText } from "@/components/FadingText"
import { projectName, SessionTime } from "@/features/Sessions"
import type { Project, Session } from "@/features/Sessions"

type TitlebarProps = {
  newSession: () => void
  project?: Project
  session?: Session
  trees: WorkingTree[]
  processing: boolean
  loading: boolean
  sidebar: boolean
  reviewingGitHub?: boolean
  nativeOverlay: boolean
  sidePane: boolean
  sideChats: Session[]
  visibleSideChatId?: string
  openSideChat: (id: string) => void
  toggleSidebar: () => void
  toggleSidePane: () => void
  sidePaneToggleRef: Ref<HTMLButtonElement>
}

export function Titlebar({ newSession, project, session, trees, processing, loading, sidebar, reviewingGitHub, nativeOverlay, sidePane, sideChats, visibleSideChatId, openSideChat, toggleSidebar, toggleSidePane, sidePaneToggleRef }: TitlebarProps) {
  const chat = session && (session.importInfo || session.turns.length || session.title !== "New session") ? session : undefined
  const title = chat?.title ?? (session ? "New session" : project ? "Sessions" : "Workspace")

  if (reviewingGitHub) return <TitleBar nativeOverlay={nativeOverlay} start={<span className="font-medium">GitHub</span>}>
    <TitlebarBrand nativeOverlay={nativeOverlay} loading={loading || processing} />
  </TitleBar>

  return <TitleBar nativeOverlay={nativeOverlay} start={<>
      <IconButton className="shrink-0 rounded-md" label={sidebar ? "Hide project sidebar" : "Show project sidebar"} onClick={toggleSidebar}>
        <Icon icon={SidebarLeftIcon} />
      </IconButton>
      <div className="flex min-w-0 items-center gap-1.5" data-tauri-drag-region={nativeOverlay || undefined}>
        {project && <>
          <button type="button" className="max-w-[calc(100%-26px)] shrink-0 cursor-pointer wrap-anywhere font-medium hover:underline focus-visible:underline" onClick={newSession} title={`New session in ${projectName(project)}`}>{projectName(project)}</button>
          <Icon icon={ArrowRight01Icon} size={14} className="shrink-0 text-muted-foreground" />
        </>}
        <FadingText className="max-w-[36ch] text-muted-foreground" aria-current={chat ? "page" : undefined}>{title}</FadingText>
      </div>
    </>}>
    <TitlebarBrand nativeOverlay={nativeOverlay} loading={loading || processing || trees.some(tree => tree.busy)} />
    <div className="flex min-w-0 items-center justify-end gap-1">
      {sideChats.length > 0 && <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <IconButton className="shrink-0 rounded-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring" label="Side chats" title="Side chats"><Icon icon={MessageMultiple01Icon} /></IconButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <WorkspaceMenu align="end" sideOffset={5} className="border-border/30">
            <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Side chats</DropdownMenu.Label>
            <DropdownMenu.RadioGroup value={visibleSideChatId ?? ""} onValueChange={openSideChat}>
              {sideChats.map(chat => <DropdownMenu.RadioItem key={chat.id} value={chat.id} textValue={chat.title}>
                <span className="min-w-0 flex-1 truncate" title={chat.title}>{chat.title}</span>
                <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
                <SessionTime timestamp={chat.updatedAt ?? chat.turns.at(-1)?.startedAt} />
              </DropdownMenu.RadioItem>)}
            </DropdownMenu.RadioGroup>
          </WorkspaceMenu>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>}
      {session &&
        <IconButton className="shrink-0 rounded-md aria-[pressed=false]:text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring" ref={sidePaneToggleRef} label="Toggle right sidebar" aria-pressed={sidePane} onClick={toggleSidePane}><Icon icon={SidebarRightIcon} /></IconButton>
      }
    </div>
  </TitleBar>
}
