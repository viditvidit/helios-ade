import type { TurnReview } from "@/features/Sessions"
import { useLiveTurns } from "./liveTurns"
import { pendingTool, ToolActivity } from "./ToolActivity"
import { ReplyReview } from "../GenerativeUi/replyTargets"
import { PreviewLinkRun } from "@/shared/previewLinks"
import { orderedResponseParts, type ResponsePart } from "./orderedResponseParts"
import { visibleConversationTurns } from "@/shared/conversationHistory"
import { effortLabel } from "@/components/Models/ReasoningEffortSlider"
import { recordedModelName } from "@/shared/recordedModel"
import { participantLabel, participantDisplayLabel } from "@/shared/runtime"
import { delegationContinuationId, delegationWait, responseTurnRoots, type DelegationView } from "@/shared/delegation"
import { Fragment, memo, useContext, useEffect, useId, useMemo, useRef, useState } from "react"
import { useStableFn } from "./StableChatContexts"
import { AlertCircleIcon, ArrowRight01Icon, Edit03Icon, HelpCircleIcon, ReloadIcon } from "@hugeicons/core-free-icons"
import type { ComponentProps, ReactNode } from "react"
import { latestProposedPlan, PlanMessage } from "../Plans/PlanView"
import { MessageFiles, MessageText, messageAttachments } from "./MessageText"
import { StreamingReply } from "./MessageCode"
import { SelectableText } from "../Selection/SelectionToChat"
import { GenerativeUiChoicesSlot, GenerativeUiReply, withoutGenerativeUi } from "../GenerativeUi/send"
import { SourcePrompt } from "./SourcePrompt"
import { ChatImage, SourceImageContext } from "../Attachments/ChatImage"
import { ChatAttachments } from "../Attachments/ChatAttachments"
import { ImageGallery } from "../Attachments/ImageGallery"
import { OpenMedia } from "../Attachments/mediaContext"
import { ReplyMediaList } from "../Attachments/ReplyMediaList"
import { TurnFiles } from "./TurnFiles"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ElapsedTime } from "./ElapsedTime"
import { ActivityRow } from "./TranscriptActivity"
import { Button } from "@/components/ui/button"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { CopyButton } from "@/components/CopyButton"
import { Icon } from "@/components/ui/icon"
import { Message, MessageContent } from "@/components/ui/message"
import { usePreference } from "@/shared/PreferencesProvider"
import { AgentIcon } from "@/components/AgentIcon"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { SessionTime } from "@/features/Sessions"
import type { ToolPart, TranscriptPart, WorkspaceRunner } from "@/shared/runner"
import type { Turn } from "@/features/Sessions"
import { useWorkspaceAccess } from "@/features/Hub"
import type { ApprovalActivity } from "@/features/Hub"
import type { RunSteer } from "@/shared/runtime"

const messageActions = "flex items-center gap-0.5 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:has-[[data-copy-state]]:opacity-100"
const promptBubbleWidth = "data-[align=end]:max-w-[90%]"

export function visibleTimelineTurns(turns: readonly Turn[], partial: boolean) {
  return visibleConversationTurns(turns.filter(turn => !turn.replacesTurnId || !turn.pendingAdmission), partial)
}

function startupStatus({ contextStatus, parts, providerKind, runState }: Turn) {
  if (parts.length) return undefined
  if (contextStatus === "preparing") return "Preparing shared context…"
  if (contextStatus === "ready" && runState !== "running") return "Connecting participant…"
  return `Waiting for ${participantLabel(undefined, providerKind)}…`
}

type PlanAction = (markdown: string) => ReactNode

type RoutedPart = ResponsePart & { runId: string }
function ResponseParts({ parts, responseId, planDecision, activeRunId, status, needsInput, loading, monochrome, durationMs, runningSince, delegationStatus, renderDelegation, readAttachment }: {
  parts: RoutedPart[]; responseId: string; activeRunId?: string; planDecision?: PlanAction; status?: string; needsInput: boolean
  loading: boolean; monochrome: boolean; durationMs?: number; runningSince?: number
  delegationStatus?: string; renderDelegation?: (task: DelegationView) => ReactNode; readAttachment?: WorkspaceRunner["readAttachment"]
}) {
  const [expanded, setExpanded] = useState(false)
  const [choicesSlot, setChoicesSlot] = useState<HTMLDivElement | null>(null)
  const detailsId = useId()
  const hasWork = parts.some(part => part.type === "tool" || (part.type === "text" && part.phase === "reasoning" && part.text.trim()))
  const elapsed = durationMs !== undefined || runningSince !== undefined
  const timeLabel = elapsed ? <>{activeRunId ? "Working" : "Worked"} for <ElapsedTime durationMs={durationMs} runningSince={runningSince} /></> : undefined
  const header = delegationStatus ?? timeLabel ?? (activeRunId ? "Working" : "Work details")
  const decisionPart = planDecision && latestProposedPlan(parts.filter(part => part.runId === responseId))?.part
  const liveWork = usePreference(state => state.preferences.liveWork)
  // While collapsed, a running turn can show only its latest step and paragraph, or only its status.
  const quiet = activeRunId && !expanded && liveWork !== "verbose" ? liveWork : undefined
  const liveText = quiet === "summary" ? [...parts].reverse().find(part => part.type === "text" && part.runId === activeRunId && part.phase !== "reasoning" && part.text.trim()) : undefined
  const liveTools: ToolPart[] = []
  let liveRow: ReactNode
  const rows: ReactNode[] = []
  let tools: ToolPart[] = []
  let toolRunId = ""
  function flushTools() {
    if (!tools.length) return
    rows.push(<ToolActivity key={`tools-${toolRunId}-${tools[0].toolCallId ?? rows.length}`} parts={tools} live={activeRunId === toolRunId} expandWork={expanded ? undefined : () => setExpanded(true)} monochrome={monochrome} />)
    tools = []
  }
  for (const [index, part] of parts.entries()) {
    if (part.type === "text" && !part.text.trim()) continue
    if (part.runId !== toolRunId || part.type !== "tool") flushTools()
    if (part.type === "delegation") {
      rows.push(<Fragment key={part.task.id}>{renderDelegation?.(part.task)}</Fragment>)
      continue
    }
    if (quiet && part.runId === activeRunId && part.type !== "steer") {
      if (part.type === "tool") liveTools.push(part)
      else if (part === liveText) liveRow = <PreviewLinkRun.Provider key={`text-${index}`} value={part.runId}><SelectableText className="flex min-w-0 flex-col gap-2.5"><GenerativeUiReply.Provider value><PlanMessage text={part.text} /></GenerativeUiReply.Provider></SelectableText></PreviewLinkRun.Provider>
      continue
    }
    if (part.type === "tool") {
      if (expanded || activeRunId === part.runId) {
        toolRunId = part.runId
        tools.push(part)
      }
      continue
    }
    let content: ReactNode
    if (part.type === "steer") content = <PromptMessage turn={part.steer} readAttachment={readAttachment} delivery={part.steer.state} />
    else if (part.phase === "reasoning") {
      if (!expanded) continue
      content = <div className="border-s ps-3 text-xs text-muted-foreground"><MessageText text={part.text} /></div>
    } else content = <SelectableText className="flex min-w-0 flex-col gap-2.5"><GenerativeUiReply.Provider value><PlanMessage text={part.text} decision={part === decisionPart ? planDecision : undefined} /></GenerativeUiReply.Provider></SelectableText>
    rows.push(<PreviewLinkRun.Provider key={part.type === "steer" ? part.steer.id : `text-${index}`} value={part.runId}>{content}</PreviewLinkRun.Provider>)
  }
  flushTools()
  if (liveRow) rows.push(liveRow)
  if (liveTools.length) rows.push(<ToolActivity key="live-tools" parts={liveTools} live summary expandWork={() => setExpanded(true)} monochrome={monochrome} />)
  if (!rows.length && !elapsed && !activeRunId && !delegationStatus && !status && !hasWork) return null
  return <div className="flex min-w-0 flex-col gap-1">
    {(activeRunId || delegationStatus || status || hasWork) ? <div className="flex w-fit min-w-0 max-w-full">
      <ActivityRow label={header} aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpanded(open => !open)}
        leading={needsInput ? <Icon icon={HelpCircleIcon} size={16} /> : loading && <HeliosMark cubesOnly size={20} decorative loading monochrome={monochrome} />}
        trailing={<Icon icon={ArrowRight01Icon} className={expanded ? "rotate-90" : undefined} />} />
    </div> : elapsed && <span className="text-xs text-muted-foreground">{timeLabel}</span>}
    {status && <span role="status" className="text-xs text-muted-foreground">{status}</span>}
    <GenerativeUiChoicesSlot.Provider value={choicesSlot}>
      <div id={detailsId} className="flex min-w-0 flex-col gap-2.5 empty:hidden [&>:first-child>p:first-child]:mt-0! [&>:first-child>:first-child>p:first-child]:mt-0!">{rows}</div>
    </GenerativeUiChoicesSlot.Provider>
    <div ref={setChoicesSlot} className="mt-1.5 flex min-w-0 flex-col gap-3 empty:hidden" />
  </div>
}

const PromptMessage = memo(function PromptMessage({ turn, previousParts, sourceChat = false, readAttachment, resend, delivery }: {
  turn: Pick<Turn, "id" | "prompt" | "images" | "attachments" | "startedAt" | "skillNames" | "providerKind"> & { parts?: TranscriptPart[] }
  previousParts?: TranscriptPart[]
  sourceChat?: boolean
  readAttachment?: WorkspaceRunner["readAttachment"]
  resend?: (prompt: string) => Promise<void>
  delivery?: RunSteer["state"]
}) {
  const files = useContext(MessageFiles)
  const access = useWorkspaceAccess()
  const openInSidebar = useContext(OpenMedia)
  const sourceImage = useContext(SourceImageContext)
  const sidebar = usePreference(state => state.preferences.replyMediaOpenIn === "sidebar")
  const { body, images } = useMemo(() => messageAttachments(turn.prompt, turn.images, sourceChat), [turn.prompt, turn.images, sourceChat])
  const skillNames = useMemo(() => {
    if (turn.skillNames || !body.includes("/") || (turn.providerKind && turn.providerKind !== "codex")) return turn.skillNames
    // Older turns can identify slash skills from their recorded SKILL.md reads.
    return turn.parts?.flatMap(part => part.type === "tool" ? [part.name, ...(part.action?.targets ?? []), ...(part.locations ?? [])]
      .flatMap(target => [...target.matchAll(/[/\\]skills[/\\]([\w.:-]+)[/\\]SKILL\.md\b/g)].map(match => match[1])) : [])
  }, [turn.skillNames, turn.parts, turn.providerKind, body])
  const [revision, setRevision] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [selectedImage, setSelectedImage] = useState<number>()
  const attachedImages = (turn.attachments ?? []).filter(file => file.mimeType !== "text/plain")
  const gallery = [
    ...attachedImages.map(file => ({ source: file.hash, alt: file.name, attachment: file.mimeType, readAttachment })),
    ...images.map(image => ({ ...image, directory: files?.directory, clipboard: sourceChat })),
  ]

  async function submit(prompt: string) {
    if (!resend || saving) return
    setError("")
    setSaving(true)
    try { await resend(prompt); setRevision(undefined) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setSaving(false) }
  }

  function cancelEdit() {
    setRevision(undefined)
    setError("")
  }

  const editing = (resend || saving) && revision !== undefined
  return <Message align="end" className="group/prompt" data-chat-prompt-id={turn.id} tabIndex={-1}>
    <MessageContent className="gap-1">
      {turn.attachments && <ChatAttachments files={turn.attachments} read={readAttachment} onImageOpen={index => {
        const file = turn.attachments?.[index]
        if (!file || file.mimeType === "text/plain") return
        if (sidebar && openInSidebar) return openInSidebar({ file: { ...file, mimeType: file.mimeType } })
        setSelectedImage(attachedImages.indexOf(file))
      }} />}
      {images.length > 0 && <ul aria-label="Image attachments" className="flex flex-wrap justify-end gap-2">
        {images.map(({ source, alt }, index) => <li key={index} className="grid h-18 w-24 max-w-full place-items-center overflow-hidden rounded-lg border border-border/30 bg-card">
          <ChatImage directory={files?.directory} source={source} alt={alt} clipboard={sourceChat} thumbnail onOpen={() => {
            if (sidebar && openInSidebar) return openInSidebar({
              image: { source, alt, directory: files?.directory, clipboard: sourceChat, computerId: files?.rootForRun()?.computerId ?? access.id, access, readSourceImage: sourceImage },
            })
            setSelectedImage(attachedImages.length + index)
          }} />
        </li>)}
      </ul>}
      <ImageGallery images={gallery} selected={selectedImage} select={setSelectedImage} />
      {!editing && body.trim() && <Bubble align="end" variant="secondary" className={promptBubbleWidth}><BubbleContent className="select-text">
        {sourceChat || body.startsWith("PLEASE IMPLEMENT THIS PLAN:") ? <SourcePrompt text={body} previousParts={previousParts} skillNames={skillNames} /> : <MessageText text={body} inBubble skillNames={skillNames} />}
      </BubbleContent></Bubble>}
      {delivery && delivery !== "accepted" && <p role="status" className="self-end text-end text-xs text-muted-foreground">
        {delivery === "sending" ? "Sending follow-up…" : "Follow-up delivery uncertain"}
      </p>}
      {editing ? <form className="flex flex-col gap-1" onSubmit={event => {
        event.preventDefault()
        if (revision.trim() && revision.trim() !== turn.prompt.trim()) void submit(revision)
      }} onKeyDown={event => {
        if (event.key === "Escape" && !saving) { event.stopPropagation(); cancelEdit() }
      }}>
        <Bubble align="end" variant="secondary" className={promptBubbleWidth}><BubbleContent className="grid grid-cols-1 select-text">
          <span className="invisible col-start-1 row-start-1 min-h-0 min-w-0 [font:inherit] whitespace-pre-wrap wrap-anywhere" aria-hidden="true">{revision + "\u200b"}</span>
          <textarea className="col-start-1 row-start-1 min-h-0 min-w-0 w-full resize-none overflow-hidden border-0 bg-transparent p-0 [contain:inline-size] [font:inherit] whitespace-pre-wrap wrap-anywhere outline-none shadow-none" aria-label="Edit message" rows={1} autoFocus value={revision} onChange={event => setRevision(event.target.value)} />
        </BubbleContent></Bubble>
        <div className="flex justify-end gap-1">
          <Button type="button" size="xs" variant="ghost" disabled={saving} onClick={cancelEdit}>Cancel</Button>
          <Button type="submit" size="xs" disabled={saving || !revision.trim() || revision.trim() === turn.prompt.trim()}
            title="Replace this message and regenerate from here">Save and resend</Button>
        </div>
      </form> : <div className={`${messageActions} justify-end group-hover/prompt:opacity-100 group-focus-within/prompt:opacity-100`}>
        <SessionTime timestamp={turn.startedAt} absolute />
        {body.trim() && <CopyButton text={body} content="message" />}
        {resend && turn.prompt.trim() && <Button type="button" size="icon-xs" variant="ghost" aria-label="Edit message" disabled={saving} onClick={() => { setError(""); setRevision(turn.prompt) }} title="Edit message"><Icon icon={Edit03Icon} /></Button>}
        {resend && <Button type="button" size="icon-xs" variant="ghost" aria-label="Retry message" title="Retry message and regenerate from here" disabled={saving} onClick={() => void submit(turn.prompt)}><Icon icon={ReloadIcon} /></Button>}
      </div>}
      {error && <p role="alert" className="text-end text-xs text-destructive">{error}</p>}
    </MessageContent>
  </Message>
})

function conversationTurns(turns: Turn[], roots: Map<string, string>) {
  const groups: Turn[][] = []
  for (const turn of turns) {
    const root = roots.get(turn.id)
    const last = groups.at(-1)
    if (root !== turn.id && last && roots.get(last[0].id) === root) last.push(turn)
    else groups.push([turn])
  }
  return groups
}

type GroupProps = {
  segments: Turn[]; previousParts?: TranscriptPart[]; previousProvider?: Turn["providerKind"]; previousModelId?: string; models?: WorkspaceRunner["models"]; delegatedTurnId?: string
  active: boolean; latest: boolean; waiting: boolean; waitingForChild: boolean; sending: boolean; complete: boolean; status?: string; delegationStatus?: string
  returnedTask?: DelegationView; groupTasks: DelegationView[]; sourceChat: boolean; monochrome: boolean
  agent: ComponentProps<typeof AgentIcon>["agent"] | null; readAttachment?: WorkspaceRunner["readAttachment"]; canEdit: boolean
  editFrom?: (turnId: string, prompt: string) => Promise<void>; reviewChanges?: (review: TurnReview) => void
  renderDelegation?: (task: DelegationView) => ReactNode; renderCompare?: (tasks: DelegationView[]) => ReactNode; planDecision?: PlanAction
}

// Callbacks rebuilt on every composer keystroke are passed only to groups that call them while rendering, so typing re-renders just the live group.
function sameGroupProps(previous: GroupProps, next: GroupProps) {
  return (Object.keys(next) as (keyof GroupProps)[]).every(key => {
    const a = previous[key], b = next[key]
    return Object.is(a, b) || Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => item === b[index])
  })
}

const TimelineGroup = memo(function TimelineGroup({ segments, previousParts, previousProvider, previousModelId, models, delegatedTurnId, active, latest, waiting, waitingForChild, sending, complete, status, delegationStatus,
  returnedTask, groupTasks, sourceChat, monochrome, agent, readAttachment, canEdit, editFrom, reviewChanges, renderDelegation, renderCompare, planDecision }: GroupProps) {
  const turn = segments[0]
  const response = segments.at(-1)!
  const model = recordedModelName(turn.modelId, models?.find(entry => entry.id === turn.modelId)?.name)
  // A handoff is a change of agent or account; a new computer or folder for the same account is not one.
  const accountOf = (modelId?: string) => modelId?.split("/")[0]
  const handoff = !previousModelId || !turn.modelId || accountOf(previousModelId) !== accountOf(turn.modelId)
  const accountModel = (modelId?: string) => models?.find(entry => accountOf(entry.id) === accountOf(modelId))
  const previousAccount = accountModel(previousModelId)
  const currentAccount = accountModel(turn.modelId)
  const currentAgentId = currentAccount?.agentId ?? turn.participantName
  const effort = turn.reasoningEffort ? effortLabel(turn.reasoningEffort) : turn.id === delegatedTurnId && (turn.providerKind ?? agent) === "codex" ? "Provider default" : undefined
  const recorded = segments.flatMap(({ startedAt, finishedAt }) => startedAt !== undefined && finishedAt !== undefined ? [Math.max(0, finishedAt - startedAt)] : [])
  const durationMs = recorded.length ? recorded.reduce((total, ms) => total + ms, 0) : undefined
  const compareTasks = groupTasks.filter(task => task.compare)
  const regularTasks = compareTasks.length ? groupTasks.filter(task => !task.compare) : groupTasks
  const parts = segments.flatMap(segment => {
    const tasks = regularTasks.filter(task => task.parentRunId === segment.id)
    return orderedResponseParts(segment.parts, segment.steers, tasks).map((part): RoutedPart => {
      if (part.type === "tool" && pendingTool(part.status) && (segment.stopped || segment.runState === "interrupted")) return { ...part, status: "Turn stopped", runId: segment.id }
      return { ...part, runId: segment.id }
    })
  })
  const compareOnly = compareTasks.length > 0 && !turn.modelId && !parts.length
  const responseText = parts.flatMap(part => part.type === "text" && part.phase !== "reasoning" && part.text.trim() ? [part.text] : []).join("\n\n")
  const copyText = withoutGenerativeUi(responseText)
  const media = segments.flatMap(segment => segment.media ?? [])
  const hasResponse = !compareOnly && (parts.length > 0 || media.length > 0 || segments.some(segment => segment.fileChanges?.length) || active || delegationStatus || waiting || sending || response.stopped || response.error)
  return <>
    {!turn.continuationOf && turn.handoffFrom && handoff && <p className="mb-6 flex items-center justify-center gap-1 text-xs text-muted-foreground">Handoff · {previousProvider !== undefined && <AgentIcon agent={previousProvider ?? "codex"} identity={previousAccount?.agentId ?? turn.handoffFrom} size={12} />}{previousAccount?.provider ?? turn.handoffFrom} → <AgentIcon agent={turn.providerKind ?? "codex"} identity={currentAgentId} size={12} />{currentAccount?.provider ?? participantDisplayLabel(turn.participantName, turn.providerKind)}</p>}
    {turn.senderName && <p className="text-center text-xs text-muted-foreground">{turn.senderName} → {participantDisplayLabel(turn.participantName, turn.providerKind)} · Peer message</p>}
    {returnedTask ? <p className="text-xs text-muted-foreground">Continued after delegated work · {returnedTask.child.title}</p> :
      !turn.continuationOf && <PromptMessage turn={turn} previousParts={previousParts} sourceChat={sourceChat && turn.id.startsWith("import-")} readAttachment={readAttachment} resend={canEdit && !compareOnly && !turn.senderName && (turn.prompt.trim() || turn.attachments?.length) ? prompt => editFrom!(turn.id, prompt) : undefined} />}
    {compareTasks.length > 0 && <div className="mt-3">{renderCompare?.(compareTasks)}</div>}
    {compareOnly && response.error && <div className="mt-3"><Alert variant="destructive">
      <Icon icon={AlertCircleIcon} />
      <AlertTitle>Compare failed</AlertTitle>
      <AlertDescription>{response.error}</AlertDescription>
    </Alert></div>}
    {hasResponse && <Message className="group/response">
      <MessageContent>
        <div className="flex items-center gap-[7px] font-medium select-none">{agent && <AgentIcon agent={turn.providerKind ?? agent} identity={currentAgentId} compact />}<span className="flex min-w-0 gap-2"><span className="text-xs font-normal text-muted-foreground">{participantDisplayLabel(turn.participantName, turn.providerKind)}</span>
          {model && <span className="truncate text-xs">{model}{effort && ` · ${effort}`}</span>}
        </span></div>
        <StreamingReply.Provider value={active}>
        <ReplyReview.Provider value={reviewChanges && !active && !delegationStatus ? { segments, open: reviewChanges } : undefined}>
        <ResponseParts parts={parts} responseId={response.id} readAttachment={readAttachment} renderDelegation={renderDelegation} delegationStatus={delegationStatus} activeRunId={active ? response.id : undefined} status={status} needsInput={waiting} loading={active || waitingForChild || sending}
          monochrome={monochrome} durationMs={durationMs} runningSince={active && !response.finishedAt ? response.startedAt : undefined} planDecision={latest && !delegationStatus ? planDecision : undefined} />
        </ReplyReview.Provider>
        </StreamingReply.Provider>
        {!delegationStatus && !active && <ReplyMediaList files={media} read={readAttachment} />}
        {!delegationStatus && !active && <TurnFiles segments={segments} reviewChanges={reviewChanges} />}
        {complete && responseText && <div className={`${messageActions} group-hover/response:opacity-100 group-focus-within/response:opacity-100`}>
          {copyText && <CopyButton text={copyText} content="message" />}
          <SessionTime timestamp={response.finishedAt ?? response.startedAt} absolute />
        </div>}
        {response.stopped && !delegationStatus && <span className="text-xs text-muted-foreground">Stopped</span>}
        {response.error && <Alert variant="destructive">
          <Icon icon={AlertCircleIcon} />
          <AlertTitle>Turn failed</AlertTitle>
          <AlertDescription>{response.error}</AlertDescription>
        </Alert>}
      </MessageContent>
    </Message>}
  </>
}, sameGroupProps)

export function ConversationTimeline({ turns, delegatedTurnId, models, running, approvalActivity, sourceChat, planDecision, editFrom, readAttachment, reviewChanges, delegations = [], renderDelegation, renderCompare, agent = "codex", monochrome = false, partial = false }: { turns: Turn[]; partial?: boolean; delegatedTurnId?: string; models?: WorkspaceRunner["models"]; running: boolean; approvalActivity?: ApprovalActivity; sourceChat: boolean; planDecision?: PlanAction; editFrom?: (turnId: string, prompt: string) => Promise<void>; readAttachment?: WorkspaceRunner["readAttachment"]; reviewChanges?: (review: TurnReview) => void; delegations?: DelegationView[]; renderDelegation?: (task: DelegationView) => ReactNode; renderCompare?: (tasks: DelegationView[]) => ReactNode; agent?: ComponentProps<typeof AgentIcon>["agent"] | null; monochrome?: boolean }) {
  const stableEdit = useStableFn(editFrom)
  const stableReview = useStableFn(reviewChanges)
  const sectionRef = useRef<HTMLElement>(null)
  turns = visibleTimelineTurns(useLiveTurns(turns), partial)
  const roots = responseTurnRoots(turns, delegations)
  const groups = conversationTurns(turns, roots)
  const lastGroup = new Map(groups.map(group => [roots.get(group[0].id), group]))
  const outstanding = delegations.filter(task => delegationWait(task))
  const groupSignature = groups.map(segments => {
    const response = segments.at(-1)!
    const active = response.runState ? ["starting", "running"].includes(response.runState) :
      running && response === turns.at(-1) && !response.finishedAt && !response.stopped && !response.error
    return `${segments[0].id}:${active ? 1 : 0}`
  }).join(",")
  // Measure each settled turn once, then enable content-visibility:auto with its exact height so
  // off-screen turns skip layout/paint/layerization without causing scroll-up jumps in WebKit.
  useEffect(() => {
    const section = sectionRef.current
    if (!section) return
    let frame = 0
    let timer = 0
    let retries = 0
    const measureTurns = () => {
      frame = requestAnimationFrame(() => {
        const nodes = [...section.querySelectorAll<HTMLElement>("[data-turn-group]")]
        const toVirtualize: [HTMLElement, number][] = []
        let waitingLazy = false
        for (const node of nodes) {
          if (node.hasAttribute("data-turn-active")) {
            if (node.hasAttribute("data-turn-virtual")) {
              delete node.dataset.turnVirtual
              node.style.removeProperty("contain-intrinsic-block-size")
            }
            continue
          }
          if (!node.hasAttribute("data-turn-virtual")) {
            if (node.querySelector("[data-pending-gui]")) {
              waitingLazy = true
              continue
            }
            const height = Math.round(node.getBoundingClientRect().height)
            if (height > 0) toVirtualize.push([node, height])
          }
        }
        for (const [node, height] of toVirtualize) {
          node.style.setProperty("contain-intrinsic-block-size", `auto ${height}px`)
          node.dataset.turnVirtual = ""
        }
        if (waitingLazy && retries++ < 20) timer = window.setTimeout(measureTurns, 150)
      })
    }
    timer = window.setTimeout(measureTurns, 150)
    return () => {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [groupSignature])
  return (
    <section ref={sectionRef} aria-label="Conversation" className="flex flex-col gap-5 in-data-[density=compact]:gap-4">
      {groups.map((segments, index) => {
        const turn = segments[0]
        const response = segments.at(-1)!
        const latest = response === turns.at(-1)
        const active = response.runState ? ["starting", "running"].includes(response.runState) :
          running && latest && !response.finishedAt && !response.stopped && !response.error
        const root = roots.get(turn.id)
        const responseTasks = lastGroup.get(root) === segments ? outstanding.filter(task => roots.get(task.parentRunId) === root) : []
        // Older chats could admit another user message while a child was still running.
        const waitingForChild = !active && (latest ? outstanding : responseTasks).some(task => delegationWait(task) === "waiting")
        const held = !active && responseTasks.find(task => delegationWait(task) === "held")
        const delegationStatus = waitingForChild ? "Waiting for delegated work…" : held
          ? held.state === "uncertain" ? "Delegated work needs reconciliation" : "Parent response on hold" : undefined
        const returnedTask = delegations.find(task => delegationContinuationId(task.id) === turn.id)
        const request = approvalActivity?.approval.runId === response.id ? approvalActivity : undefined
        const waiting = Boolean(request && !request.sending)
        const status = request?.sending ? "Sending response…" : waiting ? request?.approval.questions ? "Waiting for your answer" : "Waiting for approval"
          : active ? startupStatus(response) : undefined
        const complete = !active && !request && !delegationStatus && !response.error && !response.stopped &&
          (!response.runState || response.runState === "completed")
        const groupTasks = delegations.filter(task => segments.some(segment => segment.id === task.parentRunId))
        const compareTurn = !turn.modelId && groupTasks.some(task => task.compare)
        return <div key={turn.id} data-turn-group data-turn-active={active || waitingForChild || undefined} className="[contain:layout_style]"><TimelineGroup segments={segments} previousParts={groups[index - 1]?.at(-1)?.parts} previousProvider={index > 0 ? groups[index - 1][0].providerKind : undefined} previousModelId={index > 0 ? groups[index - 1][0].modelId : undefined}
          models={models} delegatedTurnId={delegatedTurnId} active={active} latest={latest} waiting={waiting} waitingForChild={compareTurn ? false : waitingForChild} sending={Boolean(request?.sending)} complete={complete}
          status={status} delegationStatus={compareTurn ? undefined : delegationStatus} returnedTask={returnedTask} groupTasks={groupTasks} sourceChat={sourceChat} monochrome={monochrome}
          agent={agent} readAttachment={readAttachment} canEdit={Boolean(editFrom)} editFrom={stableEdit} reviewChanges={stableReview}
          renderDelegation={groupTasks.some(task => !task.compare) ? renderDelegation : undefined}
          renderCompare={groupTasks.some(task => task.compare) ? renderCompare : undefined} planDecision={latest ? planDecision : undefined} /></div>
      })}
    </section>
  )
}
