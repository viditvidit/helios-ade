import { Fragment } from "react"
import { AlertCircleIcon, CommandLineIcon } from "@hugeicons/core-free-icons"
import { PlanMessage } from "./plan-view"
import { MessageText } from "./message-text"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ActivityRow } from "@/components/ui/activity-row"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Icon } from "@/components/ui/icon"
import { Message, MessageContent } from "@/components/ui/message"
import { AgentIcon } from "@/components/agent-icon"
import { SessionTime } from "@/features/sessions"
import type { TranscriptPart } from "@/shared/runner"
import type { Turn } from "@/features/sessions"

function ToolCall({ name, status, output }: Extract<TranscriptPart, { type: "tool" }>) {
  const trailing = status && <span className="tool-status text-xs text-muted-foreground"
    data-done={/^(done|complete|completed|success|succeeded|ok)$/i.test(status) || undefined}>{status}</span>

  return output ? <Collapsible>
      <CollapsibleTrigger asChild><ActivityRow label={name} title={name} trailing={trailing} /></CollapsibleTrigger>
      <CollapsibleContent>
        <pre className="tool-output" tabIndex={0} aria-label={`${name} output`}>{output}</pre>
      </CollapsibleContent>
    </Collapsible> : <div className="activity-row">
      <Icon icon={CommandLineIcon} className="shrink-0 text-muted-foreground" />
      <span className="flex-1 truncate" title={name}>{name}</span>
      {trailing}
    </div>
}

function ResponseParts({ parts }: { parts: TranscriptPart[] }) {
  const groups: { trace: boolean; parts: TranscriptPart[] }[] = []
  for (const part of parts) {
    const trace = part.type === "tool" || Boolean(part.phase)
    const last = groups.at(-1)
    if (last?.trace === trace) last.parts.push(part)
    else groups.push({ trace, parts: [part] })
  }
  return groups.map((group, index) => group.trace ? <Collapsible key={index}>
    <CollapsibleTrigger asChild><ActivityRow className="activity-summary" label="Work details" /></CollapsibleTrigger>
    <CollapsibleContent className="flex flex-col gap-3 border-l pl-4">
      {group.parts.map((part, i) => part.type === "tool" ? <ToolCall key={i} {...part} /> : <div key={i} className="text-xs text-muted-foreground"><MessageText text={part.text} /></div>)}
    </CollapsibleContent>
  </Collapsible> : <Fragment key={index}>{group.parts.map((part, i) => part.type === "text" && <PlanMessage key={i} text={part.text} />)}</Fragment>)
}

export function ConversationTimeline({ turns, running }: { turns: Turn[]; running: boolean }) {
  return (
    <section aria-label="Conversation" className="thread-messages">
      {turns.map((turn, index) => {
        const active = running && index === turns.length - 1
        const hasResponse = turn.parts.length > 0 || active || turn.stopped || turn.error
        return <Fragment key={turn.id}>
          <Message align="end">
            <MessageContent>
              <Bubble align="end" variant="muted">
                <BubbleContent><MessageText text={turn.prompt} /></BubbleContent>
              </Bubble>
            </MessageContent>
          </Message>
          {hasResponse && <Message>
            <MessageContent>
              <div className="agent-identity"><AgentIcon agent="codex" compact /><span>Codex</span><SessionTime timestamp={turn.startedAt} trailing /></div>
              <ResponseParts parts={turn.parts} />
              {active && <span className="text-xs text-muted-foreground" role="status">Working…</span>}
              {turn.stopped && <span className="text-xs text-muted-foreground">Stopped</span>}
              {turn.error && <Alert variant="destructive">
                <Icon icon={AlertCircleIcon} />
                <AlertTitle>Turn failed</AlertTitle>
                <AlertDescription>{turn.error}</AlertDescription>
              </Alert>}
            </MessageContent>
          </Message>}
        </Fragment>
      })}
    </section>
  )
}
