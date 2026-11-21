import { accountDevice } from "@/shared/devices"
import { AlertCircleIcon, ArrowDown02Icon, ArrowUp02Icon, ArrowUpRight01Icon, ComputerTerminal01Icon, Folder01Icon, GitPullRequestIcon, ReloadIcon, StopIcon } from "@hugeicons/core-free-icons"
import { useChatScroll } from "./use-chat-scroll"
import { useContext, useEffect, useState } from "react"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { useWorkspaceAccess } from "@/features/hub/workspace-access"
import { MessageFiles } from "./message-text"
import { SourceImageContext } from "./chat-image"
import { PromptMentions } from "./prompt-mentions"
import { TeamPanel } from "./team-panel"
import { ParticipantPicker, useParticipants } from "./participant-picker"
import type { ReactNode } from "react"
import { HeliosMark } from "@/components/helios-mark"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ActivityRow } from "@/components/ui/activity-row"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Message, MessageContent } from "@/components/ui/message"
import { Spinner } from "@/components/ui/spinner"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/workspace-branch"
import { InputGroupAddon, InputGroupButton } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ModelPicker } from "@/components/model-picker"
import { usePreferences } from "@/shared/preferences"
import type { Mode, WorkspaceRunner } from "@/shared/runner"
import { PlanDecision } from "./plan-view"
import { ConversationTimeline } from "./timeline"
import { projectName, sessionStatus } from "@/features/sessions"
import type { Session } from "@/features/sessions"

const unavailableSourceImage = async (): Promise<string> => { throw new Error("Source image unavailable") }

type Props = {
  computer?: import("@/shared/hosts").WorkspaceComputer
  directory: string
  branch?: string
  session: Session
  runner?: WorkspaceRunner
  running: boolean
  loading: boolean
  sourceGaps?: string[]
  sourceImage?: (path: string) => Promise<string>
  sourceError?: string
  sourceLoading?: boolean
  retrySource?: () => void
  updatingFiles: boolean
  changeCount: number
  runtimeRequests?: ReactNode
  recent: ReactNode
  edit: (update: Partial<Session>) => void
  send: (prompt: string, mode?: Mode) => Promise<void>
  stop: () => void
  reviewChanges: () => void
}

export function AssistantWorkspace({ computer, directory, branch, session, runner, running, loading, sourceGaps, sourceImage, sourceError, sourceLoading, retrySource, updatingFiles, changeCount, runtimeRequests, recent, edit, send, stop, reviewChanges }: Props) {
  const messageFiles = useContext(MessageFiles)
  const workspaceAccess = useWorkspaceAccess()
  const { preferences } = usePreferences()
  const empty = session.turns.length === 0 && !session.importInfo
  const lastTurn = session.turns.at(-1)
  const replyIndex = lastTurn?.parts.reduce((last, part, index) =>
    part.type === "text" && part.phase !== "reasoning" && part.text.trim() ? index : last, -1) ?? -1
  const reply = lastTurn && replyIndex >= 0 ? `${lastTurn.id}:${replyIndex}` : undefined
  const { scroller, transcript, footer, atLatest, atTop, unread, latest, events } = useChatScroll(session.id, empty, reply)
  const participants = useParticipants(session.importInfo ? undefined : runner?.participants, session.id, running)
  const accountHost = computer?.kind === "device" ? computer.id : undefined
  const accountModels = (runner?.models ?? []).filter(model => !computer || accountDevice(model.id.split("/")[0])?.hostId === accountHost)
  const members = participants.members.filter(member => !computer || member.runtimeHostId === accountHost)
  const member = members.find(member => member.id === session.participantId) ?? members[0]
  const selectedId = member?.id
  const remoteSource = Boolean(session.importInfo?.sourceHost && session.importInfo.sourceHost !== "local")
  const nativeId = session.importInfo?.nativeId ?? member?.nativeId
  const [openError, setOpenError] = useState("")
  const models = member ? accountModels.filter(model => model.id.startsWith(`${member.accountId}/`)) : accountModels
  const selectedModel = models.find(model => model.id === session.modelId) ?? models.find(model => model.id === member?.modelId) ?? models[0]
  const memberModel = selectedModel?.id
  const efforts = selectedModel?.reasoningEfforts
  const reasoning = session.reasoningEffort && efforts?.includes(session.reasoningEffort) ? session.reasoningEffort : selectedModel?.defaultReasoningEffort
  useEffect(() => {
    if (running || participants.loading || participants.error || !runner?.participants || !memberModel) return
    if (session.participantId !== selectedId || session.modelId !== memberModel) edit({ participantId: selectedId, modelId: memberModel, reasoningEffort: undefined })
  }, [running, participants.loading, participants.error, runner, selectedId, memberModel, session.participantId, session.modelId, edit])
  const executionHost = runner?.remoteExecutionHost?.(directory, session.id, selectedId, memberModel, computer) ?? "This computer"
  const participantReady = !runner?.participants || (!participants.loading && !participants.error && !!memberModel && session.modelId === memberModel && session.participantId === selectedId)
  const canSend = !!runner && participantReady && !running && !updatingFiles && !!session.draft.trim()

  const identity = <header className="thread-heading">
    <HeliosMark cubesOnly size={88} loading={loading || running} />
    <h1>Start a session</h1>
    <div className="session-metadata">
      <span title={directory}><Icon icon={Folder01Icon} size={15} />{projectName(directory)}</span>
      {branch && <WorkspaceBranch branch={branch} />}
      <span><Icon icon={ComputerTerminal01Icon} size={14} />{workspaceAccess.label(directory)}</span>
    </div>
  </header>

  const openInCodex = !empty && nativeId && !remoteSource ? <Button asChild variant="ghost" size="xs">
    <a className="open-in-codex" aria-label="Open in Codex" title="Open in Codex" href={`codex://threads/${encodeURIComponent(nativeId)}`} onClick={event => {
      if (!isTauri()) return
      event.preventDefault()
      setOpenError("")
      void invoke("open_codex_thread", { id: nativeId }).catch(() => setOpenError("Could not open Codex. Check that the desktop app is installed and try again."))
    }}><Icon icon={ArrowUpRight01Icon} />Open in Codex</a>
  </Button> : null
  const openNotice = openError && <p role="alert" className="wrap-anywhere text-xs text-destructive">{openError}</p>
  const actions = (runner?.team || openInCodex) && <div className="chat-control-actions">
    {runner?.team && <TeamPanel access={runner.team} threadId={session.id} members={participants.members} />}
    {openInCodex}
  </div>
  const controls = (runner?.participants || actions) && <div className="chat-controls composer-shelf" role="group" aria-label="Chat controls">
    {runner?.participants && <ParticipantPicker access={runner.participants} threadId={session.id} members={members} selected={selectedId} models={accountModels}
      disabled={running || updatingFiles || participants.loading || Boolean(participants.error)} added={participants.setMembers}
      choose={member => edit({ participantId: member.id, modelId: member.modelId, reasoningEffort: undefined })} />}
    {actions}
  </div>

  const composer = session.importInfo ? <div className="composer-position">
    {openNotice}
    <div className="chat-controls justify-end">
      <p className="composer-meta">{session.importInfo.sourceName || "Codex"} chat · {sourceError && remoteSource ? "Source unavailable" : "History only"}{remoteSource && " · Native ownership unverified"}</p>
      {openInCodex}
    </div>
  </div> : <div className="composer-position">
    {participants.loading && <p role="status" className="mb-2 text-xs text-muted-foreground">Loading participants…</p>}
    {participants.error && <p role="alert" className="mb-2 text-sm text-destructive">
      {participants.error}<Button type="button" variant="outline" size="xs" onClick={participants.retry}>Retry</Button>
    </p>}
    {runner?.participants && !participants.loading && !models.length && <p className="mb-2 text-xs text-muted-foreground">No models available for the selected account. Check its connection in Settings → Agents.</p>}
    {openNotice}
    {runtimeRequests}
    {controls}
    <div className="chat-composer">
      <form aria-label="Prompt composer" onSubmit={(event) => {
        event.preventDefault()
        if (canSend) void send(session.draft)
      }}>
        <PromptMentions directory={directory} computers={runner?.computers} rows={2} aria-label="Prompt"
          placeholder={empty ? "Describe a change, ask a question, or paste an issue…" : "Send a follow-up…"}
          className="composer-input" value={session.draft}
          change={(draft) => edit({ draft })}
          onKeyDown={(event) => {
            const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
            if (event.key !== "Enter" || event.shiftKey || event.altKey || composing) return
            const modified = event.metaKey || event.ctrlKey
            if (preferences.sendOn === "ctrlEnter" ? !modified : modified) return
            if (!canSend) return
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }} />
        <InputGroupAddon align="block-end" className="composer-toolbar" role="group" aria-label="Prompt controls">
          <Select value={session.mode} disabled={running} onValueChange={(mode) => edit({ mode: mode as Mode })}>
            <SelectTrigger size="sm" className="composer-select" aria-label="Agent mode"><SelectValue /></SelectTrigger>
            <SelectContent position="popper"><SelectGroup><SelectItem value="plan">Plan</SelectItem><SelectItem value="build">Build</SelectItem></SelectGroup></SelectContent>
          </Select>
          <ModelPicker inline models={models} model={memberModel} disabled={running}
            label="Select model" choose={(modelId) => {
              if (modelId !== session.modelId) edit({ modelId, reasoningEffort: undefined })
            }} />
          {!!efforts?.length && <Select value={reasoning ?? ""} disabled={running}
            onValueChange={(reasoningEffort) => edit({ reasoningEffort })}>
            <SelectTrigger size="sm" className="composer-select composer-reasoning" aria-label={reasoning ? `Reasoning effort: ${reasoning}` : "Reasoning effort"}>
              <SelectValue placeholder="Reasoning" />
            </SelectTrigger>
            <SelectContent side="top" position="popper">
              <SelectGroup>{efforts.map(effort => <SelectItem key={effort} value={effort} className="capitalize">{effort}</SelectItem>)}</SelectGroup>
            </SelectContent>
          </Select>}
          <span className="composer-execution" title={`Execution on ${executionHost}`}>
            <Icon icon={ComputerTerminal01Icon} size={14} /><span className="truncate">{running ? "Running on" : "Runs on"} {executionHost}</span>
          </span>
          {running
            ? <InputGroupButton className="composer-action" size="icon-sm" variant="secondary" aria-label="Stop turn" title="Stop turn" onClick={stop}><Icon icon={StopIcon} /></InputGroupButton>
            : <InputGroupButton className="composer-action" size="icon-sm" variant="default" type="submit" disabled={!canSend}
                title={runner ? "Send prompt" : "Runner disconnected"} aria-label="Send prompt"><Icon icon={ArrowUp02Icon} /></InputGroupButton>}
        </InputGroupAddon>
      </form>
    </div>
    {!runner && <p className="composer-meta">Runner disconnected</p>}
  </div>

  if (empty) return <div className="session-start">
    <div className="session-start-content">
      {identity}
      {composer}
      {recent}
    </div>
  </div>

  const canDecide = runner && !session.importInfo && !running && lastTurn && !lastTurn.error && !lastTurn.stopped && lastTurn.id !== session.dismissedPlanTurnId
  const ready = sessionStatus(session, running).tone === "success"
  return <div className="assistant-thread">
    <div className="conversation-viewport" data-fade-top={!atTop || undefined}>
    <div className="conversation-scroll" role="region" aria-label={session.title} tabIndex={0} ref={scroller} {...events}>
      <div className="conversation-content" ref={transcript}>
        {!!sourceGaps?.length && <Alert className="mb-4"><Icon icon={AlertCircleIcon} /><AlertTitle>Source history has limitations</AlertTitle><AlertDescription><ul className="list-disc pl-4">{sourceGaps.map((gap,index)=><li key={index}>{gap}</li>)}</ul></AlertDescription></Alert>}
        <MessageFiles.Provider value={remoteSource ? undefined : messageFiles}><SourceImageContext.Provider value={remoteSource ? sourceImage ?? unavailableSourceImage : undefined}>
        <ConversationTimeline turns={session.turns} running={running} sourceChat={Boolean(session.importInfo)}
          planDecision={canDecide ? plan => <PlanDecision key={lastTurn.id} disabled={!participantReady || updatingFiles}
            implement={() => void send(`PLEASE IMPLEMENT THIS PLAN:\n${plan}`, "build")}
            revise={feedback => void send(`Please revise the proposed plan.\n\n${feedback}`, "plan")}
            cancel={() => edit({ dismissedPlanTurnId: lastTurn.id })} /> : undefined} />
        </SourceImageContext.Provider></MessageFiles.Provider>
        {sourceLoading && !session.turns.length && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner className="motion-reduce:animate-none" />Loading conversation…</p>}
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
      <Button type="button" size={unread || running ? "sm" : "icon-sm"} variant="outline" tabIndex={atLatest ? -1 : 0} onClick={latest}
        aria-label={`${unread ? "New message. " : ""}${running ? "Agent is working. " : ""}Scroll to latest message`}>
        <Icon icon={ArrowDown02Icon} />{unread && <span>New message</span>}
        {running && !atLatest && <HeliosMark size={23} decorative loading />}
      </Button>
    </div>
    {composer}
    </div>
  </div>
}
