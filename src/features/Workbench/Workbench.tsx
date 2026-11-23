import { Add01Icon, Cancel01Icon, Folder01Icon, GitPullRequestIcon, Globe02Icon, MessageMultiple01Icon, Note01Icon } from "@hugeicons/core-free-icons"
import { useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { Icon } from "@/components/ui/icon"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BrowserPane, discardBrowser } from "./BrowserPane"
import { Changes, workingTreeFileRevision } from "./Changes"
import type { FileRevision } from "./FileDiff"
import { workingTreeChangeCount } from "./projectGit"
import type { WorkingTree } from "./projectGit"
import { FileTypeIcon, fileName } from "./FileTypeIcon"
import { IconButton } from "@/components/IconButton"
import { usePreferences } from "@/shared/PreferencesProvider"
import { ProjectFile, ProjectFiles } from "./ProjectFiles"
import { activeWorkbenchTab, projectName, uid, workbenchTabs } from "@/features/Sessions"
import type { Session, SessionEdit, WorkbenchTab } from "@/features/Sessions"
import { WorkspaceAccessContext, useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import type { WorkspaceAccess } from "@/shared/hosts"
import type { FileRoot } from "@/features/Sessions/workspaceState"
import { closeWorkbenchTab, openWorkbenchTab, selectWorkbenchTab } from "@/features/Sessions/workspaceState"
import { PlanPane, planTitle } from "@/features/Conversations/PlanView"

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

export function Workbench({ directory, roots, activeRoot, revealedFolder, accessFor, session, edit, workingTree, sideChats, renderSideChat }: {
  directory: string
  roots: FileRoot[]
  activeRoot?: FileRoot
  revealedFolder?: { root: FileRoot; path: string }
  accessFor: (root: FileRoot) => WorkspaceAccess | undefined
  session: Session
  edit: (update: SessionEdit) => void
  workingTree: WorkingTree
  sideChats: Session[]
  renderSideChat: (chat: Session) => ReactNode
}) {
  const inherited = useWorkspaceAccess()
  const { preferences } = usePreferences()
  const tabs = workbenchTabs(session, preferences.showAgentNativeThreads ? undefined : sideChats)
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
    edit(current => selectWorkbenchTab(current, id, hasChanges))
  }

  function open(tab: WorkbenchTab) {
    focusTab.current = true
    edit(current => openWorkbenchTab(current, tab, hasChanges))
  }

  function openFile(path: string, revision?: FileRevision) {
    open({ id: uid(), kind: "file", path, root: activeRoot, staged: revision?.stage === "staged" || undefined })
  }

  function close(tab: WorkbenchTab, restoreFocus: boolean) {
    focusTab.current = restoreFocus
    edit(current => closeWorkbenchTab(current, tab.id, hasChanges))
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
            <TabsTrigger value={tab.id} aria-description={tab.kind === "file" ? [tab.root?.directory, tab.path].filter(Boolean).join("/") : url} aria-keyshortcuts="Delete"
              onKeyDown={(event) => { if (event.key === "Delete") { event.preventDefault(); close(tab, true) } }}>
              {tab.kind === "file" ? <FileTypeIcon path={tab.path} /> : <Icon icon={tab.kind === "side-chat" ? MessageMultiple01Icon : tab.kind === "plan" ? Note01Icon : Globe02Icon} size={14} />}
              <span className="truncate">{title}{tab.kind === "file" && tab.root && (roots.length > 1 || tab.root.computerId !== activeRoot?.computerId) ? ` · ${projectName(tab.root.directory)}` : ""}</span>
            </TabsTrigger>
            <IconButton className="workbench-tab-close" label={`Close ${title}`} size="icon-xs" tabIndex={-1}
              onClick={(event) => close(tab, active === tab.id || event.currentTarget === document.activeElement)}><Icon icon={Cancel01Icon} size={13} /></IconButton>
          </div>
        })}
      </TabsList>
      <IconButton label="New browser tab" className="workbench-add" onClick={() => open({ id: uid(), kind: "browser" })}><Icon icon={Add01Icon} /></IconButton>
    </header>
    {closeError && <p className="inspector-note" role="alert">{closeError}</p>}
    {hasChanges && <TabsContent value="changes" className="workbench-view" forceMount>
      <Changes key={directory + inherited.id} viewKey={JSON.stringify([session.id, directory, inherited.id])} directory={directory} reported={session.files} openFile={openFile} workingTree={workingTree} />
    </TabsContent>}
    <TabsContent value="files" className="workbench-view" forceMount>
      <ProjectFiles chatId={session.id} directory={directory} revision={workingTree.filesRevision} roots={roots} activeRoot={activeRoot} revealedFolder={revealedFolder} accessFor={accessFor}
        openFile={(path, root) => open({ id: uid(), kind: "file", path, root })} onRefresh={workingTree.refresh} />
    </TabsContent>
    {tabs.map(tab => {
      if (tab.kind === "file") {
        const access = tab.root ? accessFor(tab.root) : inherited
        const canShowDiff = !tab.directory && (!tab.root || tab.root.computerId === activeRoot?.computerId && tab.root.directory === activeRoot?.directory)
        return <TabsContent key={tab.id} value={tab.id} className="workbench-view" forceMount={tab.directory ? undefined : true}>
          {access ? <WorkspaceAccessContext.Provider value={access}>
            <ProjectFile tabId={tab.id} active={active === tab.id} key={`${tab.staged}:${tab.fragment ?? ""}`} directory={tab.root?.directory ?? tab.directory ?? directory} path={tab.path} staged={tab.staged}
              revision={canShowDiff ? fileRevision(tab.path, tab.staged) : undefined} refreshKey={workingTree.revision}
              fragment={active === tab.id ? tab.fragment : undefined} openFile={(path, fragment) =>
                open({ id: uid(), kind: "file", path, directory: tab.directory, root: tab.root, fragment })} />
          </WorkspaceAccessContext.Provider> : <p className="inspector-note" role="alert">This file’s original folder is unavailable.</p>}
        </TabsContent>
      }
      if (active !== tab.id) return null
      const chat = tab.kind === "side-chat" ? sideChats.find(chat => chat.id === tab.chatId) : undefined
      return <TabsContent key={tab.id} value={tab.id} className="workbench-view">
        {tab.kind === "browser" && <BrowserPane directory={directory} tabId={tab.id} url={tab.url} onUrl={(url) => saveUrl(tab.id, url)} />}
        {tab.kind === "plan" && <PlanPane markdown={tab.markdown} />}
        {tab.kind === "side-chat" && (chat ? renderSideChat(chat) : <p className="p-4 text-muted-foreground">This side chat is no longer available.</p>)}
      </TabsContent>
    })}
  </Tabs>
}
