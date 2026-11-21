import { Add01Icon, Cancel01Icon, Folder01Icon, GitPullRequestIcon, Globe02Icon, MessageMultiple01Icon, Note01Icon } from "@hugeicons/core-free-icons"
import { useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { Icon } from "@/components/ui/icon"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BrowserPane, discardBrowser } from "./browser-pane"
import { Changes, workingTreeFileRevision } from "./changes"
import type { FileRevision } from "./file-diff"
import { workingTreeChangeCount } from "./project-git"
import type { WorkingTree } from "./project-git"
import { FileTypeIcon, fileName } from "./file-types"
import { IconButton } from "@/components/icon-button"
import { usePreferences } from "@/shared/preferences"
import { ProjectFile, ProjectFiles } from "./project-files"
import { activeWorkbenchTab, uid, workbenchTabs } from "@/features/sessions"
import type { Session, SessionEdit, WorkbenchTab } from "@/features/sessions"
import { PlanPane, planTitle } from "@/features/conversation/plan-view"

function tabTitle(tab: WorkbenchTab, sideChats: Session[]) {
  if (tab.kind === "file") return fileName(tab.path)
  if (tab.kind === "side-chat") return sideChats.find(chat => chat.id === tab.chatId)?.title ?? "Side chat"
  if (tab.kind === "plan") return planTitle(tab.markdown)
  if (!tab.url) return "Preview"
  try {
    return new URL(tab.url).host || "Browser"
  } catch {
    return "Browser"
  }
}

export function Workbench({ directory, session, edit, workingTree, sideChats, renderSideChat }: {
  directory: string
  session: Session
  edit: (update: SessionEdit) => void
  workingTree: WorkingTree
  sideChats: Session[]
  renderSideChat: (chat: Session) => ReactNode
}) {
  const { preferences } = usePreferences()
  const tabs = workbenchTabs(session)
  const hasChanges = workingTreeChangeCount(workingTree.data, session.files) > 0
  const active = activeWorkbenchTab(session, tabs, hasChanges)
  const heading = useRef<HTMLElement>(null)
  const previous = useRef<string>(undefined)
  const focusTab = useRef(false)
  const [closeError, setCloseError] = useState("")
  const [browserAddresses, setBrowserAddresses] = useState<Record<string, string>>({})

  useLayoutEffect(() => {
    if (previous.current === active && !focusTab.current) return
    const trigger = heading.current?.querySelector<HTMLButtonElement>('[role="tab"][data-state="active"]')
    if (focusTab.current) trigger?.focus({ preventScroll: true })
    const strip = trigger?.closest('[role="tablist"]')
    if (strip && trigger) {
      const viewport = strip.getBoundingClientRect()
      const tab = (trigger.closest(".workbench-tab") ?? trigger).getBoundingClientRect()
      if (tab.left < viewport.left) strip.scrollLeft += tab.left - viewport.left
      if (tab.right > viewport.right) strip.scrollLeft += tab.right - viewport.right
    }
    focusTab.current = false
    previous.current = active
  }, [active, hasChanges, tabs.length])

  function select(id: string) {
    if (active === id) return
    edit({ activeWorkbenchTab: id })
  }

  function open(tab: WorkbenchTab) {
    focusTab.current = true
    edit((current) => {
      const tabs = workbenchTabs(current)
      const existing = tab.kind === "file" && tabs.find((entry) => entry.kind === "file" && entry.path === tab.path)
      if (existing) return {
        workbenchTabs: tabs.map((entry) => entry.id === existing.id ? { ...tab, id: existing.id } : entry),
        activeWorkbenchTab: existing.id,
      }
      return { workbenchTabs: [...tabs, tab], activeWorkbenchTab: tab.id }
    })
  }

  function openFile(path: string, revision?: FileRevision) {
    open({ id: uid(), kind: "file", path, staged: revision?.stage === "staged" || undefined })
  }

  function close(tab: WorkbenchTab, restoreFocus: boolean) {
    const index = tabs.findIndex((entry) => entry.id === tab.id)
    const remaining = tabs.filter((entry) => entry.id !== tab.id)
    const fallback = remaining[index]?.id ?? remaining[index - 1]?.id ?? (tab.kind === "browser" && hasChanges ? "changes" : "files")
    focusTab.current = restoreFocus
    edit({ workbenchTabs: remaining, activeWorkbenchTab: active === tab.id ? fallback : active })
    if (tab.kind === "browser") {
      setBrowserAddresses((addresses) => {
        const remainingAddresses = { ...addresses }
        delete remainingAddresses[tab.id]
        return remainingAddresses
      })
      setCloseError("")
      void discardBrowser(tab.id).catch(() => setCloseError("Couldn’t close the native browser view."))
    }
  }

  function saveUrl(id: string, url: string) {
    setBrowserAddresses((addresses) => addresses[id] === url ? addresses : { ...addresses, [id]: url })
    if (!preferences.browserRemember) return
    edit((current) => ({
      workbenchTabs: workbenchTabs(current).map((tab) => tab.kind === "browser" && tab.id === id ? { ...tab, url } : tab),
    }))
  }

  function fileRevision(path: string, staged?: true): FileRevision | undefined {
    const tree = workingTree.data
    if (tree?.repository) {
      return (staged ? workingTreeFileRevision(tree, path, "staged") : undefined) ?? workingTreeFileRevision(tree, path, "unstaged")
    }
    const report = session.files.find((file) => file.file === path && file.status !== "deleted")
    return report && { stage: "unstaged", reportedPatch: report.patch }
  }

  return <Tabs value={active} onValueChange={select} activationMode="manual" className="workbench"
    data-side-chat={tabs.some(tab => tab.id === active && tab.kind === "side-chat") || undefined}>
    <header ref={heading} className="workbench-heading">
      <TabsList aria-label="Workspace tabs" className="workbench-tabs">
        {hasChanges && <TabsTrigger value="changes"><Icon icon={GitPullRequestIcon} size={15} />Changes</TabsTrigger>}
        <TabsTrigger value="files"><Icon icon={Folder01Icon} size={15} />Files</TabsTrigger>
        {tabs.map((tab) => {
          const url = tab.kind === "browser" ? browserAddresses[tab.id] ?? (preferences.browserRemember ? tab.url : undefined) : undefined
          const title = tab.kind === "browser" && tab.id === session.id ? "Preview" : tabTitle(tab.kind === "browser" ? { ...tab, url } : tab, sideChats)
          return <div className="workbench-tab" data-active={active === tab.id || undefined} key={tab.id}>
            <TabsTrigger value={tab.id} title={title} aria-description={tab.kind === "file" ? tab.path : url} aria-keyshortcuts="Delete"
              onKeyDown={(event) => { if (event.key === "Delete") { event.preventDefault(); close(tab, true) } }}>
              {tab.kind === "file" ? <FileTypeIcon path={tab.path} /> : <Icon icon={tab.kind === "side-chat" ? MessageMultiple01Icon : tab.kind === "plan" ? Note01Icon : Globe02Icon} size={14} />}
              <span className="truncate">{title}</span>
            </TabsTrigger>
            <IconButton className="workbench-tab-close" label={`Close ${title}`} tooltip={false} size="icon-xs" tabIndex={-1}
              onClick={(event) => close(tab, active === tab.id || event.currentTarget === document.activeElement)}><Icon icon={Cancel01Icon} size={13} /></IconButton>
          </div>
        })}
      </TabsList>
      <IconButton label="New browser tab" tooltip={false} className="workbench-add" onClick={() => open({ id: uid(), kind: "browser" })}><Icon icon={Add01Icon} /></IconButton>
    </header>
    {closeError && <p className="inspector-note" role="alert">{closeError}</p>}
    {hasChanges && <TabsContent value="changes" className="workbench-view" forceMount>
      <Changes directory={directory} reported={session.files} openFile={openFile} workingTree={workingTree} />
    </TabsContent>}
    <TabsContent value="files" className="workbench-view" forceMount>
      <ProjectFiles key={workingTree.filesRevision} directory={directory} openFile={openFile} onRefresh={workingTree.refresh} />
    </TabsContent>
    {tabs.map(tab => {
      if (tab.kind === "file") return <TabsContent key={tab.id} value={tab.id} className="workbench-view" forceMount>
          <ProjectFile key={String(tab.staged)} directory={directory} path={tab.path} staged={tab.staged}
            revision={fileRevision(tab.path, tab.staged)} refreshKey={workingTree.revision} />
        </TabsContent>
      if (active !== tab.id) return null
      const chat = tab.kind === "side-chat" ? sideChats.find(chat => chat.id === tab.chatId) : undefined
      return <TabsContent key={tab.id} value={tab.id} className="workbench-view">
        {tab.kind === "browser" && <BrowserPane tabId={tab.id} url={tab.url} onUrl={(url) => saveUrl(tab.id, url)} />}
        {tab.kind === "plan" && <PlanPane markdown={tab.markdown} />}
        {tab.kind === "side-chat" && (chat ? renderSideChat(chat) : <p className="p-4 text-muted-foreground">This side chat is no longer available.</p>)}
      </TabsContent>
    })}
  </Tabs>
}
