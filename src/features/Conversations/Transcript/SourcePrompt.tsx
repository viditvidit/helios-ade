import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { useContext, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { MessageText } from "./MessageText"
import { OpenPlan, OpenedPlans } from "../Plans/planContext"
import { proposedPlans } from "../Plans/PlanView"
import type { TranscriptPart } from "@/shared/runner"

type QuestionReply = { question: string; answer: string }

function questionReplies(text: string): QuestionReply[] | undefined {
  const envelope = text.match(/^\s*<send_user_message_question_reply>\s*([\s\S]*?)\s*<\/send_user_message_question_reply>\s*$/)
  if (!envelope) return
  try {
    const entries: unknown = JSON.parse(envelope[1])
    if (Array.isArray(entries) && entries.length && entries.every(entry =>
      entry && typeof entry.question === "string" && typeof entry.answer === "string")) return entries
  } catch { /* Keep unrecognized source messages readable as ordinary text. */ }
}

function Answer({ question, answer }: QuestionReply) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const long = question.length > 120
  return <div className="flex flex-col gap-2">
    <p id={id} className={`whitespace-pre-wrap text-muted-foreground ${long && !expanded ? "line-clamp-2" : ""}`}>{question}</p>
    {long && <Button type="button" variant="ghost" size="xs" className="self-start" aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? "Show less" : "Show more"}<Icon icon={ArrowDown01Icon} className={expanded ? "rotate-180" : undefined} />
    </Button>}
    <p className="whitespace-pre-wrap">{answer}</p>
  </div>
}

export function SourcePrompt({ text, previousParts, skillNames, preview }: { text: string; previousParts?: TranscriptPart[]; skillNames?: readonly string[]; preview?: boolean }) {
  const openPlan = useContext(OpenPlan)
  const openedPlans = useContext(OpenedPlans)
  const replies = questionReplies(text)
  if (replies) return <div className="flex flex-col gap-3 divide-y divide-border [&>div+div]:pt-3">
    {replies.map((reply, index) => preview
      ? <div key={index} className="whitespace-pre-wrap"><p className="text-muted-foreground">{reply.question}</p><p>{reply.answer}</p></div>
      : <Answer key={index} {...reply} />)}
  </div>

  const plan = text.match(/^\s*PLEASE IMPLEMENT THIS PLAN:[ \t]*\r?\n([\s\S]*)$/)?.[1].trim()
  if (plan) {
    if (preview) return <span>Yes, implement this plan</span>
    const alreadyShown = previousParts?.some(part => part.type === "text" && !part.phase && proposedPlans(part.text).includes(plan))
    return <div className="flex flex-wrap items-center gap-2">
      <span>Yes, implement this plan</span>
      {!alreadyShown && (openPlan
        ? <Button type="button" variant="ghost" size="xs" onClick={() => openPlan(plan)}>{openedPlans.has(plan) ? "Currently open" : "Open plan"}</Button>
        : <details><summary className="cursor-pointer focus-visible:bg-accent">View plan</summary><MessageText text={plan} /></details>)}
    </div>
  }
  return <MessageText text={text} inBubble skillNames={skillNames} preview={preview} />
}
