import { accountDevice } from "@/shared/devices"
import { AlertCircleIcon, ArrowDown02Icon, ArrowUp02Icon, ComputerTerminal01Icon, Folder01Icon, GitPullRequestIcon, ReloadIcon, StopIcon } from "@hugeicons/core-free-icons"
import { useChatScroll } from "./useChatScroll"
import { useCallback, useContext, useEffect, useState } from "react"
import { useToast } from "@/components/ui/toast"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { Participant } from "@/shared/participants"
import { useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { MessageFiles } from "./MessageText"
import { SourceImageContext } from "./ChatImage"
import { PromptMentions } from "./PromptMentions"
import { useComposerCommands } from "./useComposerCommands"
import { TeamPanel } from "./TeamPanel"
import { ParticipantPicker, useParticipants } from "./ParticipantPicker"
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
import type { Mode, SendPrompt, WorkspaceRunner } from "@/shared/runner"
import { PlanDecision } from "./PlanView"
import { ConversationTimeline } from "./ConversationTimeline"
import { projectName, sessionStatus } from "@/features/Sessions"
import type { Session } from "@/features/Sessions"

const unavailableSourceImage = async (): Promise<string> => { throw new Error("Source image unavailable") }

type Props = {
  computer?: import("@/shared/hosts").WorkspaceComputer
  teamComputer?: Props["computer"]
  directory: string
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
  recent: ReactNode
  edit: (update: Partial<Session>) => void
  send: SendPrompt
  editFrom?: (turnId: string) => void
  stop: () => void
  reviewChanges: () => void
  createSideChat?: (prompt: string, modelId?: string) => void
  isSideChat?: boolean
}

export function AssistantWorkspace({ computer, teamComputer = computer, directory, branch, session, runner, running, loading, openAgentSettings, continueSource, sourceAccountId, sourceImage, sourceError, sourceLoading, retrySource, updatingFiles, changeCount, runtimeRequests, recent, edit, send, editFrom, stop, reviewChanges, createSideChat, isSideChat }: Props) {
  const messageFiles = useContext(MessageFiles)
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
  const participants = useParticipants(runner?.participants, session.id, running)
  const accountHost = computer?.kind === "device" ? computer.id : undefined
  const accountModels = (runner?.models ?? []).filter(model => !computer || accountDevice(model.id.split("/")[0])?.hostId === accountHost).filter(model => computer?.kind !== "executor" || !model.providerKind || model.providerKind === "codex")
  const members = participants.members.filter(member => !computer || member.runtimeHostId === accountHost)
  const toast = useToast()
  const [handoff, setHandoff] = useState<{ modelId: string; candidates: Participant[] }>()
  const accountOf = (modelId?: string) => modelId?.split("/")[0]
  const account = accountOf(session.modelId)
  const historyOnlyAcp = sourceOnly && session.importInfo?.providerKind !== undefined && session.importInfo.providerKind !== "codex"
  const originalSelected = sourceOnly && !historyOnlyAcp && !session.participantId && (!account || account === sourceAccountId)
  const matching = members.filter(member => member.accountId === account)
  const member = members.find(member => member.id === session.participantId && (!account || member.accountId === account)) ??
    (!originalSelected && matching.length === 1 ? matching[0] : undefined)
  const selectedId = member?.id
  const models = accountModels
  const selectedModel = models.find(model => model.id === session.modelId) ??
    (!session.modelId && !originalSelected ? models.find(model => model.id === member?.modelId) : undefined)
  const memberModel = selectedModel?.id
  useEffect(() => {
    if (originalSelected || historyOnlyAcp || running || participants.loading || participants.error || !runner?.participants || !selectedId) return
    if (session.participantId !== selectedId || (!session.modelId && memberModel)) edit({ participantId: selectedId, modelId: session.modelId ?? memberModel })
  }, [originalSelected, historyOnlyAcp, running, participants.loading, participants.error, runner, selectedId, memberModel, session.participantId, session.modelId, edit])
  const executionHost = runner?.remoteExecutionHost?.(directory, session.id, selectedId, memberModel ?? (originalSelected ? models.find(model => accountOf(model.id) === sourceAccountId)?.id : undefined), computer) ?? "This computer"
  const originalAvailable = Boolean(sourceAccountId && accountModels.some(model => accountOf(model.id) === sourceAccountId) && runner?.resumeSource)
  const participantReady = !historyOnlyAcp && (originalSelected ? originalAvailable :
    !runner?.participants || (!participants.loading && !participants.error && !!memberModel && (Boolean(selectedId) || matching.length === 0)))
  async function chooseModel(modelId: string, candidate?: Participant) {
    const target = accountOf(modelId)
    const candidates = members.filter(member => member.accountId === target)
    if (!candidate && candidates.length > 1 && !candidates.some(member => member.id === selectedId)) {
      setHandoff({ modelId, candidates })
      return
    }
    const current = candidate ?? candidates.find(member => member.id === selectedId) ?? candidates[0]
    let participantId = current?.id
    if (!participantId && session.importInfo && target !== sourceAccountId && runner?.participants) {
      const id = crypto.randomUUID()
      const label = models.find(model => model.id === modelId)?.provider ?? "Agent"
      const names = new Set(members.map(member => member.name.toLowerCase()))
      let name = label
      for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = `${label} ${suffix}`
      try { participants.setMembers(await runner.participants.add({ id, threadId: session.id, name, modelId })); participantId = id }
      catch (error) { toast(String(error), true); return }
    }
    edit({ modelId, participantId, ...(target !== account ? { agentMode: undefined, reasoningEffort: undefined, fast: undefined } : {}) })
  }
  const native = selectedModel?.providerKind === "cursor" || selectedModel?.providerKind === "antigravity"
  const nativeModes = selectedModel?.capabilities?.modes ?? []
  const agentMode = nativeModes.some(mode => mode.id === session.agentMode) ? session.agentMode : undefined
  const canRun = !!runner && participantReady && !running && !updatingFiles
  const sideChat = Boolean(isSideChat || session.parentThreadId)
  const commands = useComposerCommands({ session, model: selectedModel, hasModels: models.length > 0, canRun, running, edit, send,
    createSideChat: createSideChat && (prompt => createSideChat(prompt, memberModel ?? models[0]?.id)),
    nativeCommands: !native && Boolean(runner?.skills) && computer?.kind !== "executor" })
  const canSend = (!native && Boolean(commands.submit)) || (canRun && !!session.draft.trim())
  const discoverSkills = runner?.skills
  const skillModel = memberModel ?? models[0]?.id
  const skillComputer = computer?.id
  const loadSkills = useCallback(() => discoverSkills!(session.id, skillModel!, skillComputer), [discoverSkills, session.id, skillModel, skillComputer])
  const [steering, setSteering] = useState(false)
  const maySteer = !!runner?.steer && selectedModel?.capabilities?.steer && running && lastTurn?.runState === "running" &&
    !session.draft.trimStart().startsWith("/") && !lastTurn.steers?.some(steer => steer.state === "sending")
  const mayQueue = (native || runner?.queueFollowUp) && running && (lastTurn?.runState === "running" || lastTurn?.runState === "starting") && !!memberModel
  const agentCommands = session.turns.filter(turn => turn.participantId === selectedId && turn.providerKind === selectedModel?.providerKind).at(-1)?.commands ?? selectedModel?.capabilities?.commands ?? []
  const commandMatches = native && /^\/[\w-]*$/.test(session.draft) ? agentCommands.filter(command => command.name.startsWith(session.draft.slice(1))) : []
  const queued = session.queued
  const sameTarget = queued?.modelId === memberModel && queued?.computerId === computer?.id &&
    queued?.participantId === selectedId && queued?.agentMode === agentMode
  useEffect(() => {
    if (runner?.queueFollowUp || !queued || queued.held || !sameTarget || !participantReady || updatingFiles || running || lastTurn?.id !== queued.afterTurn || lastTurn.runState !== "completed") return
    edit({ queued: undefined })
    void send(queued.prompt, undefined, undefined, true)
  }, [queued, sameTarget, participantReady, updatingFiles, running, lastTurn, edit, send, runner])
  function submit() {
    if (canSend) void send(session.draft)
    else if (maySteer && !steering && session.draft.trim() && lastTurn && runner?.steer) {
      const draft = session.draft
      setSteering(true)
      void runner.steer({ id: crypto.randomUUID(), runId: lastTurn.id, prompt: draft.trim() }).then(() => {
        edit({ draft: "" })
      }, error => toast(String(error), true)).finally(() => setSteering(false))
    } else if (mayQueue && !steering && session.draft.trim() && !queued && lastTurn) {
      const prompt = session.draft.trim()
      if (!runner?.queueFollowUp) {
        edit({ draft: "", queued: { prompt, afterTurn: lastTurn.id, modelId: memberModel!, computerId: computer?.id, participantId: selectedId, agentMode } })
        return
      }
      setSteering(true)
      void runner.queueFollowUp(crypto.randomUUID(), lastTurn.id, prompt).then(() => edit({ draft: "" }),
        error => toast(String(error), true)).finally(() => setSteering(false))
    }
  }

  const identity = <header className="thread-heading">
    <HeliosMark cubesOnly size={88} loading={loading || running} monochrome={sideChat} />
    <h1>{sideChat ? "Side chat" : "Start a session"}</h1>
    <div className="session-metadata">
      <span title={directory}><Icon icon={Folder01Icon} size={15} />{projectName(directory)}</span>
      {branch && <WorkspaceBranch branch={branch} />}
      <span><Icon icon={ComputerTerminal01Icon} size={14} />{workspaceAccess.label(directory)}</span>
    </div>
  </header>

  const controls = (runner?.participants || runner?.team) && <div className="chat-controls composer-shelf" role="group" aria-label="Chat controls">
    {runner?.participants && <ParticipantPicker access={runner.participants} threadId={session.id} members={members} selected={selectedId} models={accountModels}
      disabled={running || updatingFiles || participants.loading || Boolean(participants.error)} added={participants.setMembers}
      chooseOriginal={sourceOnly ? () => edit({ participantId: undefined, modelId: undefined }) : undefined}
      choose={member => edit({ participantId: member.id, modelId: member.modelId, agentMode: undefined })} />}
    {runner?.team && <div className="chat-control-actions"><TeamPanel access={runner.team} threadId={session.id} members={participants.members} computerId={teamComputer?.available === false ? undefined : teamComputer?.id ?? (runner.computerFor ? undefined : member?.runtimeHostId ?? "local")} /></div>}
  </div>

  const blocked = runner?.modelCatalogReady !== false && !participants.loading && !sourceLoading && !loading && (originalSelected && !originalAvailable
    ? "The original session is unavailable. Select another agent to reply."
    : !historyOnlyAcp && runner?.participants && !memberModel && session.modelId
      ? "The selected model is unavailable on this computer. Choose a model." : undefined)
  const composer = historyOnlyAcp ? <div className="composer-position">
    <Button type="button" variant="outline" disabled={!continueSource || sourceLoading || Boolean(sourceError)} onClick={continueSource}>Continue in a new Helios session</Button>
  </div> : <div className="composer-position">
    {runtimeRequests}
    {blocked && <p role="status" className="mb-2 text-xs text-muted-foreground">{blocked}</p>}
    {participants.error && <Button type="button" variant="outline" size="xs" onClick={participants.retry}>Retry agent connection</Button>}
    <Dialog open={Boolean(handoff)} onOpenChange={open => { if (!open) setHandoff(undefined) }}>
      <DialogContent><DialogHeader><DialogTitle>Choose a participant</DialogTitle></DialogHeader>
        {handoff?.candidates.map(member => <Button key={member.id} variant="outline" onClick={() => { void chooseModel(handoff.modelId, member); setHandoff(undefined) }}>{member.name}</Button>)}
      </DialogContent>
    </Dialog>
    {controls}
    <div className="chat-composer">
      {queued && <div className="flex items-center gap-2 px-3 pt-2 text-xs">
        <span className="flex-1 truncate" title={queued.prompt}>Queued · {queued.prompt}</span>
        {!running && <Button type="button" size="xs" variant="ghost" onClick={() => edit({ draft: queued.prompt, queued: undefined })}>Restore to composer</Button>}
        <Button type="button" size="xs" variant="ghost" onClick={() => edit({ queued: undefined })}>Remove</Button>
      </div>}
      {!!commandMatches.length && <div className="flex flex-wrap gap-1 px-3 pt-2" aria-label="Available agent commands">
        {commandMatches.slice(0, 12).map(command => <Button key={command.name} type="button" size="xs" variant="ghost" title={command.description}
          onClick={() => edit({ draft: `/${command.name} ` })}>/{command.name}</Button>)}
      </div>}
      <form aria-label="Prompt composer" onSubmit={(event) => {
        event.preventDefault()
        if (!native && commands.submit) commands.submit()
        else submit()
      }}>
        <PromptMentions directory={directory} computers={runner?.computers} rows={2} aria-label="Prompt"
          commands={commands.items} loadSkills={!native && discoverSkills && skillModel && computer?.kind !== "executor" ? loadSkills : undefined}
          autoFocus={sideChat && empty}
          placeholder={empty ? sideChat ? "Ask about the parent chat…" : "Describe a change, ask a question, or paste an issue…" : "Send a follow-up…"}
          className="composer-input" value={session.draft} readOnly={steering}
          change={draft => edit({ draft })}
          onKeyDown={(event) => {
            const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
            if (event.key !== "Enter" || event.shiftKey || event.altKey || composing) return
            const modified = event.metaKey || event.ctrlKey
            if (preferences.sendOn === "ctrlEnter" ? !modified : modified) return
            if (!canSend && !(mayQueue && !queued && session.draft.trim())) return
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }} />
        <InputGroupAddon align="block-end" className="composer-toolbar" role="group" aria-label="Prompt controls">
          {native ? <Select value={agentMode ?? "__default"} disabled={running}
            onValueChange={value => edit({ mode: "build", agentMode: value === "__default" ? undefined : value })}>
            <SelectTrigger size="sm" className="composer-select" aria-label="Native agent mode" title="Uses the provider’s permissions"><SelectValue /></SelectTrigger>
            <SelectContent position="popper"><SelectItem value="__default">Provider default</SelectItem>
              {nativeModes.map(mode => <SelectItem key={mode.id} value={mode.id}>{mode.name} · Native</SelectItem>)}
            </SelectContent>
          </Select> : <Select value={session.mode} disabled={running} onValueChange={mode => edit({ mode: mode as Mode, agentMode: undefined })}>
            <SelectTrigger size="sm" className="composer-select" aria-label="Agent mode"><SelectValue /></SelectTrigger>
            <SelectContent position="popper"><SelectGroup><SelectItem value="plan">Read-only Plan</SelectItem><SelectItem value="build">Build</SelectItem></SelectGroup></SelectContent>
          </Select>}
          <ModelPicker inline models={models} model={memberModel} disabled={running}
            fast={Boolean(selectedModel?.supportsFast && (session.fast ?? selectedModel.defaultFast))}
            openPicker={commands.picker} closePicker={commands.closePicker}
            label="Select model" onAgentSettings={openAgentSettings} choose={modelId => { if (modelId && modelId !== session.modelId) void chooseModel(modelId) }} effort={{ preferred: session.reasoningEffort, choose: reasoningEffort => edit({ reasoningEffort }) }} />
          <span className="composer-execution" title={`Execution on ${executionHost}`}>
            <Icon icon={ComputerTerminal01Icon} size={14} /><span className="truncate">{running ? "Running on" : "Runs on"} {executionHost}</span>
          </span>
          {mayQueue && (maySteer || !queued) && <Button size="xs" type="submit" variant="ghost" disabled={steering || !session.draft.trim()}>{maySteer ? "Send live" : "Queue"}</Button>}
          {running
            ? <InputGroupButton className="composer-action" size="icon-sm" variant="default" aria-label="Stop turn" title="Stop turn" onClick={stop}><Icon icon={StopIcon} /></InputGroupButton>
            : <InputGroupButton className="composer-action" size="icon-sm" variant="default" type="submit" disabled={!canSend}
                title={runner ? "Send prompt" : "Runner disconnected"} aria-label="Send prompt"><Icon icon={ArrowUp02Icon} /></InputGroupButton>}
        </InputGroupAddon>
      </form>
    </div>
  </div>

  if (empty) return <div className="session-start">
    <div className="session-start-content">
      {identity}
      {composer}
      {recent}
    </div>
  </div>

  const canDecide = runner && !native && participantReady && !running && lastTurn && !lastTurn.error && !lastTurn.stopped && lastTurn.id !== session.dismissedPlanTurnId
  const ready = sessionStatus(session, running).tone === "success"
  return <div className="assistant-thread">
    <div className="conversation-viewport" data-fade-top={!atTop || undefined}>
    <div className="conversation-scroll" role="region" aria-label={session.title} tabIndex={0} ref={scroller} {...events}>
      <div className="conversation-content" ref={transcript}>
        <MessageFiles.Provider value={remoteSource ? undefined : messageFiles}><SourceImageContext.Provider value={remoteSource ? sourceImage ?? unavailableSourceImage : undefined}>
        <ConversationTimeline turns={session.turns} running={running} sourceChat={Boolean(session.importInfo)} monochrome={sideChat} editFrom={native && !running && !session.importInfo ? editFrom : undefined}
          planDecision={canDecide ? plan => <PlanDecision key={lastTurn.id} disabled={!participantReady || updatingFiles}
            implement={() => void send(`PLEASE IMPLEMENT THIS PLAN:\n${plan}`, "build")}
            revise={feedback => void send(`Please revise the proposed plan.\n\n${feedback}`, "plan")}
            cancel={() => edit({ dismissedPlanTurnId: lastTurn.id })} /> : undefined} />
        </SourceImageContext.Provider></MessageFiles.Provider>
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
        {running && !atLatest && <HeliosMark cubesOnly size={30} decorative loading monochrome={sideChat} />}
      </Button>
    </div>
    {composer}
    </div>
  </div>
}
