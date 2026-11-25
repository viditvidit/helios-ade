import { ToolOutput } from "./ToolOutput"
import { orderedResponseParts, type ResponsePart } from "./orderedResponseParts"
import { visibleConversationTurns } from "@/shared/conversationHistory"
import { effortLabel } from "@/components/Models/ReasoningEffortSlider"
import { participantLabel } from "@/shared/runtime"
import { delegationContinuationId, type DelegationView } from "@/shared/delegation"
import { Fragment, memo, useContext, useMemo, useState } from "react"
import { AlertCircleIcon, Edit03Icon, CommandLineIcon, HelpCircleIcon, ReloadIcon } from "@hugeicons/core-free-icons"
import type { ComponentProps, ReactNode } from "react"
import { latestProposedPlan, PlanMessage } from "../Plans/PlanView"
import { MessageFiles, MessageText, messageAttachments } from "./MessageText"
import { SourcePrompt } from "./SourcePrompt"
import { ChatImage } from "../Attachments/ChatImage"
import { ChatAttachments } from "../Attachments/ChatAttachments"
import { TurnFiles } from "./TurnFiles"
import { HtmlOutputCard } from "./HtmlOutputCard"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ActivityRow, ActivityStatus } from "./TranscriptActivity"
import { Button } from "@/components/ui/button"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { CopyButton } from "./CopyButton"
import { Icon } from "@/components/ui/icon"
import { Message, MessageContent } from "@/components/ui/message"
import { AgentIcon } from "@/components/AgentIcon"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { SessionTime } from "@/features/Sessions"
import type { TranscriptPart, WorkspaceRunner } from "@/shared/runner"
import type { Turn } from "@/features/Sessions"
import type { ApprovalActivity } from "@/features/Hub"
import type { RunSteer } from "@/shared/runtime"

const messageActions = "flex items-center gap-0.5 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:has-[[data-copy-state]]:opacity-100"
const promptBubbleWidth = "data-[align=end]:max-w-[90%]"

function ToolCall({ name, status, output }: Extract<TranscriptPart, { type: "tool" }>) {
  const trailing = status && <span className="text-xs">{status === "inProgress" ? "Running" : status}</span>

  return output ? <Collapsible>
    <CollapsibleTrigger asChild><ActivityRow label={name} trailing={trailing} /></CollapsibleTrigger>
    <CollapsibleContent>
      <ToolOutput label={`${name} output`}>{output}</ToolOutput>
    </CollapsibleContent>
  </Collapsible> : <ActivityStatus>
    <Icon icon={CommandLineIcon} className="shrink-0" />
    <span className="flex-1 truncate">{name}</span>
    {trailing}
  </ActivityStatus>
}

function turnActivity({ contextStatus, parts, runState }: Turn) {
  if (contextStatus === "preparing") return "Preparing shared context…"
  if (contextStatus === "ready" && runState !== "running") return "Connecting participant…"
  const tool = parts.slice().reverse().find(part => part.type === "tool" && part.status === "inProgress")
  if (tool?.type === "tool") return tool.activity ?? `Running ${tool.name}…`
  const last = parts.at(-1)
  if (last?.type === "text" && last.phase === "reasoning") {
    const summary = last.text.trim().split("\n", 1)[0]
    const heading = /^(?:\*\*(.+?)\*\*|#{1,6}\s+(.+))/.exec(summary)
    return heading?.[1] ?? heading?.[2] ?? "Thinking…"
  }
  return parts.some(part => part.type === "text" && !part.phase && part.text.trim()) ? "Writing response…" : "Thinking…"
}

type PlanAction = (markdown: string) => ReactNode

function ResponseParts({ parts, planDecision, activityLabel }: { parts: ResponsePart[]; activityLabel: string; planDecision?: PlanAction }) {
  const decisionPart = planDecision && latestProposedPlan(parts)?.part
  const groups: { trace: boolean; parts: ResponsePart[] }[] = []
  for (const part of parts) {
    if (part.type === "text" && !part.text.trim()) continue
    const trace = part.type === "tool" || (part.type === "text" && part.phase === "reasoning")
    const last = groups.at(-1)
    if (last?.trace === trace) last.parts.push(part)
    else groups.push({ trace, parts: [part] })
  }
  return groups.map((group, index) => group.trace ? <Collapsible key={index}>
    <CollapsibleTrigger asChild><ActivityRow label={index === groups.findIndex(group => group.trace) ? activityLabel : "Activity"} /></CollapsibleTrigger>
    <CollapsibleContent className="flex flex-col gap-3 border-l pl-4">
      {group.parts.map((part, i) => part.type === "tool" ? <ToolCall key={i} {...part} /> : part.type === "text" && <div key={i} className="text-xs text-muted-foreground"><MessageText text={part.text} /></div>)}
    </CollapsibleContent>
  </Collapsible> : <Fragment key={index}>{group.parts.map((part, i) => part.type === "steer"
    ? <PromptMessage key={part.steer.id} turn={part.steer} delivery={part.steer.state} />
    : part.type === "text" && <PlanMessage key={i} text={part.text} decision={part === decisionPart ? planDecision : undefined} />)}</Fragment>)
}

const PromptMessage = memo(function PromptMessage({ turn, previousParts, sourceChat = false, readAttachment, resend, delivery }: {
  turn: Pick<Turn, "prompt" | "images" | "attachments" | "startedAt">
  previousParts?: TranscriptPart[]
  sourceChat?: boolean
  readAttachment?: WorkspaceRunner["readAttachment"]
  resend?: (prompt: string) => Promise<void>
  delivery?: RunSteer["state"]
}) {
  const files = useContext(MessageFiles)
  const { body, images } = useMemo(() => messageAttachments(turn.prompt, turn.images, sourceChat), [turn.prompt, turn.images, sourceChat])
  const [revision, setRevision] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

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
  return <Message align="end" className="group/prompt">
    <MessageContent className="gap-1">
      {turn.attachments && <ChatAttachments files={turn.attachments} read={readAttachment} />}
      {images.length > 0 && <ul aria-label="Image attachments" className="flex flex-wrap justify-end gap-2">
        {images.map(({ source, alt }, index) => <li key={index} className="grid h-18 w-24 max-w-full place-items-center overflow-hidden rounded-lg border bg-card">
          <ChatImage directory={files?.directory} source={source} alt={alt} clipboard={sourceChat} thumbnail expandable />
        </li>)}
      </ul>}
      {!editing && body.trim() && <Bubble align="end" variant="secondary" className={promptBubbleWidth}><BubbleContent className="select-text">
        {sourceChat || body.startsWith("PLEASE IMPLEMENT THIS PLAN:") ? <SourcePrompt text={body} previousParts={previousParts} /> : <MessageText text={body} inBubble />}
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

function conversationTurns(turns: Turn[], delegations: DelegationView[]) {
  const origins = new Map(delegations.map(task => [delegationContinuationId(task.id), task.parentRunId]))
  const groups = new Map<string, Turn[]>()
  return turns.flatMap(turn => {
    const origin = turn.continuationOf ?? origins.get(turn.id)
    const group = origin ? groups.get(origin) : undefined
    if (group) {
      group.push(turn)
      groups.set(turn.id, group)
      return []
    }
    const requests = [turn]
    groups.set(turn.id, requests)
    return [requests]
  })
}

export function ConversationTimeline({ turns, models, running, approvalActivity, sourceChat, planDecision, editFrom, readAttachment, readPatch, readHtmlOutput, delegations = [], delegationsFor, agent = "codex", monochrome = false }: { turns: Turn[]; models?: WorkspaceRunner["models"]; running: boolean; approvalActivity?: ApprovalActivity; sourceChat: boolean; planDecision?: PlanAction; editFrom?: (turnId: string, prompt: string) => Promise<void>; readAttachment?: WorkspaceRunner["readAttachment"]; readPatch?: WorkspaceRunner["readTurnPatch"]; readHtmlOutput?: WorkspaceRunner["readHtmlOutput"]; delegations?: DelegationView[]; delegationsFor?: (id: string) => ReactNode; agent?: ComponentProps<typeof AgentIcon>["agent"] | null; monochrome?: boolean }) {
  turns = visibleConversationTurns(turns.filter(turn => !turn.replacesTurnId || !turn.pendingAdmission))
  const groups = conversationTurns(turns, delegations)
  return (
    <section aria-label="Conversation" className="flex flex-col gap-5 in-data-[density=compact]:gap-4">
      {groups.map((segments, index) => {
        const turn = segments[0]
        const response = segments.at(-1)!
        const latest = response === turns.at(-1)
        const active = response.runState ? ["starting", "running"].includes(response.runState) : running && latest
        const waitingForChild = !active && delegations.some(task => task.parentRunId === response.id &&
          (["queued", "preparing", "starting", "running"].includes(task.state) || task.continuation === "ready"))
        const request = approvalActivity?.approval.runId === response.id ? approvalActivity : undefined
        const waiting = request && !request.sending
        const complete = !active && !request && !waitingForChild && !response.error && !response.stopped &&
          (!response.runState || response.runState === "completed")
        const model = (models?.find(entry => entry.id === turn.modelId)?.name ?? turn.modelId?.replace(/^[^/]+\//, ""))?.replace(/(?:\[[\w.-]+=[^\]\n]+\])+$/, "")
        const duration = segments.reduce((seconds, segment) => seconds + (segment.finishedAt && segment.startedAt ? Math.max(0, segment.finishedAt - segment.startedAt) / 1000 : 0), 0)
        const elapsed = Math.max(1, Math.round(duration))
        const activityLabel = active ? "Working" : duration ? `Worked for ${elapsed >= 60 ? Math.floor(elapsed / 60) + "m " : ""}${elapsed % 60}s` : "Activity"
        const cards = segments.map(segment => <Fragment key={segment.id}>{delegationsFor?.(segment.id)}</Fragment>)
        const partsFor = (segment: Turn) => (segment === response ? !waitingForChild : segment.stopped)
          ? segment.parts : segment.parts.map(part => part.type === "text" ? { ...part, phase: "reasoning" as const } : part)
        const displayed = segments.map(partsFor)
        const parts = displayed.flatMap((parts, index) => orderedResponseParts(parts, segments[index].steers))
        const responseText = displayed.flat().flatMap(part => part.type === "text" && part.phase !== "reasoning" && part.text.trim() ? [part.text] : []).join("\n\n")
        const outputs = segments.flatMap(segment => (segment.htmlOutputs ?? []).map(output =>
          <HtmlOutputCard key={`${segment.id}:${output.id}`} runId={segment.id} output={output} read={readHtmlOutput} />))
        const hasResponse = outputs.length > 0 || delegations.some(task => segments.some(segment => task.parentRunId === segment.id)) ||
          parts.length > 0 || segments.some(segment => segment.fileChanges?.length) || active || request || response.stopped || response.error
        return <Fragment key={turn.id}>
          {!turn.continuationOf && turn.handoffFrom && <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground">Handoff · {index > 0 && <AgentIcon agent={groups[index - 1][0].providerKind ?? "codex"} size={12} />}{turn.handoffFrom} → <AgentIcon agent={turn.providerKind ?? "codex"} size={12} />{participantLabel(turn.participantName, turn.providerKind)}</p>}
          {turn.senderName && <p className="text-center text-xs text-muted-foreground">{turn.senderName} → {participantLabel(turn.participantName, turn.providerKind)} · Peer message</p>}
          {!turn.continuationOf && <PromptMessage turn={turn} previousParts={groups[index - 1]?.at(-1)?.parts} sourceChat={sourceChat && turn.id.startsWith("import-")} readAttachment={readAttachment} resend={editFrom && !turn.senderName && (turn.prompt.trim() || turn.attachments?.length) ? prompt => editFrom(turn.id, prompt) : undefined} />}
          {hasResponse && <Message className="group/response">
            <MessageContent>
              <div className="flex items-center gap-[7px] font-medium">{agent && <AgentIcon agent={turn.providerKind ?? agent} compact />}<span className="flex min-w-0 gap-2"><span className="text-xs font-normal text-muted-foreground">{participantLabel(turn.participantName, turn.providerKind)}</span>
                {model && <span className="truncate text-xs">{model}{turn.reasoningEffort && ` · ${effortLabel(turn.reasoningEffort)}`}</span>}
              </span></div>
              {cards}
              <ResponseParts parts={parts} activityLabel={activityLabel} planDecision={latest && !waitingForChild ? planDecision : undefined} />
              {outputs}
              {segments.map(segment => !segment.error && !segment.stopped && (segment.runState === "completed" || (!segment.runState && !active)) &&
                <TurnFiles key={segment.id} turn={segment} readPatch={readPatch} />)}
              {complete && responseText && <div className={`${messageActions} group-hover/response:opacity-100 group-focus-within/response:opacity-100`}>
                <CopyButton text={responseText} content="message" />
                <SessionTime timestamp={response.finishedAt ?? response.startedAt} absolute />
              </div>}
              {(active || request || waitingForChild) && <div className="flex min-w-0 items-start gap-1 text-sm text-muted-foreground" role="status">
                <span className="grid size-[22px] shrink-0 place-items-center">
                  {waiting ? <Icon icon={HelpCircleIcon} size={15} /> : <HeliosMark cubesOnly size={22} decorative loading monochrome={monochrome} />}
                </span>
                <span className="wrap-anywhere">{request?.sending ? "Sending response…" : waiting ? request.approval.questions ? "Waiting for your answer" : "Waiting for approval" : waitingForChild ? "Waiting for delegated work…" : turnActivity(response)}</span>
              </div>}
              {response.stopped && <span className="text-xs text-muted-foreground">Stopped</span>}
              {response.error && <Alert variant="destructive">
                <Icon icon={AlertCircleIcon} />
                <AlertTitle>Turn failed</AlertTitle>
                <AlertDescription>{response.error}</AlertDescription>
              </Alert>}
            </MessageContent>
          </Message>}
        </Fragment>
      })}
    </section>
  )
}
