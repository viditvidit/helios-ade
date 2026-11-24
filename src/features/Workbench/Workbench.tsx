import { Add01Icon, ComputerTerminal01Icon, Cancel01Icon, Folder01Icon, GitPullRequestIcon, Globe02Icon, MessageMultiple01Icon, Note01Icon } from "@hugeicons/core-free-icons"
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BrowserPane, discardBrowser, type BrowserPage } from "./BrowserPane"
import { Changes } from "./Changes"
import type { FileRevision } from "./FileDiff"
import { sameFileRoot } from "./projectRoots"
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
  if (tab.kind === "panel") return tab.id === "changes" ? "Changes" : "Files"
  if (tab.kind === "file") return fileName(tab.path)
  if (tab.kind === "side-chat") return sideChats.find(chat => chat.id === tab.chatId)?.title ?? "Side chat"
  if (tab.kind === "plan") return planTitle(tab.markdown)
  if (!tab.url) return "New tab"
  try {
    return new URL(tab.url).host || "Browser"
  } catch {
    return "Browser"
  }
}

export function Workbench({ directory, roots, activeRoot, revealedFolder, accessFor, session, edit, trees, sideChats, renderSideChat, createSideChat, terminalOpen, toggleTerminal, onLastTabClose, onBrowserCloseError }: {
  directory: string
  roots: FileRoot[]
  activeRoot?: FileRoot
  revealedFolder?: { root: FileRoot; path: string }
  accessFor: (root: FileRoot) => WorkspaceAccess | undefined
  session: Session
  edit: (update: SessionEdit) => void
  trees: WorkingTree[]
  sideChats: Session[]
  renderSideChat: (chat: Session) => ReactNode
  createSideChat?: () => void
  terminalOpen: boolean
  toggleTerminal: () => void
  onLastTabClose: () => void
  onBrowserCloseError: () => void
}) {
  const inherited = useWorkspaceAccess()
  const { preferences } = usePreferences()
  const visibleSideChats = sideChats.filter(chat => !preferences.archivedChats.includes(chat.id))
  const tabs = workbenchTabs(session, sideChats)
  const workingTree = trees[0]
  const active = activeWorkbenchTab(session, tabs)
  const activeTab = tabs.find(tab => tab.id === active)
  const inWorkbench = useRef(false)
  const heading = useRef<HTMLElement>(null)
  const previous = useRef<string>(undefined)
  const focusTab = useRef(false)
  const [browserAddresses, setBrowserAddresses] = useState<Record<string, string>>({})
  const [browserPages, setBrowserPages] = useState<Record<string, BrowserPage | undefined>>({})
  const browserScope = inherited.id ?? inherited.label(directory)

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
  }, [active, tabs.length])

  function select(id: string) {
    if (active === id) return
    edit(current => selectWorkbenchTab(current, id))
  }

  function open(tab: WorkbenchTab) {
    focusTab.current = true
    edit(current => openWorkbenchTab(current, tab))
  }

  function openFile(path: string, revision: FileRevision, root: FileRoot) {
    open({ id: uid(), kind: "file", path, root, staged: revision?.stage === "staged" || undefined })
  }

  function close(tab: WorkbenchTab, restoreFocus: boolean) {
    focusTab.current = restoreFocus
    edit(current => closeWorkbenchTab(current, tab.id, sideChats))
    if (tabs.length === 1) onLastTabClose()
    if (tab.kind === "browser") {
      setBrowserPages(pages => {
        const remaining = { ...pages }
        delete remaining[tab.id]
        return remaining
      })
      setBrowserAddresses((addresses) => {
        const remainingAddresses = { ...addresses }
        delete remainingAddresses[tab.id]
        return remainingAddresses
      })
      void discardBrowser(tab.id).catch(onBrowserCloseError)
    }
  }

  const closeFromShortcut = useEffectEvent((event: Event) => {
    const previewFocused = (event as CustomEvent<boolean>).detail
    if (!activeTab || !(inWorkbench.current || previewFocused && activeTab.kind === "browser")) return
    event.preventDefault()
    close(activeTab, true)
  })

  const markWorkbenchFocus = () => { inWorkbench.current = true }

  useEffect(() => {
    const track = (event: Event) => {
      inWorkbench.current = event.target instanceof Element && Boolean(event.target.closest(".workbench"))
    }
    inWorkbench.current = Boolean(document.activeElement?.closest(".workbench"))
    document.addEventListener("pointerdown", track, true)
    document.addEventListener("focusin", track, true)
    window.addEventListener("helios-close-workbench", closeFromShortcut)
    return () => {
      document.removeEventListener("pointerdown", track, true)
      document.removeEventListener("focusin", track, true)
      window.removeEventListener("helios-close-workbench", closeFromShortcut)
    }
  }, [])

  function saveUrl(id: string, url: string) {
    setBrowserAddresses((addresses) => addresses[id] === url ? addresses : { ...addresses, [id]: url })
    if (!preferences.browserRemember || inherited.remote(directory)) return
    edit((current) => ({
      workbenchTabs: workbenchTabs(current).map((tab) => tab.kind === "browser" && tab.id === id ? { ...tab, url } : tab),
    }))
  }

  function savePage(id: string, page: BrowserPage) {
    setBrowserPages(pages => {
      const current = pages[id]
      return current?.url === page.url && current.title === page.title && current.favicon === page.favicon
        ? pages : { ...pages, [id]: page }
    })
  }

  useLayoutEffect(() => { setBrowserPages({}) }, [browserScope])

  const launcher = <>
    <div className="workbench-launcher" role="group" aria-label="Workspace shortcuts">
      <Button variant="ghost" aria-pressed={terminalOpen} onClick={toggleTerminal}><Icon icon={ComputerTerminal01Icon} />Terminal</Button>
      <Button variant="ghost" onClick={() => open({ kind: "panel", id: "changes" })}><Icon icon={GitPullRequestIcon} />Changes</Button>
      <Button variant="ghost" onClick={() => open({ kind: "panel", id: "files" })}><Icon icon={Folder01Icon} />Files</Button>
      {createSideChat && <Button variant="ghost" onClick={() => createSideChat()}><Icon icon={MessageMultiple01Icon} />Side chat</Button>}
    </div>
    {visibleSideChats.length > 0 && <section className="workbench-side-chats" aria-label="Side chats">
      <h2>Side chats</h2>
      <ul>
        {visibleSideChats.map(chat => <li key={chat.id}>
          <Button className="w-full min-w-0 justify-start" variant="ghost" size="sm" title={chat.title}
            onClick={() => open({ id: `side-chat:${chat.id}`, kind: "side-chat", chatId: chat.id })}>
            <span className="truncate text-muted-foreground">{chat.title}</span>
          </Button>
        </li>)}
      </ul>
    </section>}
  </>

  return <Tabs value={active} onValueChange={select} activationMode="manual" className="workbench"
    onFocusCapture={markWorkbenchFocus} onPointerDownCapture={markWorkbenchFocus}
    data-side-chat={activeTab?.kind === "side-chat" || undefined} data-browser={activeTab?.kind === "browser" || undefined}>
    <header ref={heading} className="workbench-heading">
      {tabs.length > 0 && <TabsList aria-label="Workspace tabs" className="workbench-tabs">
        {tabs.map((tab) => {
          const url = tab.kind === "browser" ? browserAddresses[tab.id] ?? (preferences.browserRemember ? tab.url : undefined) : undefined
          const page = tab.kind === "browser" ? browserPages[tab.id] : undefined
          const title = page?.title || (tab.kind === "browser" && tab.id === session.id && !url ? "Preview"
            : tabTitle(tab.kind === "browser" ? { ...tab, url: url ?? page?.url } : tab, sideChats))
          const icon = tab.kind === "panel" ? tab.id === "changes" ? GitPullRequestIcon : Folder01Icon
            : tab.kind === "side-chat" ? MessageMultiple01Icon : tab.kind === "plan" ? Note01Icon : url || page?.url ? Globe02Icon : Add01Icon
          return <div className="workbench-tab" data-active={active === tab.id || undefined} key={tab.id}>
            <TabsTrigger value={tab.id} title={title} aria-description={tab.kind === "file" ? [tab.root?.directory, tab.path].filter(Boolean).join("/") : url} aria-keyshortcuts="Delete"
              onKeyDown={(event) => { if (event.key === "Delete") { event.preventDefault(); close(tab, true) } }}>
              {tab.kind === "file" ? <FileTypeIcon path={tab.path} />
                : page?.favicon ? <img className="browser-favicon" width={14} height={14} src={page.favicon} alt="" draggable={false} />
                : <Icon icon={icon} size={14} />}
              <span className="truncate">{title}{tab.kind === "file" && tab.root && (roots.length > 1 || tab.root.computerId !== activeRoot?.computerId) ? ` · ${projectName(tab.root.directory)}` : ""}</span>
            </TabsTrigger>
            {active === tab.id && <IconButton className="workbench-tab-close" label={`Close ${title}`} title={`Close ${title}`} size="icon-xs"
              onClick={() => close(tab, true)}><Icon icon={Cancel01Icon} size={13} /></IconButton>}
          </div>
        })}
      </TabsList>}
      <IconButton className="workbench-add" label="New tab" title="New tab" onClick={() => open({ id: uid(), kind: "browser" })}><Icon icon={Add01Icon} size={16} /></IconButton>
    </header>
    <TabsContent value="changes" className="workbench-view">
      <Changes viewKey={JSON.stringify([session.id, workingTree.root.computerId])} reported={session.files} openFile={openFile} trees={trees} />
    </TabsContent>
    {tabs.some(tab => tab.id === "files") && <TabsContent value="files" className="workbench-view" forceMount>
      <ProjectFiles chatId={session.id} directory={directory} revision={trees.reduce((sum, tree) => sum + tree.filesRevision, 0)} roots={roots} activeRoot={activeRoot} revealedFolder={revealedFolder} accessFor={accessFor}
        openFile={(path, root) => open({ id: uid(), kind: "file", path, root })} onRefresh={workingTree.refresh} />
    </TabsContent>}
    {tabs.map(tab => {
      if (tab.kind === "panel") return null
      if (tab.kind === "file") {
        const access = tab.root ? accessFor(tab.root) : inherited
        const owner = tab.root ? trees.find(tree => sameFileRoot(tree.root, tab.root)) : workingTree
        return <TabsContent key={tab.id} value={tab.id} className="workbench-view" forceMount={tab.directory ? undefined : true}>
          {access ? <WorkspaceAccessContext.Provider value={access}>
            <ProjectFile tabId={tab.id} active={active === tab.id} key={`${tab.staged}:${tab.fragment ?? ""}`} directory={tab.root?.directory ?? tab.directory ?? directory} path={tab.path} staged={tab.staged}
              status={tab.directory ? undefined : owner?.data} readStatus={!!tab.root && !owner}
              report={!tab.directory && owner === workingTree ? session.files.find(file => file.file === tab.path && file.status !== "deleted") : undefined}
              refreshKey={owner?.revision ?? 0}
              fragment={active === tab.id ? tab.fragment : undefined} openFile={(path, fragment) =>
                open({ id: uid(), kind: "file", path, directory: tab.directory, root: tab.root, fragment })} />
          </WorkspaceAccessContext.Provider> : <p className="inspector-note" role="alert">This file’s original folder is unavailable.</p>}
        </TabsContent>
      }
      if (active !== tab.id) return null
      const chat = tab.kind === "side-chat" ? sideChats.find(chat => chat.id === tab.chatId) : undefined
      return <TabsContent key={tab.id} value={tab.id} className="workbench-view">
        {tab.kind === "browser" && <BrowserPane directory={directory} tabId={tab.id} url={tab.url} launcher={launcher}
          onUrl={url => saveUrl(tab.id, url)} onPage={page => savePage(tab.id, page)} />}
        {tab.kind === "plan" && <PlanPane markdown={tab.markdown} />}
        {tab.kind === "side-chat" && (chat ? renderSideChat(chat) : <p className="p-4 text-muted-foreground">This side chat is no longer available.</p>)}
      </TabsContent>
    })}
  </Tabs>
}
