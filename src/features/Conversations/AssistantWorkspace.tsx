import type { TurnReview } from "@/features/Sessions"
import { ChatPreviewLinks, PreviewLinks } from "@/shared/previewLinks"
import { ChatGitHubLinks, GitHubLinks } from "@/shared/githubLinks"
import type { GitHubRef } from "@/shared/github"
import { ToolOutput } from "./Transcript/ToolOutput"
import { accountDevice, modelRunsOn } from "@/shared/devices"
import { delegationContinuationId, delegationWait, responseTurnRoots, type DelegationView } from "@/shared/delegation"
import { antigravityPlanCommand, cursorPlanRequest, isAcpKind, sameAgentSettings, turnPermission, type Approval, type QueuedTurnSettings } from "@/shared/runtime"
import { isSupervisedMode, resolveAcpMode } from "@/shared/acpMode"
import { AlertCircleIcon, ArrowDown02Icon, ArrowUp02Icon, ComputerTerminal01Icon, FlashIcon, GitPullRequestIcon, HelpCircleIcon, PlayIcon, PlusSignIcon, ReloadIcon, PauseIcon } from "@hugeicons/core-free-icons"
import { useChatScroll } from "./Transcript/useChatScroll"
import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useWorkspaceAccess } from "@/features/Hub"
import { PendingApprovals } from "@/features/Hub"
import { MentionComputerName, MessageFiles } from "./Transcript/MessageText"
import { AddToChat, AskInSideChat } from "./Selection/SelectionToChat"
import { ComposerSlot } from "./composerSlot"
import { GenerativeUiSend } from "./GenerativeUi/send"
import { SourceImageContext } from "./Attachments/ChatImage"
import { PromptMentions } from "./Composer/PromptMentions"
import { FlushScratchpads } from "./Composer/scratchpadMentionCatalog"
import { nativeCommandPrompt } from "./Composer/promptTokens"
import { useComposerCommands } from "./Composer/useComposerCommands"
import { DelegationCard } from "./Transcript/DelegationControls"
import { DelegationPreview } from "./DelegationPreview"
import type { ReactNode } from "react"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ActivityRow } from "./Transcript/TranscriptActivity"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Message, MessageContent } from "@/components/ui/message"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem } from "@/components/ui/select"
import { TranscriptFind } from "./Transcript/TranscriptFind"
import { ComposerSelectTrigger, permissions } from "./Composer/ComposerSelectTrigger"
import { ModelPicker } from "@/components/Models/ModelPicker"
import { usePreferences } from "@/shared/PreferencesProvider"
import { modelTurnSettings, type ChatPermission, type Mode, type SendPrompt, type WorkspaceRunner } from "@/shared/runner"
import { latestProposedPlan, PlanDecision } from "./Plans/PlanView"
import { ConversationTimeline } from "./Transcript/ConversationTimeline"
import { appendToChatDraft, pausedThisSession, projectName, sessionStatus, setSessionPause, unreadReplyAt } from "@/features/Sessions"
import type { Session, SessionEdit } from "@/features/Sessions"
import { ChatAttachments } from "./Attachments/ChatAttachments"
import { UsageRing } from "@/features/Usage"
import { QueuedFollowUps, type QueueControls } from "./Composer/QueuedFollowUps"
import { attachmentAccept, useComposerAttachments } from "./Composer/useComposerAttachments"

const unavailableSourceImage = async (): Promise<string> => { throw new Error("Source image unavailable") }

export type RuntimeComposerPanels = {
  requests: (inlinePlanId?: string) => ReactNode
  planActions: (approval: Approval) => ReactNode
  queuedFollowUps: QueueControls
}

type Props = {
  computer?: import("@/shared/hosts").WorkspaceComputer
  commandComputer?: import("@/shared/hosts").WorkspaceComputer
  openDelegation?: (id: string) => void
  delegationComputerName?: (id: string) => string
  directory: string
  projectSelector?: ReactNode
  routeControls?: ReactNode
  branch?: string
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  loading: boolean
  openAgentSettings?: () => void
  openUsageSettings?: () => void
  continueSource?: () => void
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
  editFrom?: (turnId: string, prompt: string) => Promise<void>
  stop: () => void
  reviewChanges: (review?: TurnReview) => void
  createSideChat?: (modelId?: string) => void
  isSideChat?: boolean
}

export function AssistantWorkspace({ computer, commandComputer = computer, openDelegation, delegationComputerName, directory, projectSelector, routeControls, branch, session, runner, running: nativeRunning, loading, openAgentSettings, openUsageSettings, continueSource, sourceAccountId, sourceImage, sourceError, sourceLoading, retrySource, updatingFiles, changeCount, runtimeRequests, edit, send, editFrom, stop, reviewChanges, createSideChat, isSideChat }: Props) {
  const messageFiles = useContext(MessageFiles)
  const openPreview = useContext(PreviewLinks)
  function openPreviewLink(url: string, runId?: string) {
    const recorded = runId && runner?.previewRunRoot?.(session.id, runId)
    const root = recorded || { computerId: commandComputer?.id ?? "local", directory: commandComputer?.directory ?? directory }
    openPreview?.({ ...root, url })
  }
  const openGitHub = useContext(GitHubLinks)
  // Shorthand like `PR #42` resolves through the checkout of the response that wrote it.
  function openGitHubLink(ref: GitHubRef, runId?: string) {
    const recorded = runId && runner?.previewRunRoot?.(session.id, runId)
    openGitHub?.(ref, recorded || { computerId: commandComputer?.id ?? "local", directory: commandComputer?.directory ?? directory }, session.id)
  }
  const approvals = useContext(PendingApprovals)
  const approvalActivity = approvals.get(session.id)
  const waitingForApproval = approvalActivity && !approvalActivity.sending
  const workspaceAccess = useWorkspaceAccess()
  const { preferences, update: updatePreferences } = usePreferences()
  const empty = session.turns.length === 0 && !session.importInfo
  const [selector, setSelector] = useState<"mode" | "permission" | "model">()
  const toggleSelector = (id: NonNullable<typeof selector>) => (open: boolean) => setSelector(current => open ? id : current === id ? undefined : current)
  const sourceOnly = session.importInfo?.continuation === "history-only"
  const remoteSource = Boolean(session.importInfo?.sourceHost && session.importInfo.sourceHost !== "local")
  const lastTurn = session.turns.at(-1)
  const replyIndex = lastTurn?.parts.reduce((last, part, index) =>
    part.type === "text" && part.phase !== "reasoning" && part.text.trim() ? index : last, -1) ?? -1
  const reply = lastTurn && replyIndex >= 0 ? `${lastTurn.id}:${replyIndex}` : undefined
  const slot = useContext(ComposerSlot)
  const { scroller, transcript, footer, atLatest, atTop, unread, latest, pauseAutoFollow, events } = useChatScroll(session.id, empty, reply)
  const models = commandComputer?.available === false ? [] : (runner?.models ?? []).filter(model => !computer || modelRunsOn(model.id, computer.id))
  const [composerNotice, setComposerNotice] = useState<{ text: string; error?: boolean }>()
  const [changingDelegation, setChangingDelegation] = useState(false)
  const accountOf = (modelId?: string) => modelId?.split("/")[0]
  const account = accountOf(session.modelId)
  const historyOnlyAcp = sourceOnly && session.importInfo?.providerKind !== undefined && session.importInfo.providerKind !== "codex"
  const originalSelected = sourceOnly && !historyOnlyAcp && !session.participantId && (!account || account === sourceAccountId)
  const selectedId = session.participantId ?? session.turns.filter(turn => turn.participantId).at(-1)?.participantId
  const selectedModel = models.find(model => model.id === session.modelId)
  const memberModel = selectedModel?.id
  const originalAvailable = Boolean(sourceAccountId && models.some(model => accountOf(model.id) === sourceAccountId) && runner?.resumeSource)
  const participantReady = !historyOnlyAcp && (originalSelected ? originalAvailable : !runner?.models || Boolean(memberModel))
  function chooseModel(modelId: string) {
    const target = accountOf(modelId)
    changeSettings({ modelId, ...(target !== account ?
      { participantId: undefined, agentMode: undefined, reasoningEffort: undefined, fast: undefined } : {}) })
  }
  const providerKind = selectedModel?.providerKind
  const native = isAcpKind(providerKind)
  const nativeModes = selectedModel?.capabilities?.modes ?? []
  const selectedNativeMode = nativeModes.some(mode => mode.id === session.agentMode) ? session.agentMode : undefined
  const agentMode = native ? resolveAcpMode(providerKind, nativeModes, turnPermission(selectedModel, session.permission), selectedNativeMode) : undefined
  const delegationViews = runner?.delegations?.views() ?? []
  const childTask = delegationViews.find(task => task.child.id === session.id)
  const childTasks = delegationViews.filter(task => task.parentThreadId === session.id)
  const pendingTask = childTasks.find(task => task.state === "running" || task.state === "starting") ??
    childTasks.find(task => delegationWait(task) === "waiting") ?? childTasks.find(task => task.state === "uncertain")
  const parentExecuting = nativeRunning && (lastTurn?.pendingAdmission || lastTurn?.runState === "starting" || lastTurn?.runState === "running")
  const parked = Boolean(pendingTask && !parentExecuting)
  const running = nativeRunning || Boolean(pendingTask)
  const covered = Boolean(slot && !isSideChat && !session.parentThreadId)
  const unreadCompletion = !running && unreadReplyAt(session.id, lastTurn, preferences)
  useEffect(() => {
    if (!unreadCompletion || !atLatest || loading) return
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
  }, [atLatest, loading, unreadCompletion, session.id, scroller, updatePreferences, covered])
  function changeSettings(settings: Partial<Session>) {
    edit(settings)
    if (running) setComposerNotice({ text: "These settings apply to your next turn. Steer uses the current turn’s settings." })
  }
  const returnedTask = nativeRunning && lastTurn && (lastTurn.runState === "starting" || lastTurn.runState === "running")
    ? childTasks.filter(task => delegationContinuationId(task.id) === lastTurn.id || task.parentRunId === lastTurn.id && task.inlineResult).at(-1) : undefined
  const visibleTask = pendingTask ?? returnedTask
  const childRequest = visibleTask && approvals.get(visibleTask.child.id)
  const childNeedsInput = childRequest && !childRequest.sending
  const delegationStatus = childNeedsInput ? "Delegated agent needs your input." : pendingTask?.state === "uncertain" ? "Delegated work needs reconciliation." :
    !pendingTask || pendingTask.continuation === "ready" ? "Continuing with the delegated result…" :
    pendingTask.continuation === "held" ? "Pausing delegated work…" : parked ? "Waiting for delegated work. Follow-ups will queue." : "Delegated work in progress…"
  const canRun = !!runner && (!childTask || session.turns.length > 0) && computer?.available !== false && participantReady && !running && !updatingFiles
  const sideChat = Boolean(isSideChat || session.parentThreadId)
  const commandModel = commandComputer?.available === false ? undefined :
    selectedModel ?? (originalSelected ? models.find(model => accountOf(model.id) === sourceAccountId) : undefined)
  const files = session.draftAttachments ?? []
  const [sendingFollowUp, setSendingFollowUp] = useState(false)
  const canAttach = Boolean(runner?.uploadAttachment && !historyOnlyAcp && !sendingFollowUp)
  const imagesAllowed = !commandModel || commandModel.providerKind === "codex" || commandModel.capabilities?.images === true
  const attachments = useComposerAttachments(files, runner?.uploadAttachment, edit, imagesAllowed)
  const commands = useComposerCommands({ session, model: commandModel, canRun: canRun && !files.length && !attachments.busy, running, edit, send, setNotice: setComposerNotice,
    nativeCommands: Boolean(commandModel?.capabilities?.nativeChatOperations) })
  const form = useRef<HTMLFormElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const currentComputerId = commandComputer?.id ?? accountDevice(accountOf(commandModel?.id) ?? account ?? "")?.hostId ?? "local"
  const prompt = nativeCommandPrompt(session.draft)
  const sideCommand = createSideChat && !files.length && !attachments.busy ? {
    name: "side", description: "Open a side chat", select: () => {
      edit({ draft: "" })
      createSideChat(memberModel ?? models[0]?.id)
    },
  } : undefined
  const submitSide = Boolean(sideCommand && /^\s*\/side\s*$/i.test(session.draft))
  const attachmentBlock = attachments.selectionError || (files.some(file => file.mimeType !== "text/plain") && !imagesAllowed ? "Choose an agent that accepts images or remove the image attachments."
    : files.length && prompt.trimStart().startsWith("/") ? "Send attachments in a regular message."
    : files.length && running ? "Attachments can be sent after this turn finishes." : undefined)
  const canSend = !sendingFollowUp && !attachments.busy && !attachmentBlock &&
    (submitSide || Boolean(commands.submit) || canRun && Boolean(session.draft.trim() || files.length))
  // A side chat opened by Ask sends its question once it can run.
  useEffect(() => {
    if (!session.autoSend || !canSend || !session.draft.trim()) return
    edit({ autoSend: false })
    void send(prompt, undefined, undefined, false, undefined).catch(error => setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
  }, [session.autoSend, canSend, session.draft, prompt, edit, send])
  const discoverSkills = runner?.skills
  const skillModel = commandModel?.id
  const skillComputer = commandComputer?.id
  const skillFolder = commandComputer?.projectFolder
  const skillProject = commandComputer?.projectId
  // Codex lists native skills; every agent can use the project's Helios plugin skills.
  const nativeSkills = Boolean(commandModel?.capabilities?.skills)
  const listApps = runner?.apps
  const loadApps = useCallback(() => listApps!(skillProject!), [listApps, skillProject])
  const listScratchpads = runner?.scratchpadMentions
  const loadScratchpads = useCallback(() => listScratchpads!(skillProject!), [listScratchpads, skillProject])
  const flushScratchpads = useContext(FlushScratchpads)
  const loadSkills = useCallback(() => discoverSkills!(session.id, skillModel!, skillComputer, skillFolder, skillProject, nativeSkills), [discoverSkills, session.id, skillModel, skillComputer, skillFolder, skillProject, nativeSkills])
  const sessionCommands = native && commandModel
    ? runner?.commandsFor?.(directory, session.id, commandModel.id, session.participantId, commandComputer)
    : undefined
  const agentCommands = native && commandModel ? sessionCommands ?? commandModel.capabilities?.commands ?? [] : commands.items
  const providerCommands = commandModel?.providerKind === "antigravity" && !agentCommands.some(command => command.name === antigravityPlanCommand.name)
    ? [antigravityPlanCommand, ...agentCommands] : agentCommands
  const availableCommands = native ? providerCommands.map(command => ({ ...command, native: true })) : providerCommands
  const menuCommands = sideCommand ? [sideCommand, ...availableCommands.filter(command => command.name.toLowerCase() !== "side")] : availableCommands
  const queued = session.queued
  const readOnlyPlan = !native && session.mode === "plan"
  const permission = turnPermission(commandModel, session.permission)
  const queueSettings: QueuedTurnSettings | undefined = commandModel && (commandComputer || !runner?.computerFor) && modelRunsOn(commandModel.id, currentComputerId) ? {
    computerId: currentComputerId, projectFolder: commandComputer?.projectFolder, modelId: commandModel.id,
    mode: native ? "build" : session.mode, agentMode: native ? selectedNativeMode : undefined,
    permission: readOnlyPlan ? undefined : permission, ...modelTurnSettings(commandModel, session),
  } : undefined
  const followUp = prompt.trim()
  const activeModel = lastTurn?.modelId ? runner?.models?.find(model => model.id === lastTurn.modelId) : selectedModel
  const canFollowUp = running && !sendingFollowUp && !attachments.busy && !attachmentBlock && !files.length && Boolean(followUp)
  const queueRunId = parked ? pendingTask?.parentRunId : lastTurn?.id
  const canQueue = canFollowUp && Boolean(queueSettings) && (parked || lastTurn?.runState === "running" || lastTurn?.runState === "starting") &&
    Boolean(runner?.queueFollowUp || (native && memberModel && !queued))
  const activeSteerRunId = nativeRunning && !parked && !sendingFollowUp && lastTurn?.runState === "running" && runner?.steer && activeModel?.capabilities?.steer &&
    !lastTurn.steers?.some(steer => steer.state === "sending") ? lastTurn.id : undefined
  const canSteer = canFollowUp && !!activeSteerRunId && !followUp.startsWith("/")
  const primaryFollowUp = preferences.runningMessageAction === "steer" && canSteer ? "steer" : "queue"
  const alternateFollowUp = preferences.runningMessageAction === "steer" ? "queue" : "steer"
  const canSubmit = canSend || (primaryFollowUp === "steer" ? canSteer : canQueue)
  const showPause = running && !canSubmit
  const pauseTask = parked ? pendingTask : undefined
  const pauseUnavailable = pauseTask?.state === "preparing" ? "Preparing the delegated checkout" :
    pauseTask?.state === "uncertain" ? "Reconcile the delegated task first" : undefined
  const sendLabel = !running || canSend ? "Send prompt" : primaryFollowUp === "steer" ? "Steer current turn" : "Queue follow-up"
  const sendIcon = running && !canSend && primaryFollowUp === "steer" ? FlashIcon : ArrowUp02Icon
  const showResume = !running && !session.draft.trim() && !files.length
  const roots = responseTurnRoots(session.turns, childTasks)
  const heldTask = lastTurn && childTasks.find(task => task.continuation === "held" && task.result !== undefined &&
    roots.get(task.parentRunId) === roots.get(lastTurn.id))
  const resumableTask = showResume && pausedThisSession(heldTask?.id) ? heldTask : undefined
  const resumableTurnId = showResume && !resumableTask && lastTurn?.stopped && pausedThisSession(lastTurn.id) ? lastTurn.id : undefined
  async function controlDelegation(task: DelegationView, action: "pause" | "resume") {
    if (changingDelegation || !runner?.delegations) return
    setChangingDelegation(true)
    setComposerNotice(undefined)
    if (action === "pause") setSessionPause(task.id, true)
    try {
      await runner.delegations.action(task.id, action)
      if (action === "resume") setSessionPause(task.id, false)
    } catch (error) {
      if (action === "pause") setSessionPause(task.id, false)
      setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true })
    }
    finally { setChangingDelegation(false) }
  }
  function resumeResponse(turnId: string) {
    setComposerNotice(undefined)
    void send("", undefined, undefined, true, undefined, turnId).catch(error => {
      setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true })
    })
  }
  const resume = resumableTurnId ? () => resumeResponse(resumableTurnId) : resumableTask ? () => void controlDelegation(resumableTask, "resume") : undefined
  const sameTarget = queued?.modelId === memberModel && queued?.computerId === computer?.id &&
    queued?.participantId === selectedId && queued?.agentMode === agentMode && (!queued?.settings || Boolean(queueSettings &&
      queued.settings.computerId === queueSettings.computerId && queued.settings.projectFolder === queueSettings.projectFolder && sameAgentSettings(queued.settings, queueSettings)))
  useEffect(() => {
    if (runner?.queueFollowUp || !queued || queued.held || !sameTarget || !participantReady || updatingFiles || running || lastTurn?.id !== queued.afterTurn || lastTurn.runState !== "completed") return
    edit({ queued: undefined })
    void send(queued.prompt, undefined, undefined, true)
  }, [queued, sameTarget, participantReady, updatingFiles, running, lastTurn, edit, send, runner])
  async function submitFollowUp(action: "queue" | "steer") {
    if (sendingFollowUp || attachments.busy || (!followUp && !files.length)) return
    if (!lastTurn || !(action === "steer" ? canSteer : canQueue)) {
      setComposerNotice({ text: attachmentBlock ?? (action === "steer" ? "This turn can’t accept steering right now." : "This turn can’t queue a follow-up right now."), error: true })
      return
    }
    setComposerNotice(undefined)
    if (action === "queue" && !runner?.queueFollowUp) {
      edit({ draft: "", queued: { prompt: followUp, afterTurn: lastTurn.id, modelId: memberModel!, computerId: computer?.id, participantId: selectedId, agentMode, settings: queueSettings } })
      return
    }
    const draft = session.draft
    const id = crypto.randomUUID()
    setSendingFollowUp(true)
    try {
      await flushScratchpads?.(followUp)
      if (action === "steer") await runner!.steer!({ id, runId: lastTurn.id, prompt: followUp })
      else await runner!.queueFollowUp!(id, queueRunId!, followUp, queueSettings)
      edit(current => current.draft === draft ? { draft: "" } : {})
    } catch (error) {
      setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally { setSendingFollowUp(false) }
  }

  async function restoreQueuedFollowUp(prompt: string, withdraw?: () => Promise<void>) {
    if (sendingFollowUp || attachments.busy) throw new Error("Wait for the composer to finish its current action.")
    if (session.draft.trim() || files.length) throw new Error("Clear or send the current draft before editing a queued message.")

    setSendingFollowUp(true)
    try {
      if (withdraw) await withdraw()
      edit(current => ({
        draft: current.draft.trim() ? `${current.draft}\n\n${prompt}` : prompt,
        ...(withdraw ? {} : { queued: undefined }),
      }))
      setComposerNotice(undefined)
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus({ preventScroll: true }))
    } finally { setSendingFollowUp(false) }
  }

  // Over a full-screen workbench the main chat's composer is a thin prompt without its selectors.
  const compact = Boolean(slot && !sideChat)
  const composerPosition = empty ? "mx-auto w-full shrink-0" : compact ? "w-full shrink-0 *:pointer-events-auto" : [
    "mx-auto w-[min(100%,calc(max(var(--thread-fill),var(--thread-width))+var(--thread-gutter)*2))] shrink-0 px-[max(8px,calc(var(--thread-gutter)-12px))] pt-1.5 pb-5 *:pointer-events-auto",
    "has-[>[data-floating-agent-requests]]:flex has-[>[data-floating-agent-requests]]:min-h-0 has-[>[data-floating-agent-requests]]:flex-[0_1_auto] has-[>[data-floating-agent-requests]]:flex-col",
    "[&:has(>[data-floating-agent-requests])>:not([data-floating-agent-requests])]:shrink-0",
  ].join(" ")

  const identity = <header className="border-0 pb-[18px] text-center">
    <HeliosMark className="mx-auto" cubesOnly size={88} loading={loading || (running && !waitingForApproval)} monochrome={sideChat} />
    <h1 className="text-[length:clamp(25px,5.5cqw,36px)] leading-tight font-semibold tracking-[-.025em] wrap-anywhere">{sideChat ? "Side chat" : <>{session.temporary ? "Start a temporary chat in" : "What do you want to build in"} {projectSelector ?? projectName(directory)}{session.temporary ? "" : "?"}</>}</h1>
    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[length:12px] text-muted-foreground">
      {branch && <WorkspaceBranch branch={branch} />}
      <span className="inline-flex min-w-0 items-center gap-[5px]"><Icon icon={ComputerTerminal01Icon} size={14} className="shrink-0" />{workspaceAccess.label(directory)}</span>
    </div>
  </header>

  const localQueueHeld = Boolean(queued && (queued.held || (!running &&
    (runner?.queueFollowUp || !sameTarget || lastTurn?.id !== queued.afterTurn || lastTurn.runState !== "completed"))))
  const hubQueue = runtimeRequests?.queuedFollowUps
  const pending = waitingForApproval ? approvalActivity.approval : undefined
  const inlinePlan = pending?.method === cursorPlanRequest && lastTurn?.runState === "running" && lastTurn.id === pending.runId &&
    latestProposedPlan(lastTurn.parts)?.markdown === pending.details.trim() ? pending : undefined
  const composer = historyOnlyAcp ? <div className={composerPosition} data-composer-position data-workspace-focus tabIndex={-1}>
    <Button type="button" variant="outline" disabled={!continueSource || sourceLoading || Boolean(sourceError)} onClick={continueSource}>Continue in a new Helios session</Button>
  </div> : <div className={composerPosition} data-composer-position data-workspace-focus tabIndex={-1}>
    {runtimeRequests?.requests(inlinePlan?.id)}
    {childTask && !session.turns.length && <p role="status" className="mb-2 text-xs text-muted-foreground">{childTask.error ?? `Delegated task is ${childTask.state}.`}</p>}
    <div className="mx-2.5 -mb-2 flex min-w-0 flex-col gap-1 rounded-t-2xl border border-border/30 bg-sidebar px-1.5 pt-1 pb-[11px] shadow-[0_2px_8px_rgb(0_0_0/.08)] empty:hidden">
      {routeControls && !compact && <div className="flex min-w-0 items-center gap-1.5" onPointerDownCapture={() => setSelector(undefined)} onKeyDownCapture={event => { if (event.key === "Enter" || event.key === " ") setSelector(undefined) }} role="group" aria-label="Execution computer and branch">{routeControls}
        <span className="ms-auto flex shrink-0"><UsageRing usage={runner?.usage} modelId={memberModel} modelName={selectedModel?.name} openUsageSettings={openUsageSettings} /></span></div>}
      {visibleTask && <button type="button" className="flex min-w-0 items-center gap-1.5 rounded px-1 py-1 text-start hover:enabled:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        disabled={!openDelegation} onClick={() => openDelegation?.(visibleTask.child.id)} title={delegationStatus}>
        <span className="sr-only">Open delegated chat. </span>
        <span role="status" className="sr-only">{delegationStatus}</span>
        {childNeedsInput || visibleTask.state === "uncertain" ? <Icon icon={HelpCircleIcon} className="shrink-0" size={16} /> : <HeliosMark cubesOnly size={16} decorative loading monochrome={sideChat} />}
        <DelegationPreview task={visibleTask} run={runner?.delegations?.run(visibleTask)} models={runner?.models} computerName={delegationComputerName ?? runner?.computerName} />
      </button>}
      {hubQueue && <QueuedFollowUps key={session.id} {...hubQueue} activeSteerRunId={activeSteerRunId}
        onEdit={item => restoreQueuedFollowUp(item.prompt, () => hubQueue.change({ id: item.id, action: "discard" }))} />}
      <QueuedFollowUps activeSteerRunId={activeSteerRunId} items={queued ? [{ id: queued.afterTurn, prompt: queued.prompt, state: localQueueHeld ? "held" : "waiting",
        steerRunId: !localQueueHeld && sameTarget && !queued.prompt.trimStart().startsWith("/") ? queued.afterTurn : undefined }] : []}
        onEdit={item => restoreQueuedFollowUp(item.prompt)}
        resumeLabel="Restore" change={async input => {
          if (!queued || input.id !== queued.afterTurn) throw new Error("This follow-up is no longer queued")
          if (input.action === "steer") {
            if (input.runId !== activeSteerRunId || !runner?.steer) throw new Error("This turn can no longer accept steering.")
            // Hold the local queue before delivery so completion cannot send the same text again.
            edit({ queued: { ...queued, held: true } })
            await runner.steer({ id: crypto.randomUUID(), runId: input.runId, prompt: queued.prompt })
            edit(current => current.queued?.afterTurn === queued.afterTurn && current.queued.prompt === queued.prompt ? { queued: undefined } : {})
          } else if (input.action === "resume") {
            if (running) throw new Error("Wait for the turn to finish before restoring this message.")
            await restoreQueuedFollowUp(queued.prompt)
          } else edit({ queued: undefined })
        }} />
    </div>
    <div className="relative flex flex-col rounded-[18px] border border-border/30 bg-card shadow-[0_8px_24px_rgb(0_0_0/.15)]">
      <form ref={form} className="@container/composer" aria-label="Prompt composer" onDragEnter={event => {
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
        if (submitSide) sideCommand?.select()
        else if (commands.submit) commands.submit()
        else if (canSend) void send(prompt, undefined, undefined, false, files.length ? files : undefined)
        else if (running) void submitFollowUp(primaryFollowUp)
      }}>
        <input ref={picker} type="file" hidden multiple accept={attachmentAccept} aria-label="Select attachments" onChange={event => {
          void attachments.add(Array.from(event.currentTarget.files ?? []))
          event.currentTarget.value = ""
        }} />
        <ChatAttachments files={files} read={runner?.readAttachment} remove={attachments.remove} />
        {attachments.error && <p role="alert" className="px-3 pt-2 text-xs text-destructive">{attachments.error}</p>}
        {composerNotice && <p role={composerNotice.error ? "alert" : "status"} className={composerNotice.error
          ? "px-3 pt-2 text-xs text-destructive" : "px-3 pt-2 text-xs text-muted-foreground"}>{composerNotice.text}</p>}
        {(attachments.busy || attachmentBlock) && <p role="status" className="px-3 pt-2 text-xs text-muted-foreground">
          {attachments.busy ? "Preparing attachments…" : attachmentBlock}
        </p>}
        {dragging && canAttach && <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center rounded-[inherit] border border-dashed bg-card/95 text-sm text-muted-foreground">Drop files to attach</div>}
        <PromptMentions chatId={session.id} directory={directory} projectId={commandComputer?.projectId} computers={runner?.computers} currentComputerId={currentComputerId} computerName={delegationComputerName ?? runner?.computerName} aria-label="Prompt"
          recentFiles={() => runner?.recentFileChanges?.(session.id) ?? []}
          commands={menuCommands} loadSkills={commandModel && discoverSkills && skillModel ? loadSkills : undefined} loadApps={listApps && skillProject ? loadApps : undefined} loadScratchpads={listScratchpads && skillProject ? loadScratchpads : undefined}
          autoFocus={empty}
          placeholder={empty ? sideChat ? "Ask about the parent chat…" : "Describe a change, ask a question, or paste an issue…" :
            running ? (activeSteerRunId && preferences.runningMessageAction === "steer" ? "Steer this response…" : "Queue a follow-up…") : "Send a follow-up…"}
          value={session.draft} readOnly={sendingFollowUp}
          onPasteFiles={canAttach ? incoming => { void attachments.add(incoming, true) } : undefined}
          change={draft => { setComposerNotice(undefined); edit({ draft }) }}
          onKeyDown={(event) => {
            const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
            if (event.key !== "Enter" || event.shiftKey || event.altKey || composing) return
            const modified = event.metaKey || event.ctrlKey
            if (running && modified) {
              const mac = navigator.platform.startsWith("Mac")
              const alternate = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
              if (!alternate) return
              event.preventDefault()
              if (!event.repeat) void submitFollowUp(alternateFollowUp)
              return
            }
            if (!running && (preferences.sendOn === "ctrlEnter" ? !modified : modified)) return
            if (!canSubmit) return
            event.preventDefault()
            if (!event.repeat) form.current?.requestSubmit()
          }} />
        <InputGroupAddon align="block-end" className="flex min-w-0 items-center gap-1.5 px-[7px] pt-0.5 pb-1.5" role="group" aria-label="Prompt controls">
          <InputGroupButton type="button" className="shrink-0 rounded-full text-muted-foreground" size="icon-sm" variant="ghost" disabled={!canAttach || attachments.busy}
            aria-label="Attach files" onClick={() => picker.current?.click()}><Icon icon={PlusSignIcon} /></InputGroupButton>
          {native ? nativeModes.length > 0 && <Select open={selector === "mode"} onOpenChange={toggleSelector("mode")} value={agentMode}
            onValueChange={value => changeSettings({ mode: "build", agentMode: value,
              ...(isSupervisedMode(value) && { permission: "ask" }),
              ...((value === "auto" || value === "acceptEdits") && { permission: "workspace-auto" }) })}>
            <ComposerSelectTrigger name="Native agent mode" value={agentMode} label={nativeModes.find(mode => mode.id === agentMode)?.name ?? "Mode"} />
            <SelectContent position="popper" className="rounded-xl [&_[data-slot=select-item]]:rounded-md"><SelectGroup>
              {nativeModes.map(mode => <SelectItem key={mode.id} value={mode.id}>{mode.name}</SelectItem>)}
            </SelectGroup>
            </SelectContent>
          </Select> : <Select open={selector === "mode"} onOpenChange={toggleSelector("mode")} value={commandModel ? session.mode : ""} disabled={!commandModel} onValueChange={mode => changeSettings({ mode: mode as Mode, agentMode: undefined })}>
            <ComposerSelectTrigger name="Agent mode" value={commandModel ? session.mode : undefined} label={commandModel ? session.mode === "plan" ? "Plan" : "Build" : "Mode"} />
            <SelectContent position="popper" className="rounded-xl [&_[data-slot=select-item]]:rounded-md"><SelectGroup><SelectItem value="plan">Plan</SelectItem><SelectItem value="build">Build</SelectItem></SelectGroup></SelectContent>
          </Select>}
          {!compact && <Select open={selector === "permission"} onOpenChange={toggleSelector("permission")} value={commandModel ? readOnlyPlan ? "ask" : permission : ""} disabled={readOnlyPlan || !commandModel}
            onValueChange={permission => changeSettings({ permission: permission as ChatPermission,
              ...(native && providerKind !== "cursor" && agentMode !== "plan" && { agentMode: undefined }) })}>
            <ComposerSelectTrigger name="Chat permissions" label="Permissions" permission={commandModel ? readOnlyPlan ? "ask" : permission : undefined}
              description={readOnlyPlan ? "Read-only Plan uses Ask permissions" : undefined} />
            <SelectContent position="popper" className="rounded-xl [&_[data-slot=select-item]]:rounded-md"><SelectGroup>
              <SelectItem value="workspace-auto" aria-description="Use the workspace default for this chat">{permissions["workspace-auto"].label}</SelectItem>
              <SelectItem value="ask" aria-description="Show approval requests from the agent">{permissions.ask.label}</SelectItem>
              {!native && <>
                {commandModel?.capabilities?.autoReview && <SelectItem value="auto-review" aria-description="Let Codex review escalation requests">{permissions["auto-review"].label}</SelectItem>}
                <SelectItem value="auto" aria-description="Use workspace access without prompting for escalation">{permissions.auto.label}</SelectItem>
                <SelectItem value="full" aria-description="Run without workspace or network sandboxing">{permissions.full.label}</SelectItem>
              </>}
            </SelectGroup></SelectContent>
          </Select>}
          <span className="ms-auto" aria-hidden="true" />
          <ModelPicker computerName={computer?.id !== "local" ? computer?.name : undefined} expanded={selector === "model"} onExpandedChange={toggleSelector("model")} usage={runner?.usage} inline models={models} model={memberModel}
            fast={Boolean(selectedModel?.supportsFast && (session.fast ?? selectedModel.defaultFast))}
            label="Select model" onAgentSettings={openAgentSettings} choose={modelId => { if (modelId && modelId !== session.modelId) chooseModel(modelId) }} effort={{ preferred: session.reasoningEffort, choose: reasoningEffort => changeSettings({ reasoningEffort }) }} />
          {showPause ? <InputGroupButton className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" size="icon-sm" variant="default" type="button"
            disabled={changingDelegation || Boolean(pauseUnavailable)} aria-label={pauseTask ? "Pause delegated work" : "Pause response"}
            title={pauseUnavailable ?? (pauseTask ? "Pause delegated work" : "Interrupt the current turn")}
            onClick={pauseTask ? () => void controlDelegation(pauseTask, "pause") : stop}><Icon icon={PauseIcon} /></InputGroupButton> : <InputGroupButton className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" size="icon-sm" variant="default"
            type={resume ? "button" : "submit"} disabled={resume ? changingDelegation || attachments.busy || Boolean(resumableTurnId && !canRun) : !canSubmit}
            aria-label={resumableTask ? "Resume parent response" : resume ? "Resume response" : sendLabel} title={resumableTask ? "Resume parent response" : running ? sendLabel : undefined}
            aria-description={!runner ? "Runner disconnected" : undefined}
            onClick={resume}>
            <Icon icon={resume ? PlayIcon : sendIcon} />
          </InputGroupButton>}
        </InputGroupAddon>
      </form>
    </div>
  </div>

  if (empty) return <div data-chat-workspace data-chat-id={session.id} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto overscroll-none px-(--thread-gutter) py-[clamp(20px,4vh,36px)]" data-slot="session-start">
    <div className="m-auto w-full max-w-(--start-width) shrink-0">
      {identity}
      {composer}
    </div>
  </div>

  const canDecide = runner && commandModel?.capabilities?.readOnlyPlan && participantReady && !running &&
    lastTurn && (!lastTurn.providerKind || lastTurn.providerKind === "codex") &&
    !lastTurn.error && !lastTurn.stopped && lastTurn.id !== session.dismissedPlanTurnId
  const ready = !heldTask && sessionStatus(session, running).tone === "success"
  // Generative UI clicks send like the composer when idle; during a run they become a draft to queue or steer.
  const sendFromUi = historyOnlyAcp || session.importInfo || !runner ? undefined : (message: string) => {
    setComposerNotice(undefined)
    if (canRun && !session.draft.trim() && !files.length) {
      void send(message, undefined, undefined, true).catch(error => setComposerNotice({ text: error instanceof Error ? error.message : String(error), error: true }))
      return
    }
    edit(current => ({ draft: current.draft.trim() ? `${current.draft}\n\n${message}` : message }))
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus({ preventScroll: true }))
  }
  // Selections from replies join this chat's draft, except in chats that cannot take a new message.
  const addToChat = historyOnlyAcp || session.importInfo || !runner ? undefined : (text: string, separator?: string) => appendToChatDraft(edit, session.id, text, separator)
  const askContext = createSideChat && !historyOnlyAcp && models.length ? { models, defaultModelId: memberModel, ask: createSideChat } : undefined
  return <div data-chat-workspace data-chat-id={session.id} className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col [--conversation-footer-height:0px] [--conversation-bottom-fade:60px]">
    <div className="relative flex min-h-0 flex-1 data-fade-top:before:pointer-events-none data-fade-top:before:absolute data-fade-top:before:inset-x-0 data-fade-top:before:top-0 data-fade-top:before:z-1 data-fade-top:before:h-6 data-fade-top:before:-scale-y-100 data-fade-top:before:bg-background data-fade-top:before:transcript-fade" data-fade-top={!atTop || undefined}>
    <TranscriptFind transcript={transcript} revision={session.turns} pauseAutoFollow={pauseAutoFollow} />
    <div data-workspace-focus data-focus-default className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-none scroll-pt-6 scroll-pb-[calc(var(--conversation-footer-height)+var(--conversation-bottom-fade))] [overflow-anchor:none]" role="region" aria-label={session.title} tabIndex={0} ref={scroller} {...events}>
      <div className="mx-auto w-[min(100%,calc(max(var(--thread-fill),var(--thread-width))+var(--thread-gutter)*2))] px-(--thread-gutter) pt-6 pb-[calc(var(--conversation-footer-height)+var(--conversation-bottom-fade))]" ref={transcript}>
        <AddToChat.Provider value={addToChat}><AskInSideChat.Provider value={askContext}><MessageFiles.Provider value={remoteSource ? undefined : messageFiles}><SourceImageContext.Provider value={remoteSource ? sourceImage ?? unavailableSourceImage : undefined}>
        <ChatGitHubLinks.Provider value={openGitHub && runner?.readGitHub ? openGitHubLink : undefined}><ChatPreviewLinks.Provider value={openPreview ? openPreviewLink : undefined}><MentionComputerName.Provider value={delegationComputerName ?? runner?.computerName}><GenerativeUiSend.Provider value={sendFromUi}><ConversationTimeline delegatedTurnId={childTask?.id} models={runner?.models} turns={session.turns} running={nativeRunning} approvalActivity={approvalActivity} sourceChat={Boolean(session.importInfo)} monochrome={sideChat} readAttachment={runner?.readAttachment} editFrom={canRun && !session.importInfo && !queued ? editFrom : undefined}
          reviewChanges={reviewChanges} delegations={childTasks} renderDelegation={task => openDelegation && runner?.delegations && <DelegationCard task={task} access={runner.delegations}
            open={openDelegation} models={runner.models} computerName={delegationComputerName ?? runner.computerName} />}
          planDecision={inlinePlan ? () => <div tabIndex={-1} data-approval-id={inlinePlan.id}>{runtimeRequests?.planActions(inlinePlan)}</div> : canDecide ? plan => <PlanDecision key={lastTurn.id} disabled={!participantReady || updatingFiles}
            implement={() => void send(`PLEASE IMPLEMENT THIS PLAN:\n${plan}`, "build")}
            revise={feedback => void send(`Please revise the proposed plan.\n\n${feedback}`, "plan")}
            cancel={() => edit({ dismissedPlanTurnId: lastTurn.id })} /> : undefined} /></GenerativeUiSend.Provider></MentionComputerName.Provider></ChatPreviewLinks.Provider></ChatGitHubLinks.Provider>
        </SourceImageContext.Provider></MessageFiles.Provider></AskInSideChat.Provider></AddToChat.Provider>
        {sourceLoading && !session.turns.length && <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <HeliosMark cubesOnly size={36} decorative loading monochrome={sideChat} />
          <span>Loading linked conversation…</span>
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
    <div ref={footer} className={[
      "pointer-events-none absolute inset-x-0 bottom-0 isolate z-2",
      "before:absolute before:inset-x-0 before:bottom-0 before:top-[calc(-1*var(--conversation-bottom-fade))] before:-z-1 before:bg-background",
      "before:transcript-fade",
      "has-[>[data-composer-position]>[data-floating-agent-requests]]:flex has-[>[data-composer-position]>[data-floating-agent-requests]]:max-h-full has-[>[data-composer-position]>[data-floating-agent-requests]]:flex-col",
    ].join(" ")}>
    <div className="pointer-events-auto absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 data-at-latest:pointer-events-none data-at-latest:opacity-0 data-at-latest:has-focus-visible:pointer-events-auto data-at-latest:has-focus-visible:opacity-100" data-at-latest={atLatest || undefined}>
      <Button className="rounded-full shadow-[0_3px_12px_rgb(0_0_0/.18)] hover:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" type="button" size={unread || running ? "sm" : "icon-sm"} tabIndex={atLatest ? -1 : 0} onClick={latest}
        aria-label={unread ? "New message. Scroll to latest message" : "Scroll to latest message"}>
        <Icon icon={ArrowDown02Icon} />{unread && <span>New message</span>}
        {running && !atLatest && (waitingForApproval ? <Icon icon={HelpCircleIcon} /> : <HeliosMark cubesOnly size={30} decorative loading monochrome={sideChat} />)}
      </Button>
    </div>
    {compact ? null : composer}
    </div>
    {compact && createPortal(composer, slot!)}
  </div>
}
