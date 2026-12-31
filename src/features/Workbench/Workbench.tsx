import type { PreviewRoute } from "@/shared/previewPorts"
import type { WorkspaceRunner } from "@/shared/runner"
import { Add01Icon, ArrowExpand01Icon, BubbleChatIcon, ArrowShrink01Icon, CircleDotIcon, ComputerTerminal01Icon, Cancel01Icon, Delete02Icon, Folder01Icon, GitCommitIcon, GitPullRequestIcon, Globe02Icon, Image01Icon, MessageMultiple01Icon, Note01Icon, SmartPhone01Icon, Video01Icon } from "@hugeicons/core-free-icons"
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { isTauri } from "@tauri-apps/api/core"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Icon } from "@/components/ui/icon"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BrowserPane, discardBrowser, type BrowserPage } from "./Browser/BrowserPane"
import { useBrowserProfilesSupported } from "./Browser/browserSupport"
import { elementToken } from "./Browser/previewElement"
import { ChangesReview } from "./Git/ChangesReview"
import { UncommittedDiffTotals } from "./Git/DiffCounts"
import type { FileRevision } from "./Files/FileDiff"
import { sameFileRoot } from "./projectRoots"
import type { WorkingTree } from "./Git/projectGit"
import { FileTypeIcon, fileName } from "./Files/FileTypeIcon"
import { IconButton } from "@/components/IconButton"
import { useWorkspacePreferences } from "@/shared/PreferencesProvider"
import { ProjectFile, ProjectFiles } from "./Files/ProjectFiles"
import { fileEditDraft, fileEditDirty, fileEditDirtyRevision, setFileEditDraft, subscribeFileEdits } from "./Files/fileEditDrafts"
import { activeWorkbenchTab, addReferenceToChatDraft, appendToChatDraft, projectName, SessionTime, summaryOf, ThreadMenu, uid, workbenchTabs } from "@/features/Sessions"
import type { Session, SessionEdit, WorkbenchTab } from "@/features/Sessions"
import { WorkspaceAccessContext, useWorkspaceAccess } from "@/features/Hub"
import type { WorkspaceAccess } from "@/shared/hosts"
import type { FileRoot } from "@/features/Sessions"
import { closeWorkbenchTab, openWorkbenchTab, selectWorkbenchTab } from "@/features/Sessions"
import { AddToChat, AskInSideChat, PlanPane, planTitle, ReplyMediaPane } from "@/features/Conversations"
import { isReplyVideo } from "@/shared/replyMedia"
import { gitHubRefLabel, type GitHubItemStatus, type GitHubRef } from "@/shared/github"
import { prColor, prIcons } from "./Git/pullRequestStatus"
import { ScratchpadPane } from "./Scratchpads/ScratchpadPane"
import { ScratchpadsSection } from "./Scratchpads/ScratchpadsSection"
import type { ProjectScratchpadsStore } from "./Scratchpads/useProjectScratchpads"
import type { SimulatorChatBinding } from "@/shared/simulator"

const GitHubPane = lazy(() => import("./GitHub/GitHubPane"))
const SimulatorPane = lazy(() => import("./Simulator").then(mod => ({ default: mod.SimulatorPane })))
const tabTriggerClass = "min-w-0 flex-1 justify-start rounded-xl px-1.5 text-[length:13px] font-normal hover:bg-transparent data-[state=active]:bg-transparent data-[state=active]:text-foreground"

function tabTitle(tab: WorkbenchTab, chat?: Session, scratchpads?: ProjectScratchpadsStore) {
  if (tab.kind === "panel") return tab.id === "changes" ? "Changes" : "Files"
  if (tab.kind === "file") return fileName(tab.path)
  if (tab.kind === "side-chat") return chat?.title ?? "Side chat"
  if (tab.kind === "plan") return planTitle(tab.markdown)
  if (tab.kind === "media") return tab.file ? tab.file.name : tab.image.alt
  if (tab.kind === "scratchpad") {
    const pad = tab.scratchpadId ? scratchpads?.pads.find(entry => entry.id === tab.scratchpadId) : undefined
    const draft = tab.draftId ? scratchpads?.drafts.find(entry => entry.draftId === tab.draftId) : undefined
    return pad?.title || draft?.title.trim() || "Untitled scratchpad"
  }
  if (tab.kind === "github") return tab.title ?? `${tab.ref.repo ?? "GitHub"} ${gitHubRefLabel(tab.ref)}`
  if (tab.kind === "simulator") return tab.deviceName ?? "Simulator"
  if (!tab.url) return "New tab"
  try {
    return new URL(tab.url).host || "Browser"
  } catch {
    return "Browser"
  }
}

function revealTab(trigger: Element) {
  const strip = trigger.closest('[data-slot="workbench-header"]')
  if (!strip || strip.scrollWidth <= strip.clientWidth) return
  const viewport = strip.getBoundingClientRect()
  const padding = getComputedStyle(strip)
  const left = viewport.left + (parseFloat(padding.scrollPaddingLeft) || 0)
  const right = viewport.right - (parseFloat(padding.scrollPaddingRight) || 0)
  const tab = (trigger.closest('[data-slot="workbench-tab"]') ?? trigger).getBoundingClientRect()
  const target = tab.width <= right - left ? tab : trigger.getBoundingClientRect()
  if (target.width > right - left) strip.scrollLeft += padding.direction === "rtl" ? target.right - right : target.left - left
  else if (target.left < left) strip.scrollLeft += target.left - left
  else if (target.right > right) strip.scrollLeft += target.right - right
}

export function Workbench({ visible, openBrowserSettings, attachScreenshot, simulatorBinding, projectId, prWritingModelId, runner, directory, roots, activeRoot, revealedFolder, accessFor, session, edit, trees, reviewTrees, reviewChat, sideChats, sideChatAction, isChatWorking, renderSideChat, createSideChat, onCloseSideChat, scratchpads, onDeleteScratchpad, onDiscardScratchpadDraft, terminalOpen, toggleTerminal, onLastTabClose, onBrowserCloseError, fullscreen, toggleFullscreen, nativeOverlay, headerStart, headerActions }: {
  visible: boolean
  openBrowserSettings: () => void
  attachScreenshot?: (file: File) => Promise<void>
  simulatorBinding?: SimulatorChatBinding
  projectId: string
  prWritingModelId?: string
  runner?: WorkspaceRunner
  directory: string
  roots: FileRoot[]
  activeRoot?: FileRoot
  revealedFolder?: { root: FileRoot; path: string }
  accessFor: (root: FileRoot) => WorkspaceAccess | undefined
  session: Session
  edit: (update: SessionEdit) => void
  trees: WorkingTree[]
  reviewTrees?: WorkingTree[]
  reviewChat?: Session
  sideChats: Session[]
  sideChatAction: (id: string, action: "rename" | "delete", trigger: HTMLElement) => void
  isChatWorking: (chat: Session) => boolean
  renderSideChat: (chat: Session) => ReactNode
  createSideChat?: (modelId?: string, prompt?: string) => void
  /** Lets the desktop drop a side chat that was closed before anything was sent. */
  onCloseSideChat?: (id: string) => void
  scratchpads?: ProjectScratchpadsStore
  onDeleteScratchpad?: (id: string) => Promise<void>
  onDiscardScratchpadDraft?: (draftId: string) => void
  terminalOpen: boolean
  toggleTerminal: () => void
  onLastTabClose: () => void
  onBrowserCloseError: () => void
  fullscreen?: boolean
  toggleFullscreen?: () => void
  nativeOverlay: boolean
  headerStart?: ReactNode
  headerActions: ReactNode
}) {
  const inherited = useWorkspaceAccess()
  const { preferences, update } = useWorkspacePreferences()
  const visibleSideChats = sideChats.filter(chat => !preferences.archivedChats.includes(chat.id))
  const tabs = workbenchTabs(session, sideChats)
  const workingTree = trees[0]
  const active = activeWorkbenchTab(session, tabs)
  const activeTab = tabs.find(tab => tab.id === active)
  const changesTab = tabs.find((tab): tab is Extract<WorkbenchTab, { kind: "panel"; id: "changes" }> => tab.kind === "panel" && tab.id === "changes")
  const changesTrees = changesTab?.chatId ? reviewTrees ?? [] : trees
  const review = changesTab?.review
  const heading = useRef<HTMLDivElement>(null)
  const focusTab = useRef(false)
  const [browserAddresses, setBrowserAddresses] = useState<Record<string, string>>({})
  const [browserPages, setBrowserPages] = useState<Record<string, BrowserPage | undefined>>({})
  const [discardFile, setDiscardFile] = useState<Extract<WorkbenchTab, { kind: "file" }>>()
  useSyncExternalStore(subscribeFileEdits, fileEditDirtyRevision)
  const seenFileTabs = useRef<{ sessionId: string; ids: Set<string> }>({ sessionId: session.id, ids: new Set() })
  useEffect(() => {
    const current = new Set(tabs.filter(tab => tab.kind === "file").map(tab => tab.id))
    if (seenFileTabs.current.sessionId === session.id) {
      for (const id of seenFileTabs.current.ids) if (!current.has(id)) setFileEditDraft(id)
    }
    seenFileTabs.current = { sessionId: session.id, ids: current }
  }, [session.id, tabs])
  const browserScope = inherited.id ?? inherited.label(directory)

  useLayoutEffect(() => {
    if (!visible) return
    const trigger = heading.current?.querySelector<HTMLButtonElement>('[role="tab"][data-state="active"]')
    if (focusTab.current) trigger?.focus({ preventScroll: true })
    focusTab.current = false
    if (!trigger) return
    // Defer tab-strip measurement past parent panel resize so opening the workbench never forces a pre-resize reflow.
    const frame = requestAnimationFrame(() => { if (trigger.isConnected) revealTab(trigger) })
    return () => cancelAnimationFrame(frame)
  }, [active, fullscreen, tabs.length, visible])

  function select(id: string) {
    if (active === id) return
    edit(current => selectWorkbenchTab(current, id))
  }

  function open(tab: WorkbenchTab) {
    focusTab.current = true
    edit(current => openWorkbenchTab(current, tab))
  }
  const openLatest = useEffectEvent(open)
  const openLinkedFile = useCallback((path: string, fragment?: string, tabDirectory?: string, tabRoot?: FileRoot) => {
    openLatest({ id: uid(), kind: "file", path, directory: tabDirectory, root: tabRoot, fragment })
  }, [])

  // Choosing from an empty New tab fills that tab. Command or Control keeps it and opens a new one.
  function launch(tab: WorkbenchTab, event?: { metaKey: boolean; ctrlKey: boolean }) {
    const blank = activeTab?.kind === "browser" && activeTab.id !== session.id && !event?.metaKey && !event?.ctrlKey &&
      !(browserAddresses[activeTab.id] ?? (preferences.browserRemember ? activeTab.url : undefined)) && !browserPages[activeTab.id] ? activeTab : undefined
    open(tab)
    if (blank) close(blank, false, true)
  }

  const openFile = useCallback((path: string, revision: FileRevision, root: FileRoot) => {
    openLatest({ id: uid(), kind: "file", path, root, staged: revision?.stage === "staged" || undefined })
  }, [])

  const tabsRef = useRef(tabs)
  tabsRef.current = tabs

  function close(tab: WorkbenchTab, restoreFocus: boolean, replaced = false, discard = false) {
    if (tab.kind === "file") {
      const draft = fileEditDraft(tab.id)
      if (draft?.saving) return
      if (!discard && fileEditDirty(draft)) { setDiscardFile(tab); return }
      if (draft) setFileEditDraft(tab.id)
    }
    focusTab.current = restoreFocus
    const closingLast = !replaced && tabsRef.current.length === 1 && tabsRef.current[0].id === tab.id
    edit(current => closeWorkbenchTab(current, tab.id, sideChats))
    if (closingLast) onLastTabClose()
    if (tab.kind === "side-chat") onCloseSideChat?.(tab.chatId)
    // A draft scratchpad that was never filled in is not worth keeping.
    const draft = tab.kind === "scratchpad" && tab.draftId ? scratchpads?.drafts.find(entry => entry.draftId === tab.draftId) : undefined
    if (draft && !(draft.title.trim() || draft.markdown.trim() || draft.board.nodes.length || draft.images.length)) {
      if (onDiscardScratchpadDraft) onDiscardScratchpadDraft(draft.draftId)
      else scratchpads?.discardDraft(projectId, draft.draftId)
    }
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

  const lastWorkbenchInteraction = useRef(false)
  const workbenchRoot = useRef<HTMLDivElement>(null)
  const closeFromShortcut = useEffectEvent((event: Event) => {
    const previewFocused = (event as CustomEvent<boolean>).detail
    const focus = document.activeElement
    if (event.defaultPrevented || !activeTab || (!previewFocused && focus?.closest('[data-slot="session-bottom-pane"]'))) return
    const ownsFocus = previewFocused ? activeTab.kind === "browser" :
      fullscreen || workbenchRoot.current?.contains(focus) || lastWorkbenchInteraction.current
    if (!ownsFocus) return
    event.preventDefault()
    close(activeTab, true)
  })

  useEffect(() => {
    if (!visible) {
      lastWorkbenchInteraction.current = false
      setDiscardFile(undefined)
      return
    }
    const rememberFocus = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || target === document.body) return
      const workbench = workbenchRoot.current
      const inside = Boolean(workbench?.contains(target))
      lastWorkbenchInteraction.current = inside
      // A click on text or empty space moves no focus, so take it here: Command+W then closes this pane's tab instead of falling through to the window.
      if (event.type === "pointerdown" && inside && workbench && !workbench.contains(document.activeElement)) {
        workbench.focus({ preventScroll: true })
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!navigator.platform.startsWith("Mac") || !event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.key.toLowerCase() !== "w" || event.defaultPrevented) return
      if (!(event.target instanceof Element) || !event.target.closest('[data-slot="workbench"]')) return
      const closeEvent = new CustomEvent("helios-close-workbench", { cancelable: true, detail: false })
      window.dispatchEvent(closeEvent)
      if (closeEvent.defaultPrevented) event.preventDefault()
    }
    document.addEventListener("pointerdown", rememberFocus, true)
    document.addEventListener("focusin", rememberFocus, true)
    // AppKit owns Command+W in the desktop app. The DOM route is for the standalone renderer.
    const domShortcut = !isTauri()
    if (domShortcut) window.addEventListener("keydown", onKeyDown)
    window.addEventListener("helios-close-workbench", closeFromShortcut)
    return () => {
      document.removeEventListener("pointerdown", rememberFocus, true)
      document.removeEventListener("focusin", rememberFocus, true)
      if (domShortcut) window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("helios-close-workbench", closeFromShortcut)
    }
  }, [visible])

  function saveUrl(id: string, url: string, preview?: PreviewRoute) {
    setBrowserAddresses((addresses) => addresses[id] === url ? addresses : { ...addresses, [id]: url })
    if (!preview && (!preferences.browserRemember || inherited.remote(directory))) return
    edit(current => {
      const tabs = workbenchTabs(current)
      const tab = tabs.find(tab => tab.kind === "browser" && tab.id === id)
      if (!tab || tab.kind !== "browser" || (tab.url === url && JSON.stringify(tab.preview) === JSON.stringify(preview))) return {}
      return { workbenchTabs: tabs.map(entry => entry === tab ? { ...tab, url, preview } : entry) }
    })
  }

  const addReferenceToChat = (text: string) => addReferenceToChatDraft(edit, session.id, text)
  const askModels = runner?.models ?? []
  const askContext = createSideChat && askModels.length ? { models: askModels, defaultModelId: session.modelId, ask: createSideChat } : undefined

  // A reference inside a GitHub item reads through the same checkout. Choosing a repository replaces the shorthand tab.
  function openGitHub(from: Extract<WorkbenchTab, { kind: "github" }>, ref: GitHubRef) {
    open(from.ref.repo ? { ...from, id: uid(), ref, title: undefined, pull: undefined, status: undefined } : { ...from, ref })
  }

  function renameGitHub(id: string, title: string, pull: boolean, status: GitHubItemStatus | undefined) {
    edit(current => {
      const tabs = workbenchTabs(current)
      return tabs.some(tab => tab.id === id && tab.kind === "github" && (tab.title !== title || tab.pull !== pull || tab.status !== status))
        ? { workbenchTabs: tabs.map(tab => tab.id === id && tab.kind === "github" ? { ...tab, title, pull, status } : tab) } : {}
    })
  }

  const openedBrowserTabs = useRef(new Set<string>())
  const mountedBrowsers = useRef(new Set<string>())
  const profilesSupported = useBrowserProfilesSupported()
  if (visible && activeTab?.kind === "browser" && profilesSupported !== undefined) mountedBrowsers.current.add(activeTab.id)
  useEffect(() => {
    const openIds = new Set(tabs.filter(tab => tab.kind === "browser").map(tab => tab.id))
    for (const id of mountedBrowsers.current) if (!openIds.has(id)) mountedBrowsers.current.delete(id)
  }, [tabs])
  // A temporary chat browses privately, including tabs pinned to a named profile before it became temporary.
  const browserProfiles = profilesSupported && !session.temporary ? preferences.browserProfiles : []
  const knownProfile = (id?: string) => id === "private" || browserProfiles.some(profile => profile.id === id) ? id : undefined
  /** A tab's own choice, else the project's profile; only private in a temporary chat. */
  function browserProfile(tab: Extract<WorkbenchTab, { kind: "browser" }>) {
    return knownProfile(tab.profile) ?? knownProfile(preferences.browserProjectProfiles[projectId]) ?? browserProfiles[0]?.id ?? "private"
  }
  // Pin each tab to the profile it first opened with, so a later project choice changes only new tabs.
  const unpinned = profilesSupported ? tabs.filter(tab => tab.kind === "browser" && !knownProfile(tab.profile)).map(tab => tab.id).join() : ""
  const pinProfiles = useEffectEvent((ids: string[]) => edit(current => ({ workbenchTabs: workbenchTabs(current)
    .map(tab => tab.kind === "browser" && ids.includes(tab.id) ? { ...tab, profile: browserProfile(tab) } : tab) })))
  useEffect(() => { if (unpinned) pinProfiles(unpinned.split(",")) }, [unpinned])

  function saveProfile(id: string, profile: string) {
    edit(current => {
      const tabs = workbenchTabs(current)
      return { workbenchTabs: tabs.map(tab => tab.kind === "browser" && tab.id === id ? { ...tab, profile } : tab) }
    })
    // Picking a named profile also makes it the project's profile for new tabs.
    if (profilesSupported && profile !== "private" && !session.temporary) update(current => ({ browserProjectProfiles: { ...current.browserProjectProfiles, [projectId]: profile } }))
  }

  function openBrowserTab(url: string, profile: string, preview?: PreviewRoute) {
    const id = uid()
    openedBrowserTabs.current.add(id)
    open({ id, kind: "browser", url, profile, preview })
  }

  function savePage(id: string, page: BrowserPage) {
    setBrowserPages(pages => {
      const current = pages[id]
      return current?.url === page.url && current.title === page.title && current.favicon === page.favicon
        ? pages : { ...pages, [id]: page }
    })
  }

  useLayoutEffect(() => { setBrowserPages({}) }, [browserScope])

  // The explorer beside a full-view file opens at that file's folder. A stable object keeps its search from resetting on every render.
  const activeFile = activeTab?.kind === "file" ? activeTab : undefined
  const openFolderRoot = activeFile?.root ?? activeRoot
  const openFolderComputer = openFolderRoot?.computerId
  const openFolderDirectory = openFolderRoot?.directory
  const openFolderPath = activeFile?.path.split("/").slice(0, -1).join("/")
  const openFolder = useMemo(() => fullscreen && openFolderComputer && openFolderDirectory && openFolderPath
    ? { root: { computerId: openFolderComputer, directory: openFolderDirectory }, path: openFolderPath } : undefined,
    [fullscreen, openFolderComputer, openFolderDirectory, openFolderPath])

  const shortcutClass = "h-auto min-h-[70px] min-w-0 flex-col items-start gap-2 rounded-xl bg-(--settings-surface) px-3 py-2.5 text-start whitespace-normal wrap-anywhere hover:bg-accent focus-visible:bg-accent aria-pressed:bg-accent [&>svg]:text-muted-foreground"
  function createScratchpad(event?: { metaKey: boolean; ctrlKey: boolean }) {
    const created = scratchpads?.createDraft(projectId)
    if (!created) return
    launch({ id: `scratchpad-draft:${created.draftId}`, kind: "scratchpad", draftId: created.draftId }, event)
  }
  const hasMountedBrowser = tabs.some(tab => tab.kind === "browser" && mountedBrowsers.current.has(tab.id))
  const launcher = hasMountedBrowser && <>
    <div className="grid auto-rows-max grid-cols-[repeat(auto-fit,minmax(min(100%,88px),1fr))] gap-2" role="group" aria-label="Workspace shortcuts">
      <Button className={shortcutClass} variant="ghost" aria-pressed={terminalOpen} onClick={toggleTerminal}><Icon icon={ComputerTerminal01Icon} />Terminal</Button>
      <Button className={shortcutClass} variant="ghost" onClick={event => launch({ kind: "panel", id: "changes" }, event)}><Icon icon={GitPullRequestIcon} />Changes</Button>
      <Button className={shortcutClass} variant="ghost" onClick={event => launch({ kind: "panel", id: "files" }, event)}><Icon icon={Folder01Icon} />Files</Button>
      <Button className={shortcutClass} variant="ghost" onClick={event => launch({ id: uid(), kind: "simulator" }, event)}><Icon icon={SmartPhone01Icon} />Simulator</Button>
      {createSideChat && <Button className={shortcutClass} variant="ghost" onClick={() => createSideChat()}><Icon icon={MessageMultiple01Icon} />Side chat</Button>}
      {scratchpads && <Button className={shortcutClass} variant="ghost" onClick={event => createScratchpad(event)}><Icon icon={Note01Icon} />Scratchpad</Button>}
    </div>
    {scratchpads && <ScratchpadsSection
      pads={scratchpads.pads}
      drafts={scratchpads.drafts.filter(draft => draft.title.trim() || draft.markdown.trim() || draft.board.nodes.length || draft.images.length || tabs.some(tab => tab.kind === "scratchpad" && tab.draftId === draft.draftId))}
      loading={scratchpads.loading}
      loadError={scratchpads.loadError}
      onCreate={() => createScratchpad()}
      onOpenPad={id => launch({ id: `scratchpad:${id}`, kind: "scratchpad", scratchpadId: id })}
      onOpenDraft={draftId => launch({ id: `scratchpad-draft:${draftId}`, kind: "scratchpad", draftId })}
      onRenamePad={(id, title) => scratchpads.updatePad(projectId, id, { title })}
      onDeletePad={async id => {
        if (onDeleteScratchpad) await onDeleteScratchpad(id)
        else await scratchpads.deletePad(projectId, id)
      }}
      onDiscardDraft={draftId => {
        if (onDiscardScratchpadDraft) onDiscardScratchpadDraft(draftId)
        else scratchpads.discardDraft(projectId, draftId)
      }}
    />}
    {visibleSideChats.length > 0 && <section aria-label="Side chats">
      <h2 className="mb-1 px-2 text-[length:12px] text-muted-foreground">Side chats</h2>
      <ul>
        {visibleSideChats.map(chat => <li key={chat.id} className="group/side-chat flex min-w-0 items-center rounded-lg hover:bg-muted has-[[data-thread-menu-open]]:bg-muted">
          <ThreadMenu closeable={false} deletable={!runner?.delegations?.views().some(task => task.child.id === chat.id)}
            onAction={(action, trigger) => { if (action === "rename" || action === "delete") sideChatAction(chat.id, action, trigger) }}>
          <Button className="w-full min-w-0 flex-1 justify-start gap-3 px-[9px] font-normal hover:bg-transparent" variant="ghost" size="sm" title={chat.title}
            onClick={event => launch({ id: `side-chat:${chat.id}`, kind: "side-chat", chatId: chat.id }, event)}>
            <span className="min-w-0 flex-1 truncate text-left">{chat.title}</span>
            <SessionTime timestamp={chat.updatedAt ?? summaryOf(chat).lastTurn?.startedAt} />
          </Button>
          </ThreadMenu>
        </li>)}
      </ul>
    </section>}
  </>

  const fullViewButton = toggleFullscreen && <IconButton className="size-7 shrink-0 rounded-md" label={fullscreen ? "Exit full view" : "Full view"} title={fullscreen ? "Exit full view" : "Full view"} aria-pressed={fullscreen} onClick={toggleFullscreen}>
    <Icon icon={fullscreen ? ArrowShrink01Icon : ArrowExpand01Icon} size={16} />
  </IconButton>
  // The chat's composer floats over full view only when turned on here.
  const composerButton = fullscreen && toggleFullscreen && <IconButton className="size-7 shrink-0 rounded-md" label={preferences.fullViewComposer ? "Hide composer" : "Show composer"}
    title={preferences.fullViewComposer ? "Hide composer" : "Show composer"} aria-pressed={preferences.fullViewComposer}
    onClick={() => update(current => ({ fullViewComposer: !current.fullViewComposer }))}>
    <Icon icon={BubbleChatIcon} size={16} />
  </IconButton>
  const tabFullView = activeTab?.kind !== "browser" && fullViewButton

  const tabStrip = <>
    <div ref={heading} data-slot="workbench-header"
      className="flex min-h-(--header-height) min-w-0 items-center overflow-x-auto overscroll-x-contain scroll-ps-[7px] ps-[7px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,transparent,black_6px)] rtl:[mask-image:linear-gradient(to_left,transparent,black_6px)]">
      {tabs.length > 0 && <TabsList aria-label="Workspace tabs" onFocusCapture={event => revealTab(event.target)}
        className="shrink-0 gap-1 py-[3px]">
        {tabs.map((tab) => {
          const chat = tab.kind === "side-chat" ? sideChats.find(chat => chat.id === tab.chatId) : undefined
          const working = chat && isChatWorking(chat)
          const url = tab.kind === "browser" ? browserAddresses[tab.id] ?? (preferences.browserRemember ? tab.url : undefined) : undefined
          const page = tab.kind === "browser" ? browserPages[tab.id] : undefined
          const title = page?.title || (tab.kind === "browser" && tab.id === session.id && !url ? "Preview"
            : tabTitle(tab.kind === "browser" ? { ...tab, url: url ?? page?.url } : tab, chat, scratchpads))
          const dirty = tab.kind === "file" && fileEditDirty(fileEditDraft(tab.id))
          const icon = tab.kind === "panel" ? tab.id === "changes" ? GitPullRequestIcon : Folder01Icon
            : tab.kind === "side-chat" ? MessageMultiple01Icon : tab.kind === "plan" || tab.kind === "scratchpad" ? Note01Icon
            : tab.kind === "media" ? tab.file && isReplyVideo(tab.file) ? Video01Icon : Image01Icon
            : tab.kind === "github" ? "sha" in tab.ref ? GitCommitIcon : tab.pull === false ? CircleDotIcon : prIcons[tab.status ?? "open"]
            : tab.kind === "simulator" ? SmartPhone01Icon
            : url || page?.url ? Globe02Icon : Add01Icon
          return <div className="flex max-w-[155px] min-w-0 shrink-0 items-center rounded-xl data-active:bg-accent hover:bg-muted has-[[role=tab]:focus-visible]:bg-muted data-[counts]:max-w-none" data-slot="workbench-tab" data-active={active === tab.id || undefined} data-counts={tab.id === "changes" || undefined} key={tab.id}>
            {chat ? <ThreadMenu closeable={false} deletable={!runner?.delegations?.views().some(task => task.child.id === chat.id)}
              onAction={(action, trigger) => { if (action === "rename" || action === "delete") sideChatAction(chat.id, action, trigger) }}>
              <TabsTrigger className={tabTriggerClass}
                value={tab.id} title={title} aria-description={working ? "Working" : undefined} aria-keyshortcuts="Delete"
                onKeyDown={event => { if (event.key === "Delete") { event.preventDefault(); close(tab, true) } }}>
                {working ? <span className="flex size-[14px] shrink-0 items-center justify-center [&>svg]:shrink-0"><HeliosMark size={24} cubesOnly decorative loading /></span> : <Icon icon={icon} size={14} />}
                <span className="truncate">{title}</span>
              </TabsTrigger>
            </ThreadMenu> : <TabsTrigger className={tabTriggerClass}
              value={tab.id} title={dirty ? `${title} · Unsaved` : title} aria-description={working ? "Working" : tab.kind === "file" ? [dirty ? "Unsaved changes" : undefined, [tab.directory?.replace(/\/$/, "") ?? tab.root?.directory, tab.path].filter(Boolean).join("/")].filter(Boolean).join(". ") : tab.kind === "github" ? tab.status : url} aria-keyshortcuts="Delete"
              onKeyDown={(event) => { if (event.key === "Delete") { event.preventDefault(); close(tab, true) } }}>
              {working ? <span className="flex size-[14px] shrink-0 items-center justify-center [&>svg]:shrink-0"><HeliosMark size={24} cubesOnly decorative loading /></span>
                : tab.kind === "file" ? <FileTypeIcon path={tab.path} />
                : page?.favicon ? <img className="shrink-0 object-contain" width={14} height={14} src={page.favicon} alt="" draggable={false} />
                : <Icon icon={icon} size={14} className={tab.kind === "github" && tab.status ? prColor(tab.status) : tab.kind === "scratchpad" && tab.scratchpadId ? "text-(--scratchpad-mention)" : undefined} />}
              <span className="truncate">{title}{tab.kind === "file" && !tab.directory && tab.root && (roots.length > 1 || tab.root.computerId !== activeRoot?.computerId) ? ` · ${projectName(tab.root.directory)}` : ""}</span>
              {tab.id === "changes" && <UncommittedDiffTotals trees={changesTrees} />}
              {tab.kind === "simulator" && simulatorBinding?.agentDriving && tab.computerId === simulatorBinding.computerId && tab.deviceId === simulatorBinding.deviceId && (
                <span aria-label="Agent driving simulator" className="size-1.5 shrink-0 animate-pulse rounded-full bg-(--running) motion-reduce:animate-none" />
              )}
              {dirty && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />}
            </TabsTrigger>}
            {active === tab.id && chat && !runner?.delegations?.views().some(task => task.child.id === chat.id) && <IconButton
              className="shrink-0 text-muted-foreground" label={`Delete ${title}`} title="Delete side chat" size="icon-xs"
              onClick={event => sideChatAction(chat.id, "delete", event.currentTarget)}><Icon icon={Delete02Icon} size={13} /></IconButton>}
            {active === tab.id && <IconButton className="shrink-0 text-muted-foreground" label={`Close ${title}`} title={`Close ${title}`} size="icon-xs"
              onClick={() => close(tab, true)}><Icon icon={Cancel01Icon} size={13} /></IconButton>}
          </div>
        })}
      </TabsList>}
    </div>
    <div className="ms-1 flex shrink-0 items-center">
      <IconButton label="New tab" title="New tab" onClick={() => open({ id: uid(), kind: "browser" })}><Icon icon={Add01Icon} size={16} /></IconButton>
      {activeTab?.kind !== "browser" && composerButton}
      {tabFullView}
    </div>
  </>

  return <Tabs ref={workbenchRoot} data-workspace-focus tabIndex={-1} value={active} onValueChange={select} activationMode="manual" className="min-h-0 min-w-0 flex-1 gap-0" data-slot="workbench"
    data-side-chat={activeTab?.kind === "side-chat" || undefined} data-browser={activeTab?.kind === "browser" || undefined}>
    <div className="flex h-[44px] min-w-0 shrink-0 items-center pe-3 select-none" data-tauri-drag-region={nativeOverlay || undefined}>
      {headerStart}
      {tabStrip}
      <div className="flex-1 self-stretch" data-tauri-drag-region={nativeOverlay || undefined} />
      {headerActions}
    </div>
    <div className="flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden">
      {/* Full view keeps one mounted explorer beside open file tabs so switching files doesn't remount the tree. */}
      {fullscreen && activeFile && <aside aria-label="Project files" className="flex w-64 shrink-0 flex-col border-e border-border/30">
        <ProjectFiles chatId={session.id} directory={directory} revision={trees.reduce((sum, tree) => sum + tree.filesRevision, 0)} roots={roots} activeRoot={activeFile.root ?? activeRoot}
          revealedFolder={openFolder} accessFor={accessFor} openFile={(path, root) => open({ id: uid(), kind: "file", path, root })} onRefresh={workingTree.refresh} />
      </aside>}
      {changesTab && (!changesTab.chatId || reviewChat?.id === changesTab.chatId) && <TabsContent value="changes" className="min-h-0 min-w-0 flex-col overflow-hidden data-[state=active]:flex data-[state=inactive]:hidden" data-slot="workbench-view" forceMount>
        <ChangesReview visible={visible && active === "changes"} prWritingModelId={prWritingModelId} key={changesTab.chatId ?? session.id} tab={changesTab} session={changesTab.chatId ? reviewChat : session} review={review} runner={runner}
          trees={changesTrees} openFile={openFile} chooseLastTurn={() => open({ ...changesTab, review: undefined, source: "turn" })} activeRoot={changesTab.chatId ? reviewTrees?.[0]?.root : activeRoot} />
      </TabsContent>}
      {tabs.some(tab => tab.id === "files") && <TabsContent value="files" className="min-h-0 min-w-0 flex-col overflow-auto data-[state=active]:flex data-[state=inactive]:hidden" data-slot="workbench-view" forceMount>
        <ProjectFiles chatId={session.id} directory={directory} revision={trees.reduce((sum, tree) => sum + tree.filesRevision, 0)} roots={roots} activeRoot={activeRoot} revealedFolder={revealedFolder} accessFor={accessFor}
          openFile={(path, root) => open({ id: uid(), kind: "file", path, root })} onRefresh={workingTree.refresh} />
      </TabsContent>}
      {tabs.map(tab => {
        if (tab.kind === "panel") return null
        if (tab.kind === "file") {
          const access = tab.root ? accessFor(tab.root) : inherited
          // An external preview can retain its computer's access without becoming editable.
          const pinned = !!tab.root && !tab.directory
          const owner = tab.directory ? undefined : tab.root ? trees.find(tree => sameFileRoot(tree.root, tab.root)) : workingTree
          return <TabsContent key={tab.id} value={tab.id} className="min-h-0 min-w-0 flex-col overflow-auto data-[state=active]:flex data-[state=inactive]:hidden" data-slot="workbench-view" forceMount={tab.directory ? undefined : true}>
            {access ? <WorkspaceAccessContext.Provider value={access}>
              <ProjectFile tabId={tab.id} active={active === tab.id} key={`${tab.staged}:${tab.fragment ?? ""}`} directory={tab.directory ?? tab.root?.directory ?? directory} path={tab.path} staged={tab.staged}
                pinned={pinned} onSaved={owner?.refresh}
                status={owner?.data} readStatus={pinned && !owner}
                report={!tab.directory && owner === workingTree ? session.files.find(file => file.file === tab.path && file.status !== "deleted") : undefined}
                refreshKey={owner?.revision ?? 0} filesRevision={owner?.filesRevision ?? 0}
                fragment={active === tab.id ? tab.fragment : undefined} tabDirectory={tab.directory} tabRoot={tab.root} openFile={openLinkedFile} />
            </WorkspaceAccessContext.Provider> : <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="alert">This file’s original folder is unavailable.</p>}
          </TabsContent>
        }
      if (tab.kind === "browser") {
        if (!mountedBrowsers.current.has(tab.id)) return null
        return <TabsContent key={tab.id} value={tab.id} forceMount className="min-h-0 min-w-0 flex-col overflow-clip data-[state=active]:flex data-[state=inactive]:hidden" data-slot="workbench-view">
          {profilesSupported !== undefined && <BrowserPane visible={visible && active === tab.id} openSettings={openBrowserSettings} attachScreenshot={attachScreenshot} directory={directory} projectRoots={roots} tabId={tab.id} url={tab.url} launcher={launcher} fullViewButton={fullViewButton} composerButton={composerButton}
            pickElement={description => appendToChatDraft(edit, session.id, `${elementToken(description)} `, "\n")}
            root={tab.preview ?? activeRoot} preview={tab.preview} resolvePreview={runner?.resolvePreview && (route => runner.resolvePreview!(projectId, route))}
            profile={browserProfile(tab)} profiles={browserProfiles} onProfile={profile => saveProfile(tab.id, profile)}
            openTab={(url, preview) => openBrowserTab(url, browserProfile(tab), preview)} opened={openedBrowserTabs.current.has(tab.id)}
            onUrl={(url, preview) => saveUrl(tab.id, url, preview)} onPage={page => savePage(tab.id, page)} />}
        </TabsContent>
      }
      if (active !== tab.id) return null
      const chat = tab.kind === "side-chat" ? sideChats.find(chat => chat.id === tab.chatId) : undefined
      const focus = tab.kind === "github" ? "[&_:is(button,textarea):focus-visible]:outline-2 [&_:is(button,textarea):focus-visible]:-outline-offset-2 [&_:is(button,textarea):focus-visible]:outline-ring" : ""
      return <TabsContent key={tab.id} value={tab.id} className={`min-h-0 min-w-0 flex-col ${tab.kind === "github" || tab.kind === "scratchpad" || tab.kind === "simulator" ? "overflow-hidden" : "overflow-auto"} data-[state=active]:flex data-[state=inactive]:hidden ${focus}`} data-slot="workbench-view">
        {tab.kind === "plan" && <AddToChat.Provider value={text => addReferenceToChatDraft(edit, session.id, text, " ")}><AskInSideChat.Provider value={askContext}><PlanPane markdown={tab.markdown} /></AskInSideChat.Provider></AddToChat.Provider>}
        {/* Hiding the sidebar stops a playing video. */}
        {visible && tab.kind === "media" && <ReplyMediaPane items={tab.gallery ?? [tab]} selected={tab.selected ?? 0} read={runner?.readAttachment}
          select={selected => edit(current => ({ workbenchTabs: workbenchTabs(current).map(entry =>
            entry.id === tab.id && entry.kind === "media" && entry.gallery
              ? { id: tab.id, kind: "media", gallery: entry.gallery, selected, ...entry.gallery[selected] } : entry) }))} />}
        {tab.kind === "scratchpad" && (() => {
          const pad = tab.scratchpadId ? scratchpads?.pads.find(entry => entry.id === tab.scratchpadId) : undefined
          const draft = tab.draftId ? scratchpads?.drafts.find(entry => entry.draftId === tab.draftId) : undefined
          return <ScratchpadPane
            pad={pad}
            draft={draft}
            saveState={pad ? scratchpads?.saveStates[pad.id] : undefined}
            runner={runner}
            onChange={patch => {
              if (!scratchpads) return
              if (pad) scratchpads.updatePad(projectId, pad.id, patch)
              else if (draft) scratchpads.updateDraft(projectId, draft.draftId, patch)
            }}
            onSnapshots={pad && scratchpads ? (board, snapshots) => scratchpads.setSnapshots(projectId, pad.id, board, snapshots) : undefined}
            onSaveDraft={draft && scratchpads ? async () => {
              const saved = await scratchpads.saveDraft(projectId, draft.draftId)
              const nextTab: WorkbenchTab = { id: `scratchpad:${saved.id}`, kind: "scratchpad", scratchpadId: saved.id }
              edit(current => {
                const existingTabs = workbenchTabs(current)
                return {
                  workbenchTabs: existingTabs.map(entry => entry.id === tab.id ? nextTab : entry),
                  activeWorkbenchTab: current.activeWorkbenchTab === tab.id ? nextTab.id : current.activeWorkbenchTab,
                }
              })
            } : undefined}
            onDiscardDraft={draft && scratchpads ? () => {
              close(tab, true)
              if (onDiscardScratchpadDraft) onDiscardScratchpadDraft(draft.draftId)
              else scratchpads.discardDraft(projectId, draft.draftId)
            } : undefined}
            onRetrySave={pad && scratchpads ? () => scratchpads.retrySave(projectId, pad.id).then(() => {}) : undefined}
            onDelete={pad && scratchpads ? async () => {
              if (onDeleteScratchpad) await onDeleteScratchpad(pad.id)
              else await scratchpads.deletePad(projectId, pad.id)
              close(tab, true)
            } : undefined}
          />
        })()}
        {tab.kind === "github" && (runner?.readGitHub ? <Suspense fallback={<div role="status" aria-label="Opening from GitHub" className="m-auto grid place-items-center p-6"><HeliosMark cubesOnly size={36} decorative loading monochrome /></div>}>
          <GitHubPane visible={visible} tab={tab} projectId={projectId} read={runner.readGitHub} open={ref => openGitHub(tab, ref)} rename={(title, pull, status) => renameGitHub(tab.id, title, pull, status)} addToChat={addReferenceToChat} />
        </Suspense> : <p className="p-4 text-sm text-muted-foreground">Connect to the hub to open GitHub items.</p>)}
        {tab.kind === "simulator" && <Suspense fallback={<div role="status" aria-label="Opening Simulator" className="m-auto grid place-items-center p-6"><HeliosMark cubesOnly size={36} decorative loading monochrome /></div>}>
          <SimulatorPane
            visible={visible && active === tab.id}
            threadId={session.id}
            client={runner?.simulator}
            binding={simulatorBinding}
            selection={tab.deviceId && tab.platform && tab.computerId ? { computerId: tab.computerId, platform: tab.platform, deviceId: tab.deviceId, deviceName: tab.deviceName } : undefined}
            onSelect={device => edit(current => {
              const list = workbenchTabs(current)
              return {
                workbenchTabs: list.map(entry => entry.id === tab.id && entry.kind === "simulator"
                  ? { ...entry, computerId: device?.computerId, platform: device?.platform, deviceId: device?.deviceId, deviceName: device?.deviceName }
                  : entry),
              }
            })}
            attachScreenshot={attachScreenshot}
          />
        </Suspense>}
        {visible && tab.kind === "side-chat" && (chat ? renderSideChat(chat) : <p className="p-4 text-muted-foreground">This side chat is no longer available.</p>)}
      </TabsContent>
    })}
    </div>
    <Dialog open={visible && !!discardFile} onOpenChange={open => { if (!open) setDiscardFile(undefined) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard unsaved changes?</DialogTitle>
          <DialogDescription>{discardFile?.path} has unsaved edits.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setDiscardFile(undefined)}>Keep editing</Button>
          <Button type="button" variant="destructive" onClick={() => {
            if (discardFile) close(discardFile, true, false, true)
            setDiscardFile(undefined)
          }}>Discard and close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </Tabs>
}
