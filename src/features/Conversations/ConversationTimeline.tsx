import { effortLabel } from "@/components/ReasoningEffortSlider"
import { participantLabel } from "@/shared/runtime"
import { delegationContinuationId, type DelegationView } from "@/shared/delegation"
import { Fragment, memo, useContext, useMemo } from "react"
import { AlertCircleIcon, CommandLineIcon, HelpCircleIcon } from "@hugeicons/core-free-icons"
import type { ComponentProps, ReactNode } from "react"
import { PlanMessage, proposedPlans } from "./PlanView"
import { MessageFiles, MessageText, messageAttachments } from "./MessageText"
import { SourcePrompt } from "./SourcePrompt"
import { ChatImage } from "./ChatImage"
import { ChatAttachments } from "./ChatAttachments"
import { TurnFiles } from "./TurnFiles"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ActivityRow } from "@/components/ui/activity-row"
import { Button } from "@/components/ui/button"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Icon } from "@/components/ui/icon"
import { Message, MessageContent } from "@/components/ui/message"
import { AgentIcon } from "@/components/AgentIcon"
import { HeliosMark } from "@/components/HeliosMark"
import { SessionTime } from "@/features/Sessions"
import type { TranscriptPart, WorkspaceRunner } from "@/shared/runner"
import type { Turn } from "@/features/Sessions"
import type { ApprovalActivity } from "@/features/Hub/pendingApprovals"

function ToolCall({ name, status, output }: Extract<TranscriptPart, { type: "tool" }>) {
  const trailing = status && <span className="text-xs">{status === "inProgress" ? "Running" : status}</span>

  return output ? <Collapsible>
    <CollapsibleTrigger asChild><ActivityRow label={name} trailing={trailing} /></CollapsibleTrigger>
    <CollapsibleContent>
      <pre className="tool-output" tabIndex={0} aria-label={`${name} output`}>{output}</pre>
    </CollapsibleContent>
  </Collapsible> : <div className="activity-row">
    <Icon icon={CommandLineIcon} className="shrink-0" />
    <span className="flex-1 truncate">{name}</span>
    {trailing}
  </div>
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

function ResponseParts({ parts, planDecision }: { parts: TranscriptPart[]; planDecision?: PlanAction }) {
  const decisionPart = planDecision && [...parts].reverse().find(part =>
    part.type === "text" && !part.phase && proposedPlans(part.text).length > 0)
  const groups: { trace: boolean; parts: TranscriptPart[] }[] = []
  for (const part of parts) {
    if (part.type === "text" && !part.text.trim()) continue
    const trace = part.type === "tool" || part.phase === "reasoning"
    const last = groups.at(-1)
    if (last?.trace === trace) last.parts.push(part)
    else groups.push({ trace, parts: [part] })
  }
  return groups.map((group, index) => group.trace ? <Collapsible key={index}>
    <CollapsibleTrigger asChild><ActivityRow label="Work details" /></CollapsibleTrigger>
    <CollapsibleContent className="flex flex-col gap-3 border-l pl-4">
      {group.parts.map((part, i) => part.type === "tool" ? <ToolCall key={i} {...part} /> : <div key={i} className="text-xs text-muted-foreground"><MessageText text={part.text} /></div>)}
    </CollapsibleContent>
  </Collapsible> : <Fragment key={index}>{group.parts.map((part, i) => part.type === "text" && <PlanMessage key={i} text={part.text} decision={part === decisionPart ? planDecision : undefined} />)}</Fragment>)
}

const PromptMessage = memo(function PromptMessage({ turn, previousParts, sourceChat, readAttachment }: { turn: Turn; previousParts?: TranscriptPart[]; sourceChat: boolean; readAttachment?: WorkspaceRunner["readAttachment"] }) {
  const files = useContext(MessageFiles)
  const { body, images } = useMemo(() => messageAttachments(turn.prompt, turn.images, sourceChat), [turn.prompt, turn.images, sourceChat])
  return <Message align="end">
    <MessageContent>
      {turn.attachments && <ChatAttachments files={turn.attachments} read={readAttachment} />}
      {images.length > 0 && <ul aria-label="Image attachments" className="flex flex-wrap justify-end gap-2">
        {images.map(({ source, alt }, index) => <li key={index} className="grid h-18 w-24 max-w-full place-items-center overflow-hidden rounded-lg border bg-card">
          <ChatImage directory={files?.directory} source={source} alt={alt} clipboard={sourceChat} thumbnail expandable />
        </li>)}
      </ul>}
      {body.trim() && <Bubble align="end" variant="muted"><BubbleContent>
        {sourceChat || body.startsWith("PLEASE IMPLEMENT THIS PLAN:") ? <SourcePrompt text={body} previousParts={previousParts} /> : <MessageText text={body} />}
      </BubbleContent></Bubble>}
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

export function ConversationTimeline({ turns, models, running, approvalActivity, sourceChat, planDecision, editFrom, readAttachment, readPatch, delegations = [], delegationsFor, agent = "codex", monochrome = false }: { turns: Turn[]; models?: WorkspaceRunner["models"]; running: boolean; approvalActivity?: ApprovalActivity; sourceChat: boolean; planDecision?: PlanAction; editFrom?: (turnId: string) => void; readAttachment?: WorkspaceRunner["readAttachment"]; readPatch?: WorkspaceRunner["readTurnPatch"]; delegations?: DelegationView[]; delegationsFor?: (id: string) => ReactNode; agent?: ComponentProps<typeof AgentIcon>["agent"] | null; monochrome?: boolean }) {
  const groups = conversationTurns(turns, delegations)
  return (
    <section aria-label="Conversation" className="thread-messages">
      {groups.map((segments, index) => {
        const turn = segments[0]
        const response = segments.at(-1)!
        const latest = response === turns.at(-1)
        const active = response.runState ? ["starting", "running"].includes(response.runState) : running && latest
        const waitingForChild = !active && delegations.some(task => task.parentRunId === response.id &&
          (["queued", "preparing", "starting", "running"].includes(task.state) || task.continuation === "ready"))
        const request = approvalActivity?.approval.runId === response.id ? approvalActivity : undefined
        const waiting = request && !request.sending
        const model = models?.find(entry => entry.id === turn.modelId)?.name ?? turn.modelId?.replace(/^[^/]+\//, "")
        const cards = segments.map(segment => <Fragment key={segment.id}>{delegationsFor?.(segment.id)}</Fragment>)
        const parts = segments.flatMap(segment => segment === response && !waitingForChild ? segment.parts
          : segment.parts.map(part => part.type === "text" ? { ...part, phase: "reasoning" as const } : part))
        const hasResponse = delegations.some(task => segments.some(segment => task.parentRunId === segment.id)) ||
          parts.length > 0 || segments.some(segment => segment.fileChanges?.length) || active || request || response.stopped || response.error
        return <Fragment key={turn.id}>
          {!turn.continuationOf && turn.handoffFrom && <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground">Handoff · {index > 0 && <AgentIcon agent={groups[index - 1][0].providerKind ?? "codex"} size={12} />}{turn.handoffFrom} → <AgentIcon agent={turn.providerKind ?? "codex"} size={12} />{participantLabel(turn.participantName, turn.providerKind)}</p>}
          {turn.senderName && <p className="text-center text-xs text-muted-foreground">{turn.senderName} → {participantLabel(turn.participantName, turn.providerKind)} · Peer message</p>}
          {!turn.continuationOf && <PromptMessage turn={turn} previousParts={groups[index - 1]?.at(-1)?.parts} sourceChat={sourceChat && turn.id.startsWith("import-")} readAttachment={readAttachment} />}
          {editFrom && !turn.continuationOf && <div className="flex justify-end"><Button size="xs" variant="ghost" onClick={() => editFrom(turn.id)}>Edit from here</Button></div>}
          {hasResponse && <Message>
            <MessageContent>
              <div className="agent-identity">{agent && <AgentIcon agent={turn.providerKind ?? agent} compact />}<span className="flex min-w-0 gap-2"><span className="text-xs font-normal text-muted-foreground">{participantLabel(turn.participantName, turn.providerKind)}</span>
                {model && <span className="truncate text-xs">{model}{turn.reasoningEffort && ` · ${effortLabel(turn.reasoningEffort)}`}</span>}
              </span><SessionTime timestamp={turn.startedAt} trailing /></div>
              {cards}
              {segments.some(segment => segment.steers?.length) && <ul className="space-y-1 rounded-md border p-2 text-xs">
                {segments.flatMap(segment => segment.steers ?? []).map(steer => <li key={steer.id}><span className="font-medium">{steer.state === "accepted" ? "Live follow-up" : steer.state === "sending" ? "Sending follow-up" : "Follow-up delivery uncertain"}</span><p className="whitespace-pre-wrap wrap-anywhere">{steer.prompt}</p></li>)}
              </ul>}
              <ResponseParts parts={parts} planDecision={latest && !waitingForChild ? planDecision : undefined} />
              {segments.map(segment => !segment.error && !segment.stopped && (segment.runState === "completed" || (!segment.runState && !active)) &&
                <TurnFiles key={segment.id} turn={segment} readPatch={readPatch} />)}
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
