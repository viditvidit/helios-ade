import { accountDevice, modelRunsOn } from "@/shared/devices"
import { antigravityPlanCommand } from "@/shared/runtime"
import { AlertCircleIcon, ArrowDown02Icon, ArrowUp02Icon, ComputerTerminal01Icon, GitPullRequestIcon, HelpCircleIcon, PlusSignIcon, ReloadIcon, StopIcon } from "@hugeicons/core-free-icons"
import { useChatScroll } from "./useChatScroll"
import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { useToast } from "@/components/ui/toast"
import { useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { PendingApprovals } from "@/features/Hub/pendingApprovals"
import { MentionComputerName, MessageFiles } from "./MessageText"
import { SourceImageContext } from "./ChatImage"
import { PromptMentions } from "./PromptMentions"
import { nativeCommandPrompt, promptTokens } from "./promptTokens"
import { useComposerCommands } from "./useComposerCommands"
import { DelegationDialog } from "./DelegationDialog"
import { DelegationResults } from "./DelegationControls"
import { TeamPanel } from "./TeamPanel"
import type { ReactNode } from "react"
import { HeliosMark } from "@/components/HeliosMark"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ActivityRow } from "@/components/ui/activity-row"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Message, MessageContent } from "@/components/ui/message"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ModelPicker } from "@/components/ModelPicker"
import { usePreferences } from "@/shared/PreferencesProvider"
import type { CodexPermission, Mode, SendPrompt, WorkspaceRunner } from "@/shared/runner"
import { PlanDecision } from "./PlanView"
import { ConversationTimeline } from "./ConversationTimeline"
import { projectName, sessionStatus } from "@/features/Sessions"
import type { Session, SessionEdit } from "@/features/Sessions"
import { ChatAttachments } from "./ChatAttachments"
import { QueuedFollowUps } from "./QueuedFollowUps"
import { attachmentAccept, useComposerAttachments } from "./useComposerAttachments"

const unavailableSourceImage = async (): Promise<string> => { throw new Error("Source image unavailable") }

type Props = {
  computer?: import("@/shared/hosts").WorkspaceComputer
  commandComputer?: import("@/shared/hosts").WorkspaceComputer
  openDelegation?: (id: string) => void
  delegationComputerName?: (id: string) => string
  directory: string
  projectSelector?: ReactNode
  branch?: string
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  loading: boolean
  openAgentSettings?: () => void
  continueSource?: () => void
  sourceAccountId?: string
  sourceImage?: (path: string) => Promise<string>
  sourceError?: string
  sourceLoading?: boolean
  retrySource?: () => void
  updatingFiles: boolean
  changeCount: number
  runtimeRequests?: ReactNode
  edit: (update: SessionEdit) => void
  send: SendPrompt
  editFrom?: (turnId: string) => void
  stop: () => void
  reviewChanges: () => void
  createSideChat?: (modelId?: string) => void
  isSideChat?: boolean
}

export function AssistantWorkspace({ computer, commandComputer = computer, openDelegation, delegationComputerName, directory, projectSelector, branch, session, runner, running, loading, openAgentSettings, continueSource, sourceAccountId, sourceImage, sourceError, sourceLoading, retrySource, updatingFiles, changeCount, runtimeRequests, edit, send, editFrom, stop, reviewChanges, createSideChat, isSideChat }: Props) {
  const messageFiles = useContext(MessageFiles)
  const approvalActivity = useContext(PendingApprovals).get(session.id)
  const waitingForApproval = approvalActivity && !approvalActivity.sending
  const workspaceAccess = useWorkspaceAccess()
  const { preferences } = usePreferences()
  const empty = session.turns.length === 0 && !session.importInfo
  const sourceOnly = session.importInfo?.continuation === "history-only"
  const remoteSource = Boolean(session.importInfo?.sourceHost && session.importInfo.sourceHost !== "local")
  const lastTurn = session.turns.at(-1)
  const replyIndex = lastTurn?.parts.reduce((last, part, index) =>
    part.type === "text" && part.phase !== "reasoning" && part.text.trim() ? index : last, -1) ?? -1
  const reply = lastTurn && replyIndex >= 0 ? `${lastTurn.id}:${replyIndex}` : undefined
  const { scroller, transcript, footer, atLatest, atTop, unread, latest, events } = useChatScroll(session.id, empty, reply)
  const models = commandComputer?.available === false ? [] : (runner?.models ?? []).filter(model => !computer || modelRunsOn(model.id, computer.id))
  const toast = useToast()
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
    edit({ modelId, ...(target !== account ?
      { participantId: undefined, agentMode: undefined, permission: undefined, reasoningEffort: undefined, fast: undefined } : {}) })
  }
  const native = selectedModel?.providerKind === "cursor" || selectedModel?.providerKind === "antigravity"
  const nativeModes = selectedModel?.capabilities?.modes ?? []
  const agentMode = nativeModes.some(mode => mode.id === session.agentMode) ? session.agentMode : (selectedModel?.providerKind === "cursor" ? ["agent"] : ["default", "supervised"]).find(id => nativeModes.some(mode => mode.id === id))
  const delegationViews = runner?.delegations?.views() ?? []
  const childTask = delegationViews.find(task => task.child.id === session.id)
  const childTasks = delegationViews.filter(task => task.parentThreadId === session.id)
  const canRun = !!runner && (!childTask || session.turns.length > 0) && computer?.available !== false && participantReady && !running && !updatingFiles
  const sideChat = Boolean(isSideChat || session.parentThreadId)
  const commandModel = commandComputer?.available === false ? undefined :
    selectedModel ?? (originalSelected ? models.find(model => accountOf(model.id) === sourceAccountId) : undefined)
  const files = session.draftAttachments ?? []
  const canAttach = Boolean(runner?.uploadAttachment && !historyOnlyAcp)
  const imagesAllowed = !commandModel || commandModel.providerKind === "codex" || commandModel.capabilities?.images === true
  const attachments = useComposerAttachments(files, runner?.uploadAttachment, edit, imagesAllowed)
  const commands = useComposerCommands({ session, model: commandModel, canRun: canRun && !files.length && !attachments.busy, running, edit, send,
    nativeCommands: Boolean(commandModel?.capabilities?.nativeChatOperations) })
  const [steering, setSteering] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [delegation, setDelegation] = useState<{ draft: string; task: string; computerId: string; open: boolean }>()
  const deviceMentions = promptTokens(session.draft).filter(token => token.kind === "device")
  const deviceMention = deviceMentions[0]
  const currentComputerId = commandComputer?.id ?? accountDevice(account ?? "")?.hostId ?? "local"
  const mentionsCurrentComputer = deviceMentions.some(mention => mention.name === currentComputerId)
  const prompt = nativeCommandPrompt(session.draft)
  const allowDelegation = Boolean(runner?.delegations && runner.computers && openDelegation && !childTask && !sideChat && lastTurn && !mentionsCurrentComputer)
  const sideCommand = createSideChat && !files.length && !attachments.busy ? {
    name: "side", description: "Open a side chat", select: () => {
      edit({ draft: "" })
      createSideChat(memberModel ?? models[0]?.id)
    },
  } : undefined
  const submitSide = Boolean(sideCommand && /^\s*\/side\s*$/i.test(session.draft))
  const attachmentBlock = attachments.selectionError || (files.some(file => file.mimeType !== "text/plain") && !imagesAllowed ? "Choose an agent that accepts images or remove the image attachments."
    : files.length && (deviceMention || prompt.trimStart().startsWith("/")) ? "Send attachments in a regular message."
    : files.length && running ? "Attachments can be sent after this turn finishes." : undefined)
  const canSend = !steering && !attachments.busy && !attachmentBlock &&
    (submitSide || (deviceMention ? allowDelegation : Boolean(commands.submit) || canRun && Boolean(session.draft.trim() || files.length)))
  const discoverSkills = runner?.skills
  const skillModel = commandModel?.id
  const skillComputer = commandComputer?.id
  const skillFolder = commandComputer?.projectFolder
  const skillProject = commandComputer?.projectId
  const loadSkills = useCallback(() => discoverSkills!(session.id, skillModel!, skillComputer, skillFolder, skillProject), [discoverSkills, session.id, skillModel, skillComputer, skillFolder, skillProject])
  const maySteer = !files.length && !attachments.busy && !!runner?.steer && selectedModel?.capabilities?.steer && running && lastTurn?.runState === "running" &&
    !deviceMention && !prompt.trimStart().startsWith("/") && !lastTurn.steers?.some(steer => steer.state === "sending")
  const mayQueue = !files.length && !attachments.busy && !deviceMention && (native || runner?.queueFollowUp) && running && (lastTurn?.runState === "running" || lastTurn?.runState === "starting") && !!memberModel
  const sessionCommands = native && commandModel
    ? runner?.commandsFor?.(directory, session.id, commandModel.id, session.participantId, commandComputer)
    : undefined
  const agentCommands = native && commandModel ? sessionCommands ?? commandModel.capabilities?.commands ?? [] : commands.items
  const providerCommands = commandModel?.providerKind === "antigravity" && !agentCommands.some(command => command.name === antigravityPlanCommand.name)
    ? [antigravityPlanCommand, ...agentCommands] : agentCommands
  const availableCommands = native ? providerCommands.map(command => ({ ...command, native: true })) : providerCommands
  const menuCommands = sideCommand ? [sideCommand, ...availableCommands.filter(command => command.name.toLowerCase() !== "side")] : availableCommands
  const queued = session.queued
  const canQueue = Boolean(mayQueue && !steering && prompt.trim() && (runner?.queueFollowUp || !queued))
  const canSubmit = canSend || canQueue
  const sameTarget = queued?.modelId === memberModel && queued?.computerId === computer?.id &&
    queued?.participantId === selectedId && queued?.agentMode === agentMode
  useEffect(() => {
    if (runner?.queueFollowUp || !queued || queued.held || !sameTarget || !participantReady || updatingFiles || running || lastTurn?.id !== queued.afterTurn || lastTurn.runState !== "completed") return
    edit({ queued: undefined })
    void send(queued.prompt, undefined, undefined, true)
  }, [queued, sameTarget, participantReady, updatingFiles, running, lastTurn, edit, send, runner])
  function sendLive() {
    const draft = session.draft
    if (!maySteer || steering || !draft.trim() || !lastTurn || !runner?.steer) return
    setSteering(true)
    void runner.steer({ id: crypto.randomUUID(), runId: lastTurn.id, prompt: draft.trim() }).then(() => {
      edit(current => current.draft === draft ? { draft: "" } : {})
    }, error => toast(String(error), true)).finally(() => setSteering(false))
  }

  function submit() {
    if (attachments.busy || attachmentBlock) return
    if (deviceMention) {
      if (!allowDelegation) return
      if (deviceMentions.length !== 1) { toast("Choose one computer per delegated task.", true); return }
      const { start, name: computerId, token } = deviceMention
      const before = session.draft.slice(0, start)
      const after = session.draft.slice(start + token.length)
      const task = (before && /[ \t]$/.test(before) ? before + after.replace(/^[ \t]/, "") : before + after).trim()
      if (!task) { toast("Describe the task to delegate.", true); return }
      setDelegation({ draft: session.draft, task: nativeCommandPrompt(task), computerId, open: true })
    } else if (canSend) void send(prompt, undefined, undefined, false, files.length ? files : undefined)
    else if (canQueue && lastTurn) {
      if (!runner?.queueFollowUp) {
        edit({ draft: "", queued: { prompt: prompt.trim(), afterTurn: lastTurn.id, modelId: memberModel!, computerId: computer?.id, participantId: selectedId, agentMode } })
        return
      }
      const draft = session.draft
      setSteering(true)
      void runner.queueFollowUp(crypto.randomUUID(), lastTurn.id, prompt.trim()).then(() => edit(current => current.draft === draft ? { draft: "" } : {}),
        error => toast(String(error), true)).finally(() => setSteering(false))
    }
  }

  const identity = <header className="thread-heading">
    <HeliosMark cubesOnly size={88} loading={loading || (running && !waitingForApproval)} monochrome={sideChat} />
    <h1>{sideChat ? "Side chat" : <>{session.temporary ? "Start a temporary chat in" : "What do you want to build in"} {projectSelector ?? projectName(directory)}{session.temporary ? "" : "?"}</>}</h1>
    <div className="session-metadata">
      {branch && <WorkspaceBranch branch={branch} />}
      <span><Icon icon={ComputerTerminal01Icon} size={14} />{workspaceAccess.label(directory)}</span>
    </div>
  </header>

  const controls = (runner?.team || (childTask && openDelegation)) && <div className="chat-controls composer-shelf" role="group" aria-label="Chat controls">
    <div className="chat-control-actions">
      {childTask && openDelegation && <Button type="button" size="xs" variant="ghost" onClick={() => openDelegation(childTask.parentThreadId)}>Open parent chat</Button>}
      {runner?.team && <TeamPanel access={runner.team} threadId={session.id} />}
    </div>
  </div>

  const localQueueHeld = Boolean(queued && (queued.held || (!running &&
    (runner?.queueFollowUp || !sameTarget || lastTurn?.id !== queued.afterTurn || lastTurn.runState !== "completed"))))
  const draftStatus = mentionsCurrentComputer ? "Choose a different computer to delegate." : deviceMention && !allowDelegation ? "Send a turn in a supported parent chat before delegating." : undefined
  const reviewDelegation = Boolean(deviceMention && allowDelegation)
  const composer = historyOnlyAcp ? <div className="composer-position">
    <Button type="button" variant="outline" disabled={!continueSource || sourceLoading || Boolean(sourceError)} onClick={continueSource}>Continue in a new Helios session</Button>
  </div> : <div className="composer-position">
    {runtimeRequests}
    {childTask && !session.turns.length && <p role="status" className="mb-2 text-xs text-muted-foreground">{childTask.error ?? `Delegated task is ${childTask.state}.`}</p>}
    {draftStatus && <p role="status" className="mb-2 text-xs text-muted-foreground">{draftStatus}</p>}
    {controls}
    {delegation && runner && <DelegationDialog key={delegation.draft} runner={runner} projectId={commandComputer?.projectId ?? ""} threadId={session.id}
      computerId={delegation.computerId} modelId={memberModel && modelRunsOn(memberModel, delegation.computerId) ? memberModel : undefined}
      task={delegation.task} open={delegation.open && delegation.computerId !== currentComputerId}
      close={() => setDelegation({ ...delegation, open: false })}
      complete={() => {
        if (session.draft === delegation.draft) edit({ draft: "" })
        setDelegation(undefined)
      }}
      restoreFocus={() => form.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus()} />}
    <QueuedFollowUps items={queued ? [{ id: queued.afterTurn, prompt: queued.prompt, state: localQueueHeld ? "held" : "waiting" }] : []}
      resumeLabel="Restore" change={async input => {
        if (!queued || input.id !== queued.afterTurn) throw new Error("This follow-up is no longer queued")
        if (input.action === "resume") {
          if (running || session.draft.trim() || files.length) throw new Error("Wait for the turn to finish and clear the composer before restoring this message.")
          edit({ draft: queued.prompt, queued: undefined })
        } else if (input.action === "edit") edit({ queued: { ...queued, prompt: nativeCommandPrompt(input.prompt).trim() } })
        else edit({ queued: undefined })
      }} />
    <div className="chat-composer">
      <form ref={form} aria-label="Prompt composer" onDragEnter={event => {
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
        if (steering || attachments.busy || attachmentBlock) return
        if (submitSide) sideCommand?.select()
        else if (commands.submit && !deviceMention) commands.submit()
        else submit()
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
        <PromptMentions directory={directory} projectId={commandComputer?.projectId} computers={runner?.computers} currentComputerId={currentComputerId} computerName={delegationComputerName ?? runner?.computerName} aria-label="Prompt"
          commands={menuCommands} loadSkills={commandModel && commandModel?.capabilities?.skills && discoverSkills && skillModel ? loadSkills : undefined}
          autoFocus={empty}
          placeholder={empty ? sideChat ? "Ask about the parent chat…" : "Describe a change, ask a question, or paste an issue…" : "Send a follow-up…"}
          value={session.draft} readOnly={steering}
          onPasteFiles={canAttach ? incoming => { void attachments.add(incoming, true) } : undefined}
          change={draft => edit({ draft })}
          onKeyDown={(event) => {
            const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
            if (event.key !== "Enter" || event.shiftKey || event.altKey || composing) return
            const modified = event.metaKey || event.ctrlKey
            if (preferences.sendOn === "ctrlEnter" ? !modified : modified) return
            if (!canSubmit) return
            event.preventDefault()
            form.current?.requestSubmit()
          }} />
        <InputGroupAddon align="block-end" className="composer-toolbar" role="group" aria-label="Prompt controls">
          <InputGroupButton type="button" className="composer-attach" size="icon-sm" variant="ghost" disabled={!canAttach || attachments.busy}
            aria-label="Attach files" onClick={() => picker.current?.click()}><Icon icon={PlusSignIcon} /></InputGroupButton>
          {native ? nativeModes.length > 0 && <Select value={agentMode} disabled={running}
            onValueChange={value => edit({ mode: "build", agentMode: value })}>
            <SelectTrigger size="sm" className="composer-select" aria-label="Native mode and permissions"><SelectValue /></SelectTrigger>
            <SelectContent position="popper" className="[&_[data-slot=select-item]]:rounded-full"><SelectGroup>
              {nativeModes.map(mode => <SelectItem key={mode.id} value={mode.id}>{mode.name}</SelectItem>)}
            </SelectGroup>
            </SelectContent>
          </Select> : <Select value={commandModel ? session.mode : ""} disabled={running || !commandModel} onValueChange={mode => edit({ mode: mode as Mode, agentMode: undefined })}>
            <SelectTrigger size="sm" className="composer-select" aria-label="Agent mode"><SelectValue placeholder="Mode" /></SelectTrigger>
            <SelectContent position="popper" className="[&_[data-slot=select-item]]:rounded-full"><SelectGroup><SelectItem value="plan">Plan</SelectItem><SelectItem value="build">Build</SelectItem></SelectGroup></SelectContent>
          </Select>}
          {!native && <Select value={commandModel ? session.mode === "plan" ? "ask" : session.permission ?? "ask" : ""} disabled={running || session.mode === "plan" || !commandModel}
            onValueChange={permission => edit({ permission: permission as CodexPermission })}>
            <SelectTrigger size="sm" className="composer-select" aria-label="Codex permissions" aria-description={commandModel && session.mode === "plan" ? "Read-only Plan uses Ask permissions" : undefined}>
              <SelectValue placeholder="Permissions" />
            </SelectTrigger>
            <SelectContent position="popper" className="[&_[data-slot=select-item]]:rounded-full"><SelectGroup>
              <SelectItem value="ask" aria-description="Use workspace access and ask before going outside it">Ask</SelectItem>
              <SelectItem value="auto" aria-description="Use workspace access without prompting for escalation">Auto (sandboxed)</SelectItem>
              <SelectItem value="full" aria-description="Run without workspace or network sandboxing">Full access</SelectItem>
            </SelectGroup></SelectContent>
          </Select>}
          <span className="ms-auto" aria-hidden="true" />
          {maySteer && !submitSide && session.draft.trim() && <Button size="xs" type="button" variant="ghost" disabled={steering} onClick={sendLive}>Send live</Button>}
          <ModelPicker usage={runner?.usage} inline models={models} model={memberModel} disabled={running}
            fast={Boolean(selectedModel?.supportsFast && (session.fast ?? selectedModel.defaultFast))}
            label="Select model" onAgentSettings={openAgentSettings} choose={modelId => { if (modelId && modelId !== session.modelId) chooseModel(modelId) }} effort={{ preferred: session.reasoningEffort, choose: reasoningEffort => edit({ reasoningEffort }) }} />
          {(!running || canSubmit) && <InputGroupButton className="composer-action" size="icon-sm" variant={running ? "secondary" : "default"} type="submit" disabled={!canSubmit}
            aria-label={reviewDelegation ? "Review delegation" : canQueue && !submitSide && !commands.submit ? "Send follow-up" : "Send prompt"}
            aria-description={!runner ? "Runner disconnected" : undefined}><Icon icon={ArrowUp02Icon} /></InputGroupButton>}
          {running && <InputGroupButton className="composer-action" size="icon-sm" variant="default" aria-label="Stop turn" onClick={stop}><Icon icon={StopIcon} /></InputGroupButton>}
        </InputGroupAddon>
      </form>
    </div>
  </div>

  if (empty) return <div className="session-start">
    <div className="session-start-content">
      {identity}
      {composer}
    </div>
  </div>

  const canDecide = runner && commandModel?.capabilities?.readOnlyPlan && participantReady && !running && lastTurn && !lastTurn.error && !lastTurn.stopped && lastTurn.id !== session.dismissedPlanTurnId
  const ready = sessionStatus(session, running).tone === "success"
  return <div className="assistant-thread">
    <div className="conversation-viewport" data-fade-top={!atTop || undefined}>
    <div className="conversation-scroll" role="region" aria-label={session.title} tabIndex={0} ref={scroller} {...events}>
      <div className="conversation-content" ref={transcript}>
        <MessageFiles.Provider value={remoteSource ? undefined : messageFiles}><SourceImageContext.Provider value={remoteSource ? sourceImage ?? unavailableSourceImage : undefined}>
        <MentionComputerName.Provider value={delegationComputerName ?? runner?.computerName}><ConversationTimeline turns={session.turns} running={running} approvalActivity={approvalActivity} sourceChat={Boolean(session.importInfo)} monochrome={sideChat} readAttachment={runner?.readAttachment} editFrom={native && !running && !session.importInfo ? editFrom : undefined}
          planDecision={canDecide ? plan => <PlanDecision key={lastTurn.id} disabled={!participantReady || updatingFiles}
            implement={() => void send(`PLEASE IMPLEMENT THIS PLAN:\n${plan}`, "build")}
            revise={feedback => void send(`Please revise the proposed plan.\n\n${feedback}`, "plan")}
            cancel={() => edit({ dismissedPlanTurnId: lastTurn.id })} /> : undefined} /></MentionComputerName.Provider>
        </SourceImageContext.Provider></MessageFiles.Provider>
        {openDelegation && runner?.delegations && <DelegationResults access={runner.delegations} tasks={childTasks} open={openDelegation} models={runner.models} computerName={delegationComputerName} />}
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
              <CollapsibleContent><pre className="tool-output" tabIndex={0} aria-label="Error details">{sourceError}</pre></CollapsibleContent>
            </Collapsible>
          </div>
        </MessageContent></Message>}
        {ready && changeCount > 0 && <div className="review-summary">
          <Icon icon={GitPullRequestIcon} />
          <div><strong>Changes ready to review</strong><p>{changeCount} {changeCount === 1 ? "file" : "files"} changed</p></div>
          <Button size="sm" variant="outline" onClick={reviewChanges}>View changes</Button>
        </div>}
      </div>
    </div>
    </div>
    <div className="conversation-footer" ref={footer}>
    <div className="latest-action" data-at-latest={atLatest || undefined}>
      <Button type="button" size={unread || running ? "sm" : "icon-sm"} tabIndex={atLatest ? -1 : 0} onClick={latest}
        aria-label={unread ? "New message. Scroll to latest message" : "Scroll to latest message"}>
        <Icon icon={ArrowDown02Icon} />{unread && <span>New message</span>}
        {running && !atLatest && (waitingForApproval ? <Icon icon={HelpCircleIcon} /> : <HeliosMark cubesOnly size={30} decorative loading monochrome={sideChat} />)}
      </Button>
    </div>
    {composer}
    </div>
  </div>
}
