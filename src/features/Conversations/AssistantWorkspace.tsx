import type { TurnReview } from "@/features/Sessions"
import { PreviewLinks } from "@/shared/previewLinks"
import { GitHubLinks } from "@/shared/githubLinks"
import { gitHubRefFromUrl, type GitHubRef } from "@/shared/github"
import { requestPullRequest, TurnDiffTotals } from "@/features/Workbench"
import { ToolOutput } from "./Transcript/ToolOutput"
import { accountDevice, modelRunsOn } from "@/shared/devices"
import { delegationWait, responseTurnRoots, type DelegationView } from "@/shared/delegation"
import { antigravityPlanCommand, cursorPlanRequest, isAcpKind, participantDisplayLabel, turnPermission, type AgentCommand, type Approval, type QueuedTurnSettings } from "@/shared/runtime"
import { composerModes, composerModeValue, resolveAcpMode } from "@/shared/acpMode"
import { AlertCircleIcon, ArrowDown02Icon, ArrowUp02Icon, FlashIcon, GitPullRequestIcon, HelpCircleIcon, PlayIcon, PlusSignIcon, ReloadIcon, PauseIcon } from "@hugeicons/core-free-icons"
import { useChatScroll } from "./Transcript/useChatScroll"
import { memo, useCallback, useContext, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { PendingApprovals } from "@/features/Hub"
import { replyIndex } from "./Transcript/liveTurns"
import { MessageFiles } from "./Transcript/MessageText"
import { ReplyChat } from "./GenerativeUi/replyTargets"
import { StableChatContexts, useStableFn } from "./Transcript/StableChatContexts"
import { PromptEditContext, type PromptEditConfig } from "./Transcript/PromptMessageEditor"
import { ComposerSlot } from "./composerSlot"
import { PromptMentions } from "./Composer/PromptMentions"
import { resolveComposerEnter } from "./Composer/composerShortcuts"
import { FlushScratchpads } from "./Composer/scratchpadMentionCatalog"
import { nativeCommandPrompt } from "./Composer/promptTokens"
import { useComposerCommands } from "./Composer/useComposerCommands"
import { DelegationCard } from "./Transcript/DelegationControls"
import { CompareCard } from "./Transcript/CompareCard"
import { AgentIcon } from "@/components/AgentIcon"
import type { ReactNode } from "react"
import { replyFileChanges } from "./Transcript/TurnFiles"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ActivityRow } from "./Transcript/TranscriptActivity"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Message, MessageContent } from "@/components/ui/message"
import { Icon } from "@/components/ui/icon"
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem } from "@/components/ui/select"
import { TranscriptFind } from "./Transcript/TranscriptFind"
import { MessageOutline } from "./Transcript/MessageOutline"
import { replacesUnloadedTurn } from "@/shared/conversationHistory"
import { ComposerSelectTrigger } from "./Composer/ComposerSelectTrigger"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { useWorkspacePreferences } from "@/shared/PreferencesProvider"
import { usePublishNotices } from "@/shared/ChatNotices"
import { modelTurnSettings, type AcpModelOptions, type ChatPermission, type SendCompare, type SendPrompt, type WorkspaceRunner } from "@/shared/runner"
import { latestProposedPlan, PlanDecision } from "./Plans/PlanView"
import { ConversationTimeline } from "./Transcript/ConversationTimeline"
import { addReferenceToChatDraft, pausedThisSession, projectName, sessionStatus, setSessionPause, unreadReplyAt } from "@/features/Sessions"
import type { Session, SessionEdit } from "@/features/Sessions"
import { ChatAttachments } from "./Attachments/ChatAttachments"
import type { ChatAttachment } from "@/shared/chatAttachments"
import { ContextMeter } from "./Composer/ContextMeter"
import { UsageRing } from "@/features/Usage"
import { QueuedFollowUps, type QueueControls } from "./Composer/QueuedFollowUps"
import { heliosMenuCommands } from "./Composer/heliosCommands"
import { modelCommandCalls } from "@/shared/heliosCommands"
import { reasoningEffortOptions } from "@/components/Models/ReasoningEffortSlider"
import { attachmentAccept, useComposerAttachments } from "./Composer/useComposerAttachments"
import { ChatHistoryContext } from "@/shared/chatHistoryContext"

const unavailableSourceImage = async (): Promise<string> => { throw new Error("Source image unavailable") }

/** A thin, dim scrollbar for the transcript at the pane edge, shown while scrolling or hovered. WebKit and WebView2 both honor these pseudo-elements while no standard scrollbar properties are set. The top and footer fades stop 6px (`end-1.5`) short of the edge so they never cover it. */
// WebKit repaints a custom scrollbar thumb when a variable it reads changes, but not when a selector on the
// scroller (an attribute or :hover) changes its own rule, so the thumb's color comes from --scrollbar-thumb.
const thinScrollbar = "[&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:[background:var(--scrollbar-thumb,transparent)] hover:[--scrollbar-thumb:color-mix(in_srgb,var(--muted-foreground)_25%,transparent)] data-scrolling:[--scrollbar-thumb:color-mix(in_srgb,var(--muted-foreground)_25%,transparent)]"
const scrollbarTimers = new WeakMap<HTMLElement, number>()
/** Custom scrollbars never fade on their own, so show the thumb only while scrolling or hovered, like macOS overlay scrollbars. */
function revealScrollbar(element: HTMLElement) {
  if (!element.hasAttribute("data-scrolling")) element.dataset.scrolling = ""
  window.clearTimeout(scrollbarTimers.get(element))
  scrollbarTimers.set(element, window.setTimeout(() => { delete element.dataset.scrolling }, 900))
}

export type RuntimeComposerPanels = {
  setups?: import("@/shared/runtime").SetupView[]
  setupRow?: (id: string, compact?: boolean) => ReactNode
  requests: (inlinePlanId?: string) => ReactNode
  planActions: (approval: Approval) => ReactNode
  queuedFollowUps: QueueControls
}

type Props = {
  computer?: import("@/shared/hosts").WorkspaceComputer
  projectComputers?: import("@/shared/hosts").WorkspaceComputer[]
  openDelegation?: (id: string) => void
  delegationComputerName?: (id: string) => string
  directory: string
  projectSelector?: ReactNode
  routeControls?: ReactNode
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  loading: boolean
  openAgentSettings?: () => void
  openUsageSettings?: () => void
  sourceAccountId?: string
  sourceImage?: (path: string) => Promise<string>
  sourceError?: string
  sourceLoading?: boolean
  retrySource?: () => void
  updatingFiles: boolean
  changeCount: number
  runtimeRequests?: RuntimeComposerPanels
  edit: (update: SessionEdit) => void
  send: SendPrompt
  sendCompare?: SendCompare
  keepCompare?: (taskId: string) => Promise<void>
  judgeCompare?: (groupId: string, modelId: string) => Promise<void>
  editFrom?: (turnId: string, prompt: string, attachments?: ChatAttachment[]) => Promise<void>
  emptyNotice?: ReactNode
  stop: () => void
  reviewChanges: (review?: TurnReview, chatId?: string) => void
  createSideChat?: (modelId?: string) => void
  movesCode?: boolean
  /** Switches computers through the same action as the dock. */
  chooseComputer?: (computer: import("@/shared/hosts").WorkspaceComputer) => void
  isSideChat?: boolean
  splitPane?: boolean
  attachRef?: React.Ref<(chatId: string, file: File) => Promise<string | undefined>>
}

export const AssistantWorkspace = memo(function AssistantWorkspace({ attachRef, computer, projectComputers, openDelegation, delegationComputerName, directory, projectSelector, routeControls, session, runner, running: nativeRunning, loading, openAgentSettings, openUsageSettings, sourceAccountId, sourceImage, sourceError, sourceLoading, retrySource, updatingFiles, changeCount, runtimeRequests, edit, send, sendCompare, keepCompare, judgeCompare, editFrom, emptyNotice, stop, reviewChanges, createSideChat, movesCode, chooseComputer, isSideChat, splitPane }: Props) {
  const history = useContext(ChatHistoryContext)
  const messageFiles = useContext(MessageFiles)
  const openPreview = useContext(PreviewLinks)
  function openPreviewLink(url: string, runId?: string) {
    const recorded = runId && runner?.previewRunRoot?.(session.id, runId)
    const root = recorded || { computerId: computer?.id ?? "local", directory: computer?.directory ?? directory }
    openPreview?.({ ...root, url })
  }
  const openGitHub = useContext(GitHubLinks)
  // Shorthand like `PR #42` resolves through the checkout of the response that wrote it.
  function openGitHubLink(ref: GitHubRef, runId?: string) {
    const recorded = runId && runner?.previewRunRoot?.(session.id, runId)
    openGitHub?.(ref, recorded || { computerId: computer?.id ?? "local", directory: computer?.directory ?? directory }, session.id)
  }
  const approvals = useContext(PendingApprovals)
  const approvalActivity = approvals.get(session.id)
  const waitingForApproval = approvalActivity && !approvalActivity.sending
  const { preferences, update: updatePreferences } = useWorkspacePreferences()
  const historyPending = session.history === "none"
  const empty = !historyPending && session.turns.length === 0 && !session.importInfo
  const [selector, setSelector] = useState<"mode" | "model">()
  const [compareActive, setCompareActive] = useState(false)
  const [compareSelection, setCompareSelection] = useState<string[]>([])
  useEffect(() => { setCompareActive(false) }, [session.id])
  const toggleSelector = (id: NonNullable<typeof selector>) => (open: boolean) => setSelector(current => open ? id : current === id ? undefined : current)
  const sourceOnly = session.importInfo?.continuation === "history-only"
  const remoteSource = Boolean(session.importInfo?.sourceHost && session.importInfo.sourceHost !== "local")
  const lastTurn = session.turns.at(-1)
  const index = lastTurn ? replyIndex(lastTurn) : -1
  const reply = lastTurn && index >= 0 ? `${lastTurn.id}:${index}` : undefined
  const slot = useContext(ComposerSlot)
  const [expandedChat, setExpandedChat] = useState<string>()
  const expanded = Boolean(slot && !isSideChat && !session.parentThreadId && expandedChat === session.id)
  useEffect(() => {
    if (!slot || isSideChat || session.parentThreadId) return
    const dismiss = () => setSelector(undefined)
    const shortcut = (event: Event) => {
      const action = (event as CustomEvent).detail
      if (action === "show") setExpandedChat(session.id)
      else if (action === "hide") setExpandedChat(undefined)
    }
    const keydown = (event: KeyboardEvent) => {
      const mac = navigator.platform.startsWith("Mac")
      if ((mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && event.shiftKey && !event.altKey && !event.repeat && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault()
        setExpandedChat(event.key === "ArrowUp" ? session.id : undefined)
      }
    }
    window.addEventListener("blur", dismiss)
    window.addEventListener("helios-conversation-shortcut", shortcut)
    window.addEventListener("keydown", keydown)
    return () => {
      window.removeEventListener("blur", dismiss)
      window.removeEventListener("helios-conversation-shortcut", shortcut)
      window.removeEventListener("keydown", keydown)
    }
  }, [slot, isSideChat, session.id, session.parentThreadId])
  const conversationId = useId()
  const historyLoading = historyPending || Boolean(sourceLoading && !session.turns.length)
  const { scroller, transcript, footer, container, atLatest, unread, latest, pauseAutoFollow, isFollowing, events } = useChatScroll(session.id, empty, reply, expanded, historyLoading)
  const models = computer?.available === false ? [] : (runner?.models ?? []).filter(model => !computer || modelRunsOn(model.id, computer.id))
  const [composerNotice, setComposerNotice] = useState<{ text: string; error?: boolean }>()
  const [loadingOlder, setLoadingOlder] = useState(false)
  const olderPending = useRef(false)
  const olderAnchor = useRef<{ node: HTMLElement; top: number; token?: number }>(undefined)
  // Follow the existing prompt, independent of a growing reply below it and
  // any scrolling during the fetch. Account for the loading row disappearing.
  useLayoutEffect(() => {
    const anchor = olderAnchor.current
    if (!anchor || (loadingOlder && anchor.token === session.historyPageToken)) return
    const scroll = scroller.current
    if (scroll && transcript.current?.contains(anchor.node)) {
      const top = anchor.node.getBoundingClientRect().top - transcript.current.getBoundingClientRect().top
      const delta = Math.round(top - anchor.top)
      scroll.scrollTop += delta
      anchor.top += delta
    }
    if (!loadingOlder) olderAnchor.current = undefined
  }, [loadingOlder, session.historyPageToken, scroller, transcript])
  // A loaded edit or retry of an unloaded turn hides everything earlier, so there is nothing more to page in.
  const hasEarlier = session.history === "partial" && !replacesUnloadedTurn(session.turns)
  async function pageOlder() {
    if (!history || !hasEarlier || olderPending.current || !scroller.current) return
    olderPending.current = true
    setLoadingOlder(true)
    const node = transcript.current?.querySelector<HTMLElement>("[data-chat-prompt-id]")?.closest<HTMLElement>("[data-turn-group]")
      ?? transcript.current?.querySelector<HTMLElement>("[data-turn-group]")
    if (node && transcript.current) olderAnchor.current = {
      node, top: node.getBoundingClientRect().top - transcript.current.getBoundingClientRect().top, token: session.historyPageToken,
    }
    pauseAutoFollow()
    try {
      await history.loadOlder(session.id)
    } catch (error) { setComposerNotice({ text: String(error), error: true }) }
    finally { olderPending.current = false; setLoadingOlder(false) }
  }
  const [changingDelegation, setChangingDelegation] = useState(false)
  const accountOf = (modelId?: string) => modelId?.split("/")[0]
  const account = accountOf(session.modelId)
  const originalSelected = sourceOnly && !session.participantId && (!account || account === sourceAccountId)
  const selectedModel = models.find(model => model.id === session.modelId)
  const memberModel = selectedModel?.id
  const originalAvailable = Boolean(sourceAccountId && models.some(model => accountOf(model.id) === sourceAccountId) && runner?.resumeSource)
  const participantReady = originalSelected ? originalAvailable : !runner?.models || Boolean(memberModel)
  function chooseModel(modelId: string) {
    const target = accountOf(modelId)
    changeSettings({ modelId, ...(target !== account ?
      { participantId: undefined, agentMode: undefined, reasoningEffort: undefined, fast: undefined } : {}) })
  }
  const providerKind = selectedModel?.providerKind
  const native = isAcpKind(providerKind)
  const catalog = runner?.models
  const loadAcpOptions = runner?.acpModelOptions
  const acpModelId = providerKind === "acp" ? memberModel : undefined
  const [, setLoadedAcpOptions] = useState<AcpModelOptions>()
  useEffect(() => {
    if (!acpModelId || !loadAcpOptions) return
    let active = true
    void loadAcpOptions(acpModelId).then(options => {
      if (active) setLoadedAcpOptions(options)
    }).catch(() => {
      if (active) setComposerNotice({ text: "Could not load the selected agent’s model options.", error: true })
    })
    return () => { active = false }
  }, [acpModelId, loadAcpOptions, catalog])
  const nativeModes = selectedModel?.capabilities?.modes ?? []
  const selectedNativeMode = nativeModes.some(mode => mode.id === session.agentMode) ? session.agentMode : undefined
  const agentMode = providerKind === "acp" ? selectedNativeMode ?? selectedModel?.capabilities?.currentMode
    : native ? resolveAcpMode(providerKind, nativeModes, turnPermission(selectedModel, session.permission), selectedNativeMode) : undefined
  const delegationViews = runner?.delegations?.views() ?? []
  const childTask = delegationViews.find(task => task.child.id === session.id)
  const childTasks = delegationViews.filter(task => task.parentThreadId === session.id)
  // These notices are listed from the title bar instead of above the composer.
  usePublishNotices(`composer:${session.id}`, [
    ...composerNotice ? [{ id: `composer:${session.id}`, tone: composerNotice.error ? "error" as const : "info" as const, text: composerNotice.text, dismiss: () => setComposerNotice(undefined) }] : [],
    ...childTask && !session.turns.length ? [{ id: `delegated:${session.id}`, tone: childTask.error ? "error" as const : "info" as const, text: childTask.error ?? `Delegated task is ${childTask.state}.` }] : [],
  ])
  const pendingTask = childTasks.find(task => task.state === "running" || task.state === "starting") ??
    childTasks.find(task => delegationWait(task) === "waiting") ?? childTasks.find(task => task.state === "uncertain")
  const parentExecuting = nativeRunning && (lastTurn?.pendingAdmission || lastTurn?.runState === "starting" || lastTurn?.runState === "running")
  const parked = Boolean(pendingTask && !parentExecuting)
  const running = nativeRunning || Boolean(pendingTask)
  const covered = Boolean(slot && !isSideChat && !session.parentThreadId && !expanded)
  const viewVisible = history?.viewVisible ?? true
  const unreadCompletion = !running && unreadReplyAt(session.id, lastTurn, preferences)
  useEffect(() => {
    if (!viewVisible || !unreadCompletion || !atLatest || loading) return
    const markViewed = () => {
      // A full-view workbench covers the main chat, which stays mounted beneath it.
      if (covered || document.hidden || !document.hasFocus() || !scroller.current?.getClientRects().length) return
      updatePreferences(current => (current.readReplies[session.id] ?? current.reviewStartedAt) >= unreadCompletion
        ? current : { readReplies: { ...current.readReplies, [session.id]: unreadCompletion } })
    }
    markViewed()
    window.addEventListener("focus", markViewed)
    document.addEventListener("visibilitychange", markViewed)
    return () => {
      window.removeEventListener("focus", markViewed)
      document.removeEventListener("visibilitychange", markViewed)
    }
  }, [atLatest, loading, unreadCompletion, session.id, scroller, updatePreferences, covered, viewVisible])
  function changeSettings(settings: Partial<Session>) {
    edit(settings)
    if (running) setComposerNotice({ text: "These settings apply to your next turn. Steer uses the current turn’s settings." })
  }
  const latestByChild = new Map<string, DelegationView>()
  // Follow-ups to one child run in turn, so the running one stands for the chat until it settles.
  for (const task of childTasks) {
    if (!["starting", "running", "uncertain"].includes(latestByChild.get(task.child.id)?.state ?? "")) latestByChild.set(task.child.id, task)
  }
  const activeDelegations = [...latestByChild.values()].filter(task => {
    const request = approvals.get(task.child.id)
    return ["queued", "preparing", "starting", "running", "uncertain"].includes(task.state) || Boolean(request && !request.sending)
  })
  const canRun = !!runner && !historyPending && (!childTask || session.turns.length > 0) && computer?.available !== false && participantReady && !running && !updatingFiles
  const sideChat = Boolean(isSideChat || session.parentThreadId)
  const availableComputerIds = useMemo(() => new Set(
    (projectComputers ?? []).filter(entry => entry.available && entry.folders?.length).map(entry => entry.id),
  ), [projectComputers])
  const compareModels = useMemo(() => {
    const all = runner?.models ?? []
    if (!availableComputerIds.size) return models
    return all.filter(item => availableComputerIds.has(accountDevice(item.id.split("/")[0])?.hostId ?? "local"))
  }, [runner?.models, availableComputerIds, models])
  const compareModelIds = useMemo(() => compareSelection.filter(id => compareModels.some(item => item.id === id)), [compareSelection, compareModels])
  const canCompare = Boolean(preferences.allowParallelThreads && sendCompare && !sideChat && !childTask && !sourceOnly && compareModels.length >= 2)
  const comparing = canCompare && compareActive
  const commandModel = computer?.available === false ? undefined :
    selectedModel ?? (originalSelected ? models.find(model => accountOf(model.id) === sourceAccountId) : undefined)
  const files = session.draftAttachments ?? []
  const [sendingFollowUp, setSendingFollowUp] = useState(false)
  const canAttach = Boolean(runner?.uploadAttachment && !sendingFollowUp)
  const imagesAllowed = comparing && compareModelIds.length
    ? compareModelIds.every(id => {
      const entry = compareModels.find(item => item.id === id)
      return !entry || entry.providerKind === "codex" || entry.capabilities?.images === true
    })
    : (!commandModel || commandModel.providerKind === "codex" || commandModel.capabilities?.images === true)
  const attachments = useComposerAttachments(files, runner?.uploadAttachment, edit, imagesAllowed)
  useImperativeHandle(attachRef, () => async (chatId: string, file: File) => {
    if (chatId !== session.id || !canAttach || sourceOnly) return "The original chat cannot accept attachments right now."
    return attachments.add([file])
  })
  // Keep typing local to the chat pane so keystrokes don't re-render Desktop, the sidebar, or open workbench files.
  const [localDraft, setLocalDraft] = useState<{ id: string; text: string; base: string }>(() => ({
    id: session.id, text: session.draft, base: session.draft,
  }))
  const pendingDraft = useRef<{ id: string; text: string; timer: number } | undefined>(undefined)
  const flushedDraft = useRef<{ id: string; text: string } | undefined>(undefined)
  const latestEdit = useRef(edit)
  useLayoutEffect(() => { latestEdit.current = edit })
  const matchesFlush = flushedDraft.current?.id === session.id && flushedDraft.current.text === session.draft
  const draft = localDraft.id === session.id && (localDraft.base === session.draft || matchesFlush) ? localDraft.text : session.draft
  const latestDraft = useRef(draft)
  useLayoutEffect(() => { latestDraft.current = draft })
  useEffect(() => {
    if (localDraft.id === session.id && localDraft.base === session.draft) return
    if (flushedDraft.current?.id === session.id && flushedDraft.current.text === session.draft) {
      flushedDraft.current = undefined
      setLocalDraft(current => current.id === session.id ? { ...current, base: session.draft } : { id: session.id, text: session.draft, base: session.draft })
      return
    }
    if (pendingDraft.current?.id === session.id) {
      window.clearTimeout(pendingDraft.current.timer)
      pendingDraft.current = undefined
    }
    setLocalDraft({ id: session.id, text: session.draft, base: session.draft })
  }, [session.id, session.draft, localDraft.id, localDraft.base])
  const cancelPendingDraft = useCallback(() => {
    const pending = pendingDraft.current
    if (!pending) return
    window.clearTimeout(pending.timer)
    pendingDraft.current = undefined
  }, [])
  const flushDraft = useCallback(() => {
    const pending = pendingDraft.current
    if (!pending) return
    window.clearTimeout(pending.timer)
    pendingDraft.current = undefined
    flushedDraft.current = { id: pending.id, text: pending.text }
    latestEdit.current(current => current.draft === pending.text ? {} : { draft: pending.text })
  }, [])
  const setDraftImmediate = useCallback((next: string) => {
    cancelPendingDraft()
    flushedDraft.current = { id: session.id, text: next }
    setLocalDraft({ id: session.id, text: next, base: session.draft })
  }, [cancelPendingDraft, session.id, session.draft])
  const updateDraft = useCallback((next: string) => {
    setComposerNotice(undefined)
    setLocalDraft({ id: session.id, text: next, base: session.draft })
    cancelPendingDraft()
    // ponytail: 300ms debounce avoids Desktop re-renders per keystroke; blur, send, and unmount flush immediately.
    const timer = window.setTimeout(() => flushDraft(), 300)
    pendingDraft.current = { id: session.id, text: next, timer }
  }, [cancelPendingDraft, flushDraft, session.id, session.draft])
  const editComposer = useCallback((update: Partial<Session>) => {
    if ("draft" in update && update.draft !== undefined) setDraftImmediate(update.draft)
    edit(update)
  }, [edit, setDraftImmediate])
  const sendPrompt: SendPrompt = useCallback((promptText, mode, operation, keepDraft, sendAttachments, resumeOf, temporary, background) => {
    if (keepDraft || (mode && !operation)) flushDraft()
    else setDraftImmediate("")
    // Sending can load the whole earlier history above the view, so follow the new message even if the user had scrolled up.
    latest()
    return send(promptText, mode, operation, keepDraft, sendAttachments, resumeOf, temporary, background)
  }, [flushDraft, latest, send, setDraftImmediate])
  useEffect(() => {
    window.addEventListener("pagehide", flushDraft)
    return () => {
      window.removeEventListener("pagehide", flushDraft)
      flushDraft()
    }
  }, [flushDraft, session.id])
  const commands = useComposerCommands({ session, draft, model: commandModel, canRun: canRun && !files.length && !attachments.busy, running, edit: editComposer, send: sendPrompt, setNotice: setComposerNotice,
    nativeCommands: Boolean(commandModel?.capabilities?.nativeChatOperations) })
  const form = useRef<HTMLFormElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const currentComputerId = computer?.id ?? accountDevice(accountOf(commandModel?.id) ?? account ?? "")?.hostId ?? "local"
  // With attachments, skill pills stay inline instead of becoming a leading command, which cannot carry attachments.
  const prompt = files.length ? draft : nativeCommandPrompt(draft)
  const sideCommand = createSideChat && !files.length && !attachments.busy ? {
    name: "side", description: "Open a side chat", group: "Helios", select: () => {
      editComposer({ draft: "" })
      createSideChat(memberModel ?? models[0]?.id)
    },
  } : undefined
  const link = runner?.chatLink
  const linkCommand = link && !files.length && !attachments.busy ? {
    name: link.name, group: "Helios",
    description: link.name === "web" ? "Open this chat in your browser" : "Continue this chat in the desktop app",
    select: () => {
      editComposer({ draft: "" })
      setComposerNotice(undefined)
      void link.open(session.id).catch(error => setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
    },
  } : undefined
  const submitLink = linkCommand && draft.trim().toLowerCase() === "/" + linkCommand.name ? linkCommand.select : undefined
  const submitSide = Boolean(sideCommand && /^\s*\/side\s*$/i.test(draft))
  const attachmentBlock = attachments.selectionError || (files.some(file => file.mimeType !== "text/plain") && !imagesAllowed ? "Choose an agent that accepts images or remove the image attachments."
    : files.length && /^\s*\/[\w-]/.test(prompt) && !modelCommandCalls(prompt) ? "Send attachments in a regular message." : undefined)
  const canSendCompare = Boolean(comparing && sendCompare && !!runner && !historyPending && !running && !updatingFiles &&
    compareModelIds.length >= 2 && compareModelIds.length <= 4 && (draft.trim() || files.length))
  const canSend = !sendingFollowUp && !attachments.busy && !attachmentBlock &&
    (!!submitLink || submitSide || (!comparing && Boolean(commands.submit)) || (comparing ? canSendCompare : canRun && Boolean(draft.trim() || files.length)))
  // A side chat opened by Ask sends its question once it can run.
  useEffect(() => {
    if (!session.autoSend || submitLink || !canSend || !draft.trim()) return
    edit({ autoSend: false })
    void sendPrompt(prompt, undefined, undefined, false, undefined).catch(error => setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
  }, [session.autoSend, canSend, draft, prompt, edit, sendPrompt])
  const discoverSkills = runner?.skills
  const skillModel = commandModel?.id
  const skillComputer = computer?.id
  const skillFolder = computer?.projectFolder
  const skillProject = computer?.projectId
  // Codex lists native skills; every agent can use the project's Helios plugin skills.
  const nativeSkills = Boolean(commandModel?.capabilities?.skills)
  const listApps = runner?.apps
  const loadApps = useCallback(() => listApps!(skillProject!), [listApps, skillProject])
  const listScratchpads = runner?.scratchpadMentions
  const loadScratchpads = useCallback(() => listScratchpads!(skillProject!), [listScratchpads, skillProject])
  const flushScratchpads = useContext(FlushScratchpads)
  const loadSkills = useCallback(() => discoverSkills!(session.id, skillModel!, skillComputer, skillFolder, skillProject, nativeSkills), [discoverSkills, session.id, skillModel, skillComputer, skillFolder, skillProject, nativeSkills])
  const [, setCommandRevision] = useState(0)
  const latestSessionCommands = useRef<AgentCommand[] | undefined>(undefined)
  const sessionCommands = native && commandModel
    ? runner?.commandsFor?.(directory, session.id, commandModel.id, session.participantId, computer)
    : undefined
  latestSessionCommands.current = sessionCommands
  // Refresh the slash menu immediately if a live session publishes available_commands_update.
  useEffect(() => {
    if (!native || !commandModel || !runner?.subscribe || !runner.commandsFor) return
    return runner.subscribe(() => {
      const next = runner.commandsFor?.(directory, session.id, commandModel.id, session.participantId, computer)
      if (next !== latestSessionCommands.current) setCommandRevision(revision => revision + 1)
    })
  }, [native, runner, directory, session.id, commandModel, session.participantId, computer])
  const agentGroup = commandModel
    ? participantDisplayLabel(commandModel.providerKind === "acp" ? commandModel.provider : undefined, commandModel.providerKind)
    : undefined
  const agentCommands = native && commandModel ? sessionCommands ?? commandModel.capabilities?.commands ?? [] : commands.items
  const providerCommands = commandModel?.providerKind === "antigravity" && !agentCommands.some(command => command.name === antigravityPlanCommand.name)
    ? [antigravityPlanCommand, ...agentCommands] : agentCommands
  const availableCommands = native
    ? providerCommands.map(command => ({ ...command, native: true, group: agentGroup }))
    : providerCommands.map(command => ({ ...command, group: agentGroup }))
  // `/pr` acts on the chat's own worktree when it has one, otherwise on the checkout the next turn uses.
  const chatTree = runner?.chatWorktree?.(session.id)
  const prRoot = chatTree?.state === "ready" ? { computerId: chatTree.computerId, directory: chatTree.directory }
    : computer?.directory ? { computerId: computer.id, directory: computer.directory } : undefined
  const prWork = preferences.chatGitWork[session.id]
  const watchedRef = prWork?.url ? gitHubRefFromUrl(prWork.url) : undefined
  const watchPr = watchedRef && "number" in watchedRef && watchedRef.repo && runner?.readGitHub && computer?.projectId ? async () => {
    editComposer({ draft: "" })
    const { repo, number } = watchedRef
    try {
      await runner.readGitHub!({ projectId: computer.projectId!, threadId: session.id, hostId: prWork.computerId, directory: prWork.directory, write: { kind: "watch", repo: repo!, number, enabled: true } })
      setComposerNotice({ text: `Watching ${repo}#${number}. Helios wakes this chat when CI fails, the branch conflicts, or someone comments.` })
    } catch (error) { setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }) }
  } : undefined
  const heliosCommands = [...linkCommand ? [linkCommand] : [], ...sideCommand ? [sideCommand] : [], ...heliosMenuCommands({
    delegate: Boolean(!childTask && !sourceOnly && compareModels.length),
    model: Boolean(models.length && !sourceOnly),
    reasoning: Boolean(selectedModel && reasoningEffortOptions(selectedModel).length > 1),
    compare: canCompare && !compareActive ? () => { editComposer({ draft: "" }); setCompareActive(true) } : undefined,
    device: Boolean(chooseComputer && projectComputers && projectComputers.length > 1),
    pr: !childTask && !sideChat && !sourceOnly && runner?.writePullRequest && prRoot ? () => { editComposer({ draft: "" }); requestPullRequest(session.id, prRoot); reviewChanges() } : undefined,
    watch: !childTask && !sideChat && watchPr ? () => void watchPr() : undefined,
  })]
  // A Helios command replaces an agent's same-named shortcut; native agent commands stay listed with their own icon.
  const menuCommands = [...heliosCommands, ...availableCommands.filter(command =>
    command.name.toLowerCase() !== linkCommand?.name && (native || !heliosCommands.some(entry => entry.name === command.name.toLowerCase())))]
  const editDelegate = Boolean(!childTask && !sourceOnly && compareModels.length)
  const editRecentFiles = useCallback(() => runner?.recentFileChanges?.(session.id) ?? [], [runner, session.id])
  const stableComputerName = useStableFn(delegationComputerName ?? runner?.computerName)
  const editCommands = useMemo(() => {
    const nativeList = native && commandModel ? sessionCommands ?? commandModel.capabilities?.commands ?? [] : []
    const providerList = native && commandModel?.providerKind === "antigravity" && !nativeList.some(command => command.name === antigravityPlanCommand.name)
      ? [antigravityPlanCommand, ...nativeList] : nativeList
    return [
      ...heliosMenuCommands({ delegate: editDelegate, device: false }),
      ...providerList.map(command => ({ ...command, native: true, group: agentGroup })),
    ]
  }, [editDelegate, native, commandModel, sessionCommands, agentGroup])
  const editLoadSkills = commandModel && discoverSkills && skillModel ? loadSkills : undefined
  const editLoadApps = listApps && skillProject ? loadApps : undefined
  const editLoadScratchpads = listScratchpads && skillProject ? loadScratchpads : undefined
  const editImagesAllowed = !commandModel || commandModel.providerKind === "codex" || commandModel.capabilities?.images === true
  const promptEditConfig = useMemo<PromptEditConfig>(() => ({
    chatId: session.id,
    directory,
    projectId: computer?.projectId,
    computers: runner?.computers,
    currentComputerId,
    computerName: stableComputerName,
    recentFiles: editRecentFiles,
    commands: editCommands,
    agentLabel: agentGroup,
    models: compareModels,
    usage: runner?.usage,
    loadSkills: editLoadSkills,
    loadApps: editLoadApps,
    loadScratchpads: editLoadScratchpads,
    uploadAttachment: runner?.uploadAttachment,
    imagesAllowed: editImagesAllowed,
  }), [session.id, directory, computer?.projectId, runner?.computers, runner?.usage, runner?.uploadAttachment, currentComputerId, stableComputerName, editRecentFiles, editCommands, agentGroup, compareModels, editLoadSkills, editLoadApps, editLoadScratchpads, editImagesAllowed])
  const queued = session.queued
  const readOnlyPlan = !native && session.mode === "plan"
  const permission = turnPermission(commandModel, session.permission)
  const modeOptions = composerModes(providerKind, nativeModes, commandModel?.capabilities?.autoReview)
  const modeValue = composerModeValue(providerKind, { mode: session.mode, permission, agentMode }, modeOptions, commandModel?.capabilities?.autoReview)
  const queueSettings: QueuedTurnSettings | undefined = commandModel && (computer || !runner?.computerFor) && modelRunsOn(commandModel.id, currentComputerId) ? {
    computerId: currentComputerId, projectFolder: computer?.projectFolder, modelId: commandModel.id,
    mode: native ? "build" : session.mode, agentMode: native ? selectedNativeMode : undefined,
    permission: readOnlyPlan ? undefined : permission, ...modelTurnSettings(commandModel, session),
  } : undefined
  const followUp = prompt.trim()
  const activeModel = lastTurn?.modelId ? runner?.models?.find(model => model.id === lastTurn.modelId) : selectedModel
  const canFollowUp = running && !sendingFollowUp && !attachments.busy && !attachmentBlock && Boolean(followUp || files.length)
  const queueRunId = parked ? pendingTask?.parentRunId : lastTurn?.id
  const canQueue = canFollowUp && Boolean(queueSettings) && (parked || lastTurn?.runState === "running" || lastTurn?.runState === "starting") &&
    Boolean(runner?.queueFollowUp)
  const activeSteerRunId = nativeRunning && !parked && !sendingFollowUp && lastTurn?.runState === "running" && runner?.steer && activeModel?.capabilities?.steer &&
    !lastTurn.steers?.some(steer => steer.state === "sending") ? lastTurn.id : undefined
  const canSteer = canFollowUp && !!activeSteerRunId && !followUp.startsWith("/") && !modelCommandCalls(followUp)
  const primaryFollowUp = preferences.runningMessageAction === "steer" && canSteer ? "steer" : "queue"
  const alternateFollowUp = preferences.runningMessageAction === "steer" ? "queue" : "steer"
  // While comparing, only a valid 2–4 model send submits; queued or steered follow-ups never stand in for it.
  const canSubmit = comparing && !submitLink ? canSendCompare : canSend || (primaryFollowUp === "steer" ? canSteer : canQueue)
  const showPause = running && !canSubmit
  const roots = responseTurnRoots(session.turns, childTasks)
  const responseRoot = lastTurn ? roots.get(lastTurn.id) ?? lastTurn.id : undefined
  // Include adjacent continuations under the same prompt, just like the reply's files card.
  let responseStart = session.turns.length - 1
  while (responseStart > 0 && roots.get(session.turns[responseStart - 1].id) === responseRoot) responseStart--
  const parentResponseFiles = useMemo(() => parentExecuting || parked ? replyFileChanges(session.turns.slice(responseStart)) : [],
    [parentExecuting, parked, session.turns, responseStart])
  const childResponseFiles = (parentExecuting || parked) && responseRoot && runner?.delegations ? childTasks.flatMap(task => {
    if (task.compare || (roots.get(task.parentRunId) ?? task.parentRunId) !== responseRoot) return []
    const run = runner.delegations!.run(task)
    if (!run || (run.state !== "completed" && run.state !== "running")) return []
    return run.fileChanges ?? run.turn?.fileChanges ?? []
  }) : []
  const responseFiles = childResponseFiles.length ? [...parentResponseFiles, ...childResponseFiles] : parentResponseFiles
  const latestDiff = responseFiles.some(file => file.additions || file.deletions)
  const responseActiveTasks = childTasks.filter(task =>
    (task.state === "uncertain" || delegationWait(task) === "waiting") &&
    (!responseRoot || (roots.get(task.parentRunId) ?? task.parentRunId) === responseRoot))
  const pauseTargets = parked ? (responseActiveTasks.length ? responseActiveTasks : pendingTask ? [pendingTask] : []) : []
  const pausableTasks = pauseTargets.filter(task => !task.compare && task.state !== "uncertain" && task.continuation !== "discarded")
  const pauseUnavailable = pauseTargets.length && !pausableTasks.length
    ? (pauseTargets[0].state === "uncertain" ? "Reconcile the delegated task first"
      : pauseTargets[0].compare ? "Stop attempts from the comparison card" : "Stopping the delegated task")
    : undefined
  const sendLabel = !running || canSend ? "Send prompt" : primaryFollowUp === "steer" ? "Steer current turn" : "Queue follow-up"
  const sendIcon = running && !canSend && primaryFollowUp === "steer" ? FlashIcon : ArrowUp02Icon
  const showResume = !running && !draft.trim() && !files.length
  const heldTasks = lastTurn ? childTasks.filter(task => task.continuation === "held" && task.result !== undefined &&
    (roots.get(task.parentRunId) ?? task.parentRunId) === responseRoot) : []
  const resumableTasks = showResume ? heldTasks.filter(task => pausedThisSession(task.id)) : []
  const resumableTurnId = showResume && !resumableTasks.length && lastTurn?.stopped && pausedThisSession(lastTurn.id) ? lastTurn.id : undefined
  async function controlDelegations(tasks: DelegationView[], action: "pause" | "resume") {
    if (changingDelegation || !runner?.delegations || !tasks.length) return
    setChangingDelegation(true)
    setComposerNotice(undefined)
    if (action === "pause") for (const task of tasks) setSessionPause(task.id, true)
    try {
      const results = await Promise.allSettled(tasks.map(async task => {
        await runner.delegations!.action(task.id, action)
        if (action === "resume") setSessionPause(task.id, false)
      }))
      let firstError: string | undefined
      results.forEach((result, index) => {
        if (result.status === "rejected") {
          if (action === "pause") setSessionPause(tasks[index].id, false)
          firstError ??= result.reason instanceof Error ? result.reason.message : String(result.reason)
        }
      })
      if (firstError) setComposerNotice({ text: firstError, error: true })
    } finally { setChangingDelegation(false) }
  }
  function resumeResponse(turnId: string) {
    setComposerNotice(undefined)
    void sendPrompt("", undefined, undefined, true, undefined, turnId).catch(error => {
      setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true })
    })
  }
  const resume = resumableTurnId ? () => resumeResponse(resumableTurnId) : resumableTasks.length ? () => void controlDelegations(resumableTasks, "resume") : undefined
  async function submitFollowUp(action: "queue" | "steer") {
    if (sendingFollowUp || attachments.busy || (!followUp && !files.length)) return
    if (!lastTurn || !(action === "steer" ? canSteer : canQueue)) {
      setComposerNotice({ text: attachmentBlock ?? (action === "steer" ? modelCommandCalls(followUp) ? "Queue this message so its delegation commands run in their own turn." : "This turn can’t accept steering right now." : "This turn can’t queue a follow-up right now."), error: true })
      return
    }
    setComposerNotice(undefined)
    const submitted = draft
    const id = crypto.randomUUID()
    setSendingFollowUp(true)
    try {
      if (action === "steer" && (session.history === "partial" || session.history === "none")) {
        if (!history) throw new Error("Connect to the hub to load this conversation.")
        await history.loadComplete(session.id)
      }
      await flushScratchpads?.(followUp)
      if (action === "steer") await runner!.steer!({ id, runId: lastTurn.id, prompt: followUp, attachments: files.length ? files : undefined })
      else await runner!.queueFollowUp!(id, queueRunId!, followUp, queueSettings, files.length ? files : undefined)
      if (latestDraft.current === submitted) {
        setDraftImmediate("")
        edit(current => current.draft === submitted || current.draft === session.draft ? { draft: "", draftAttachments: undefined } : {})
      }
    } catch (error) {
      setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally { setSendingFollowUp(false) }
  }

  async function restoreQueuedFollowUp(prompt: string, withdraw: () => Promise<void>, restored?: ChatAttachment[]) {
    if (sendingFollowUp || attachments.busy) throw new Error("Wait for the composer to finish its current action.")
    if (draft.trim() || files.length) throw new Error("Clear or send the current draft before editing a queued message.")

    setSendingFollowUp(true)
    try {
      await withdraw()
      const next = latestDraft.current.trim() ? `${latestDraft.current}\n\n${prompt}` : prompt
      setDraftImmediate(next)
      edit({ draft: next, ...(restored?.length ? { draftAttachments: restored } : {}) })
      setComposerNotice(undefined)
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus({ preventScroll: true }))
    } finally { setSendingFollowUp(false) }
  }

  // Full view docks the main chat's prompt below the workbench, without the route shelf.
  const compact = Boolean(slot && !sideChat)
  // Pending requests shrink and scroll so the prompt below them stays visible.
  const shrinkRequests = [
    "has-[>[data-floating-agent-requests]]:flex has-[>[data-floating-agent-requests]]:min-h-0 has-[>[data-floating-agent-requests]]:flex-[0_1_auto] has-[>[data-floating-agent-requests]]:flex-col",
    "[&:has(>[data-floating-agent-requests])>:not([data-floating-agent-requests])]:shrink-0",
  ]
  const composerPosition = compact ? ["w-full shrink-0 *:pointer-events-auto", ...shrinkRequests].join(" ") : empty ? "mx-auto w-full shrink-0" : [
    "mx-auto w-[min(100%,calc(max(var(--thread-fill),var(--thread-width))+var(--thread-gutter)*2))] shrink-0 px-[max(8px,calc(var(--thread-gutter)-12px))] pt-1.5 pb-5 *:pointer-events-auto",
    ...shrinkRequests,
  ].join(" ")

  const identity = <header className="border-0 pb-[18px] text-center">
    <HeliosMark className="mx-auto" cubesOnly size={88} loading={loading || (running && !waitingForApproval)} monochrome={sideChat} />
    <h1 className="text-[length:clamp(25px,5.5cqw,36px)] leading-tight font-semibold tracking-[-.025em] wrap-anywhere">{sideChat ? "Side chat" : <>{session.temporary ? "Start a temporary chat in" : "What do you want to build in"} {projectSelector ?? projectName(directory)}{session.temporary ? "" : "?"}</>}</h1>
  </header>

  const hubQueue = runtimeRequests?.queuedFollowUps
  const pending = waitingForApproval ? approvalActivity.approval : undefined
  const inlinePlan = pending?.method === cursorPlanRequest && lastTurn?.runState === "running" && lastTurn.id === pending.runId &&
    latestProposedPlan(lastTurn.parts)?.markdown === pending.details.trim() ? pending : undefined
  const composer = <div className={composerPosition} data-composer-position data-workspace-focus tabIndex={-1}>
    {runtimeRequests?.requests(inlinePlan?.id)}
    <div className="mx-2.5 -mb-2 flex min-w-0 flex-col gap-1 rounded-t-2xl border border-border/30 bg-sidebar px-1.5 pt-1 pb-[11px] shadow-[0_2px_8px_rgb(0_0_0/.08)] empty:hidden">
      {routeControls && !compact && <div className="@container/dock flex min-w-0 items-center gap-1.5" onPointerDownCapture={() => setSelector(undefined)} onKeyDownCapture={event => { if (event.key === "Enter" || event.key === " ") setSelector(undefined) }} role="group" aria-label="Execution computer and branch">{routeControls}
        <span className="ms-auto flex shrink-0 empty:hidden"><UsageRing usage={runner?.usage} modelId={memberModel} modelName={selectedModel?.name} openUsageSettings={openUsageSettings} /></span></div>}
      {activeDelegations.length > 0 && <div role="group" aria-label="Active delegated agents"
        className="flex min-w-0 items-center gap-1.5 overflow-x-auto overscroll-x-contain py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <span role="status" className="sr-only">{activeDelegations.some(task => approvals.get(task.child.id) && !approvals.get(task.child.id)!.sending)
          ? "Delegated agent needs your input." : `${activeDelegations.length} delegated ${activeDelegations.length === 1 ? "task" : "tasks"} in progress.`}</span>
        {activeDelegations.map(task => {
          const run = runner?.delegations?.run(task)
          const modelId = run?.modelId ?? task.child.modelId
          const model = runner?.models?.find(entry => entry.id === modelId)
          const kind = run?.providerKind ?? model?.providerKind
          const agentName = participantDisplayLabel(kind === "acp" ? run?.participantName ?? model?.provider : run?.participantName, kind)
          const request = approvals.get(task.child.id)
          const needsInput = Boolean(request && !request.sending)
          const status = needsInput ? "needs input" : task.state === "uncertain" ? "needs reconciliation" :
            task.continuation === "held" ? "pausing" : task.state
          const description = `${task.child.title || task.prompt || "Delegated task"} (${status})`
          return <div className="flex shrink-0 items-center gap-1" key={task.child.id}><button type="button" disabled={!openDelegation}
            onClick={() => openDelegation?.(task.child.id)} title={description}
            aria-label={`${agentName}: ${description}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border/30 bg-card px-2 py-1 text-xs font-medium text-foreground hover:enabled:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
            {needsInput || task.state === "uncertain"
              ? <Icon icon={HelpCircleIcon} className="shrink-0" size={14} />
              : <HeliosMark cubesOnly size={14} decorative loading monochrome={sideChat} />}
            {kind && <AgentIcon agent={kind} identity={model?.agentId ?? model?.provider ?? run?.participantName} size={14} />}
            <span className="whitespace-nowrap">{agentName}</span>
          </button>{runtimeRequests?.setupRow?.(task.child.id, true)}</div>
        })}
      </div>}
      {hubQueue && <QueuedFollowUps key={session.id} {...hubQueue} computerName={delegationComputerName ?? runner?.computerName} change={async input => {
        if (input.action === "steer" && (session.history === "partial" || session.history === "none")) {
          if (!history) throw new Error("Connect to the hub to load this conversation.")
          await history.loadComplete(session.id)
        }
        await hubQueue.change(input)
      }} activeSteerRunId={activeSteerRunId}
        onEdit={item => restoreQueuedFollowUp(item.prompt, () => hubQueue.change({ id: item.id, action: "discard" }), item.attachments)} />}
    </div>
    <div className="relative flex flex-col rounded-[18px] border border-border/30 bg-card shadow-[0_8px_24px_rgb(0_0_0/.15)]">
      <form ref={form} className="@container/composer" aria-label="Prompt composer" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) flushDraft()
      }} onDragEnter={event => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        dragDepth.current++
        setDragging(true)
      }} onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return
        event.preventDefault()
        event.dataTransfer.dropEffect = canAttach && !attachments.busy ? "copy" : "none"
      }} onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setDragging(false)
      }} onDrop={event => {
        dragDepth.current = 0
        setDragging(false)
        const incoming = Array.from(event.dataTransfer.files)
        if (!incoming.length) return
        event.preventDefault()
        if (canAttach) void attachments.add(incoming)
      }} onSubmit={(event) => {
        event.preventDefault()
        if (sendingFollowUp || attachments.busy || attachmentBlock) return
        setComposerNotice(undefined)
        if (submitLink) submitLink()
        else if (submitSide) sideCommand?.select()
        else if (!comparing && commands.submit) commands.submit()
        else if (comparing && canSendCompare && sendCompare) {
          setDraftImmediate("")
          latest()
          void sendCompare(prompt, compareModelIds, files.length ? files : undefined)
            .then(() => setCompareActive(false))
            .catch(error => setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
        } else if (comparing) return
        else if (canSend) void sendPrompt(prompt, undefined, undefined, false, files.length ? files : undefined)
        else if (running) void submitFollowUp(primaryFollowUp)
      }}>
        <input ref={picker} type="file" hidden multiple accept={attachmentAccept} aria-label="Select attachments" onChange={event => {
          void attachments.add(Array.from(event.currentTarget.files ?? []))
          event.currentTarget.value = ""
        }} />
        <ChatAttachments files={files} read={runner?.readAttachment} remove={attachments.remove} />
        {attachments.error && <p role="alert" className="px-3 pt-2 text-xs text-destructive">{attachments.error}</p>}
        {(attachments.busy || attachmentBlock) && <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">
          {attachments.busy ? "Preparing attachments…" : attachmentBlock}
        </p>}
        {dragging && canAttach && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-[inherit] border border-dashed bg-card/95 text-sm text-muted-foreground">Drop files to attach</div>}
        <PromptMentions chatId={session.id} directory={directory} projectId={computer?.projectId} computers={runner?.computers} currentComputerId={currentComputerId} computerName={delegationComputerName ?? runner?.computerName} aria-label="Prompt"
          recentFiles={() => runner?.recentFileChanges?.(session.id) ?? []}
          commands={menuCommands} agentLabel={agentGroup} models={compareModels} usage={runner?.usage}
          switchModel={models.length && !sourceOnly ? { models, current: memberModel, choose: modelId => { if (modelId !== session.modelId) chooseModel(modelId) } } : undefined}
          switchReasoning={selectedModel && reasoningEffortOptions(selectedModel).length > 1 ? { model: selectedModel, current: session.reasoningEffort, choose: reasoningEffort => changeSettings({ reasoningEffort }) } : undefined}
          chooseComputer={chooseComputer} movesCode={movesCode} loadSkills={commandModel && discoverSkills && skillModel ? loadSkills : undefined} loadApps={listApps && skillProject ? loadApps : undefined} loadScratchpads={listScratchpads && skillProject ? loadScratchpads : undefined}
          autoFocus={empty}
          placeholder={empty ? sideChat ? "Ask about the parent chat…" : "Describe a change, ask a question, or paste an issue…" :
            running ? (activeSteerRunId && preferences.runningMessageAction === "steer" ? "Steer this response…" : "Queue a follow-up…") : "Send a follow-up…"}
          value={draft} readOnly={sendingFollowUp}
          onPasteFiles={canAttach ? incoming => { void attachments.add(incoming, true) } : undefined}
          change={updateDraft}
          onKeyDown={(event) => {
            const action = resolveComposerEnter(event.nativeEvent, {
              mac: navigator.platform.startsWith("Mac"),
              sendOn: preferences.sendOn,
              empty,
              sideChat,
              running,
              comparing,
              canSend,
              canSubmit,
              hasCommandSubmit: Boolean(commands.submit || submitSide || submitLink),
            })
            if (action === "newline") return
            event.preventDefault()
            if (event.repeat) return
            if (submitLink) submitLink()
            else if (action === "temporary") {
              void sendPrompt(prompt, undefined, undefined, false, files.length ? files : undefined, undefined, true)
                .catch(error => setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
            } else if (action === "background") {
              void sendPrompt(prompt, undefined, undefined, false, files.length ? files : undefined, undefined, undefined, true)
                .catch(error => setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
            } else if (action === "alternateFollowUp") {
              void submitFollowUp(alternateFollowUp)
            } else {
              form.current?.requestSubmit()
            }
          }} />
        <InputGroupAddon align="block-end" className="flex min-w-0 items-center gap-1.5 px-[7px] pt-0.5 pb-1.5" role="group" aria-label="Prompt controls">
          <InputGroupButton type="button" className="shrink-0 rounded-full text-muted-foreground" size="icon-sm" variant="ghost" disabled={!canAttach || attachments.busy}
            aria-label="Attach files" onClick={() => picker.current?.click()}><Icon icon={PlusSignIcon} /></InputGroupButton>
          {modeOptions.length > 0 && <Select open={selector === "mode"} onOpenChange={toggleSelector("mode")} value={commandModel ? modeValue : ""} disabled={!commandModel}
            onValueChange={value => { const option = modeOptions.find(option => option.value === value); if (option) changeSettings(option.settings) }}>
            <ComposerSelectTrigger name="Agent mode" value={modeValue} label={commandModel ? modeOptions.find(option => option.value === modeValue)?.label ?? "Mode" : "Mode"}
              permission={commandModel && !native && modeValue !== "plan" ? modeValue as ChatPermission : undefined} />
            <SelectContent position="popper" className="rounded-xl [&_[data-slot=select-item]]:rounded-md"><SelectGroup>
              {modeOptions.map(option => <SelectItem key={option.value} value={option.value} aria-description={option.description}>{option.label}</SelectItem>)}
            </SelectGroup></SelectContent>
          </Select>}
          <span className="ms-auto" aria-hidden="true" />
          {!comparing && lastTurn && (!selectedModel || lastTurn.modelId === selectedModel.id) && <ContextMeter model={selectedModel} reading={selectedModel && runner?.contextFor?.(session.id, selectedModel, session.participantId, computer)}
            send={canRun && commandModel && !queued && !readOnlyPlan && !originalSelected ? sendPrompt : undefined} />}
          <ModelPicker computerName={computer?.id !== "local" ? computer?.name : undefined} expanded={selector === "model"} onExpandedChange={toggleSelector("model")} usage={runner?.usage} inline models={models} model={memberModel}
            fast={Boolean(selectedModel?.supportsFast && (session.fast ?? selectedModel.defaultFast))}
            label="Select model" onAgentSettings={openAgentSettings} onRefresh={runner?.refreshModels} choose={modelId => { if (modelId && modelId !== session.modelId) chooseModel(modelId) }} effort={{ preferred: session.reasoningEffort, choose: reasoningEffort => changeSettings({ reasoningEffort }) }}
            compare={canCompare ? {
              models: compareModels,
              selected: compareModelIds,
              active: compareActive,
              computerName: delegationComputerName ?? runner?.computerName,
              onToggle: active => {
                setCompareActive(active)
                if (active && !compareModelIds.length && memberModel && compareModels.some(item => item.id === memberModel)) {
                  setCompareSelection([memberModel])
                }
              },
              onChange: setCompareSelection,
            } : undefined} />
          {showPause ? <InputGroupButton className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" size="icon-sm" variant="default" type="button"
            disabled={changingDelegation || Boolean(pauseUnavailable)} aria-label={pauseTargets.length ? "Pause delegated work" : "Pause response"}
            title={pauseUnavailable ?? (pauseTargets.length ? "Pause delegated work" : "Interrupt the current turn")}
            onClick={pausableTasks.length ? () => void controlDelegations(pausableTasks, "pause") : stop}><Icon icon={PauseIcon} /></InputGroupButton> : <InputGroupButton className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" size="icon-sm" variant="default"
            type={resume ? "button" : "submit"} disabled={resume ? changingDelegation || attachments.busy || Boolean(resumableTurnId && !canRun) : !canSubmit}
            aria-label={resumableTasks.length ? "Resume parent response" : resume ? "Resume response" : sendLabel} title={resumableTasks.length ? "Resume parent response" : running ? sendLabel : undefined}
            aria-description={!runner ? "Runner disconnected" : undefined}
            onClick={resume}>
            <Icon icon={resume ? PlayIcon : sendIcon} />
          </InputGroupButton>}
        </InputGroupAddon>
      </form>
    </div>
  </div>

  function floating(conversation: ReactNode) {
    if (!compact || !slot) return null
    return createPortal(<div data-browser-overlay={expanded || undefined} className={expanded
      ? "pointer-events-auto flex h-[min(520px,65vh)] min-h-0 flex-col rounded-[18px] border border-border/30 bg-background shadow-[0_8px_24px_rgb(0_0_0/.15)] [--thread-gutter:12px] [--thread-fill:100%] [--conversation-bottom-fade:16px]"
      : "flex min-h-0 flex-col gap-1.5"}>
      <Button data-browser-overlay type="button" size="xs" variant={expanded ? "ghost" : "outline"}
        className={expanded ? "pointer-events-auto m-1.5 shrink-0 self-end" : "pointer-events-auto me-1 shrink-0 self-end rounded-full bg-card shadow-sm"}
        aria-expanded={expanded} aria-controls={conversationId} title={expanded ? "Collapse conversation (⌘/Ctrl+Shift+Down)" : "Show conversation (⌘/Ctrl+Shift+Up)"}
        onClick={() => setExpandedChat(expanded ? undefined : session.id)}>
        {expanded ? "Collapse conversation" : "Show conversation"}<Icon icon={expanded ? ArrowDown02Icon : ArrowUp02Icon} />
      </Button>
      <div id={conversationId} hidden={!expanded} className={expanded ? "flex min-h-0 flex-1 flex-col" : undefined}>
        {expanded && conversation}
      </div>
      {composer}
    </div>, slot, "full-view-composer")
  }

  const scriptsAllowed = Boolean(runner && !session.importInfo && session.mode === "build" && childTask?.policy?.mode !== "read-only"
    && agentMode?.toLowerCase() !== "plan" && !updatingFiles && !loading)
  const replyChat = useMemo(() => ({ threadId: session.id, projectId: computer?.projectId, runner, scriptsAllowed }),
    [session.id, computer?.projectId, runner, scriptsAllowed])
  if (empty) return <div data-chat-workspace data-chat-id={session.id} data-quick-inset onScroll={event => revealScrollbar(event.currentTarget)} className={`${thinScrollbar} flex min-h-0 min-w-0 flex-1 flex-col overflow-auto overscroll-none ps-(--thread-gutter) pe-[calc(var(--thread-gutter)+var(--quick-rail-inset,0px))] ${sideChat ? "py-[clamp(20px,4vh,36px)]" : "pt-14 pb-[clamp(20px,4vh,36px)]"}`} data-slot="session-start">
    {floating(<p className="px-3 py-2 text-sm text-muted-foreground">Replies will appear here.</p>)}
    <div className="m-auto w-full max-w-(--start-width) shrink-0">
      {identity}
      {!compact && composer}
      {!compact && emptyNotice}
    </div>
  </div>

  const canDecide = runner && commandModel?.capabilities?.readOnlyPlan && participantReady && !running &&
    lastTurn && (!lastTurn.providerKind || lastTurn.providerKind === "codex") &&
    !lastTurn.error && !lastTurn.stopped && lastTurn.id !== session.dismissedPlanTurnId
  const ready = !heldTasks.length && sessionStatus(session, running).tone === "success"
  // Generative UI clicks send like the composer when idle; during a run they become a draft to queue or steer.
  const sendFromUi = session.importInfo || !runner ? undefined : (message: string) => {
    setComposerNotice(undefined)
    if (canRun && !latestDraft.current.trim() && !files.length) {
      void sendPrompt(message, undefined, undefined, true).catch(error => setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
      return
    }
    const next = latestDraft.current.trim() ? `${latestDraft.current}\n\n${message}` : message
    setDraftImmediate(next)
    edit({ draft: next })
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus({ preventScroll: true }))
  }
  // Selections from replies join this chat's draft, except in chats that cannot take a new message.
  const addToChat = session.importInfo || !runner ? undefined : (text: string) => addReferenceToChatDraft(edit, session.id, text, " ")
  const askContext = createSideChat && models.length ? { models, defaultModelId: memberModel, ask: createSideChat } : undefined
  // The main chat scrolls beneath the floating header, so its top fade is solid behind the header and eases out below it.
  const underHeader = !splitPane && !sideChat && !expanded
  const conversation = <div ref={container} className={`relative flex min-h-0 flex-1 has-[>[data-message-outline]]:[--message-outline-inset:32px] data-fade-top:before:pointer-events-none data-fade-top:before:absolute data-fade-top:before:start-0 data-fade-top:before:end-1.5 data-fade-top:before:top-0 data-fade-top:before:z-1 data-fade-top:before:transform-gpu ${underHeader
    ? "[--transcript-find-top:3rem] data-fade-top:before:h-[76px] data-fade-top:before:bg-linear-to-b data-fade-top:before:from-background data-fade-top:before:from-50% data-fade-top:before:to-transparent"
    : "data-fade-top:before:h-6 data-fade-top:before:-scale-y-100 data-fade-top:before:bg-background data-fade-top:before:transcript-fade"}`}>
    <TranscriptFind transcript={transcript} revision={session.turns} pauseAutoFollow={pauseAutoFollow} loadFull={session.history === "partial" && history ? () => history.loadComplete(session.id) : undefined} />
    <MessageOutline key={session.id} turns={session.turns} partial={session.history === "partial"} delegations={childTasks}
      sourceChat={Boolean(session.importInfo)} computerName={delegationComputerName ?? runner?.computerName} transcript={transcript} pauseAutoFollow={pauseAutoFollow} />
    <div data-workspace-focus data-focus-default data-quick-inset className={`${thinScrollbar} min-h-0 min-w-0 flex-1 overflow-auto overscroll-none [contain:strict] pe-(--quick-rail-inset,0px) ${underHeader ? "scroll-pt-14" : "scroll-pt-6"} scroll-pb-[calc(var(--conversation-footer-height)+var(--conversation-bottom-fade))] [overflow-anchor:none]`} role="region" aria-label={session.title} tabIndex={0} ref={scroller} {...events} onScroll={event => {
      const scroll = event.currentTarget
      const top = scroll.scrollTop
      events.onScroll(scroll, top)
      revealScrollbar(scroll)
      if (!historyLoading && !isFollowing() && top <= 1 && scroll.scrollHeight > scroll.clientHeight + 1) void pageOlder()
    }}>
      <div className={`mx-auto w-[min(100%,calc(max(var(--thread-fill),var(--thread-width))+var(--thread-gutter)*2))] ps-[max(var(--thread-gutter),var(--message-outline-inset,0px))] pe-(--thread-gutter) ${underHeader ? "pt-13" : "pt-6"} pb-[calc(var(--conversation-footer-height)+var(--conversation-bottom-fade))]`} ref={transcript}>
        {loadingOlder && <p role="status" className="text-xs text-muted-foreground">Loading earlier messages…</p>}
        {hasEarlier && !loadingOlder && <Button size="xs" variant="ghost" onClick={() => void pageOlder()}>Load earlier messages</Button>}
        <ReplyChat.Provider value={replyChat}><PromptEditContext.Provider value={promptEditConfig}><StableChatContexts addToChat={addToChat} ask={askContext} messageFiles={remoteSource ? undefined : messageFiles} sourceImage={remoteSource ? sourceImage ?? unavailableSourceImage : undefined}
          toolOutput={runner?.readToolOutput ? (turnId, position) => runner.readToolOutput!(session.id, turnId, position) : undefined}
          openGitHub={openGitHub && runner?.readGitHub ? openGitHubLink : undefined} openPreview={openPreview ? openPreviewLink : undefined} computerName={delegationComputerName ?? runner?.computerName} sendFromUi={sendFromUi}><ConversationTimeline delegatedTurnId={childTask?.id} models={runner?.models} turns={session.turns} partial={session.history === "partial"} running={nativeRunning} approvalActivity={approvalActivity} sourceChat={Boolean(session.importInfo)} monochrome={sideChat} readAttachment={runner?.readAttachment} editFrom={canRun && !session.importInfo && !queued && editFrom ? (turnId, prompt, editedAttachments) => { latest(); return editFrom(turnId, prompt, editedAttachments) } : undefined}
          reviewChanges={reviewChanges} delegations={childTasks} renderDelegation={task => openDelegation && runner?.delegations && <><DelegationCard task={task} access={runner.delegations}
            open={openDelegation} models={runner.models} computerName={delegationComputerName ?? runner.computerName} />{runtimeRequests?.setupRow?.(task.child.id)}</>}
          renderCompare={tasks => openDelegation && runner?.delegations && <CompareCard tasks={tasks} access={runner.delegations}
            open={openDelegation} openChanges={chatId => reviewChanges(undefined, chatId)} models={runner.models} judgeModels={runner.chatWorktree?.(session.id) ? models : compareModels}
            usage={runner.usage} computerName={delegationComputerName ?? runner.computerName}
            keepCompare={keepCompare} judgeCompare={judgeCompare} />}
          planDecision={inlinePlan ? () => <div tabIndex={-1} data-approval-id={inlinePlan.id}>{runtimeRequests?.planActions(inlinePlan)}</div> : canDecide ? plan => <PlanDecision key={lastTurn.id} disabled={!participantReady || updatingFiles}
            implement={() => void sendPrompt(`PLEASE IMPLEMENT THIS PLAN:\n${plan}`, "build")}
            revise={feedback => void sendPrompt(`Please revise the proposed plan.\n\n${feedback}`, "plan")}
            cancel={() => edit({ dismissedPlanTurnId: lastTurn.id })} /> : undefined} /></StableChatContexts></PromptEditContext.Provider></ReplyChat.Provider>
        {runtimeRequests?.setupRow?.(session.id)}
        {historyLoading && <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <HeliosMark cubesOnly size={36} decorative loading monochrome={sideChat} />
          <span>{historyPending ? "Loading conversation…" : "Loading linked conversation…"}</span>
          {historyPending && session.historyError && history && <Button size="xs" variant="outline" onClick={() => { void history.ensureHistory(session.id).catch(() => {}) }}>Retry</Button>}
        </div>}
        {sourceError && <Message className={session.turns.length ? "mt-5" : undefined}><MessageContent>
          <Alert variant="destructive">
            <Icon icon={AlertCircleIcon} />
            <AlertTitle>Couldn’t load this conversation</AlertTitle>
            <AlertDescription>{sourceError.includes("ENOENT") ? "The original chat file could not be found. It may have been moved or deleted." : "Something went wrong while reading this chat. Try again."}</AlertDescription>
          </Alert>
          <div className="flex items-start gap-4">
            <Button size="xs" variant="outline" onClick={retrySource}><Icon icon={ReloadIcon} data-icon="inline-start" />Retry</Button>
            <Collapsible className="min-w-0 flex-1">
              <CollapsibleTrigger asChild><ActivityRow label="Technical details" /></CollapsibleTrigger>
              <CollapsibleContent><ToolOutput label="Error details">{sourceError}</ToolOutput></CollapsibleContent>
            </Collapsible>
          </div>
        </MessageContent></Message>}
        {ready && changeCount > 0 && !(childTask && isSideChat) && <div className="mt-5 flex flex-wrap items-center gap-2 rounded-md border border-border/30 bg-card px-3 py-2.5">
          <Icon icon={GitPullRequestIcon} />
          <div className="min-w-0 flex-[1_1_110px]"><strong className="font-medium">Changes ready to review</strong><p className="text-[length:12px] text-muted-foreground">{changeCount} {changeCount === 1 ? "file" : "files"} changed</p></div>
          <Button size="sm" variant="outline" onClick={() => reviewChanges()}>View changes</Button>
        </div>}
      </div>
    </div>
    </div>
  // Size containment keeps layout from typing in the composer inside this pane.
  return <div data-chat-workspace data-chat-id={session.id} className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col [contain:size_layout] [--conversation-bottom-fade:60px]">
    {floating(conversation)}
    {!expanded && conversation}
    <div ref={footer} data-quick-inset className={[
      "pointer-events-none absolute start-0 end-1.5 bottom-0 isolate z-2 pe-[calc(var(--quick-rail-inset,0px)-6px)]",
      "before:absolute before:inset-x-0 before:bottom-0 before:top-[calc(-1*var(--conversation-bottom-fade))] before:-z-1 before:bg-background before:transform-gpu",
      "before:transcript-fade",
      "has-[>[data-composer-position]>[data-floating-agent-requests]]:flex has-[>[data-composer-position]>[data-floating-agent-requests]]:max-h-full has-[>[data-composer-position]>[data-floating-agent-requests]]:flex-col",
    ].join(" ")}>
    <div data-quick-inset className="pointer-events-auto absolute bottom-[calc(100%+8px)] left-[calc((100%+6px-var(--quick-rail-inset,0px))/2)] -translate-x-1/2 data-hidden:pointer-events-none data-hidden:opacity-0 data-hidden:has-focus-visible:pointer-events-auto data-hidden:has-focus-visible:opacity-100" data-hidden={atLatest && !running || undefined}>
      <Button variant="outline" className="rounded-full shadow-[0_3px_12px_rgb(0_0_0/.18)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" type="button" size={unread || running ? "sm" : "icon-sm"} tabIndex={atLatest ? -1 : 0} onClick={latest}
        aria-label={unread ? "New message. Scroll to latest message" : "Scroll to latest message"}>
        {running && (waitingForApproval ? <Icon icon={HelpCircleIcon} /> : <HeliosMark className={unread || latestDiff ? "-ml-2" : undefined} cubesOnly size={30} decorative loading monochrome={sideChat} />)}
        {unread && <span>New message</span>}
        {latestDiff && <TurnDiffTotals files={responseFiles} compact />}
        {!running && <Icon icon={ArrowDown02Icon} />}
      </Button>
    </div>
    {compact ? null : composer}
    </div>
  </div>
})
