import { Fragment } from "react"
import { AlertCircleIcon, CommandLineIcon } from "@hugeicons/core-free-icons"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ActivityRow } from "@/components/ui/activity-row"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Icon } from "@/components/ui/icon"
import { Message, MessageContent } from "@/components/ui/message"
import { HeliosMark } from "@/components/helios-mark"
import { SessionTime } from "@/features/sessions"
import type { TranscriptPart } from "@/shared/runner"
import type { Turn } from "@/features/sessions"

const markdownPlugins = [remarkGfm]

function MarkdownText({ text }: { text: string }) {
  return <div className="message-markdown">
    <Markdown remarkPlugins={markdownPlugins} skipHtml components={{ a: ({ children }) => <span>{children}</span>, img: ({ alt }) => <span>{alt}</span> }}>{text}</Markdown>
  </div>
}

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
                <BubbleContent className="whitespace-pre-wrap">{turn.prompt}</BubbleContent>
              </Bubble>
            </MessageContent>
          </Message>
          {hasResponse && <Message>
            <MessageContent>
              <div className="agent-identity"><HeliosMark size={22} /><span>Helios</span><SessionTime timestamp={turn.startedAt} trailing /></div>
              {turn.parts.map((part, partIndex) => part.type === "text"
                ? <MarkdownText key={partIndex} text={part.text} />
                : <ToolCall key={partIndex} {...part} />)}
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
