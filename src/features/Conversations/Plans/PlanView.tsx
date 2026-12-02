import type { ReactNode } from "react"
import { Fragment, useContext, useState } from "react"
import { Note01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Textarea } from "@/components/ui/textarea"
import { OpenPlan, OpenedPlans } from "./planContext"
import { MessageText } from "../Transcript/MessageText"
import { SelectableText } from "../Selection/SelectionToChat"
import { proposedPlanTag } from "@/shared/runtime"
import { GenerativeUiReply } from "../GenerativeUi/send"

export const planTitle = (markdown: string) => markdown.match(/^#\s+(.+)$/m)?.[1] || "Plan"
export const proposedPlans = (text: string) => [...text.matchAll(proposedPlanTag)].map(match => match[1].trim())

export function latestProposedPlan(parts: readonly { type: string; phase?: string; text?: string }[]) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]
    if (part.type !== "text" || part.phase || !part.text) continue
    const markdown = proposedPlans(part.text).at(-1)
    if (markdown !== undefined) return { part, markdown }
  }
}

export function PlanMessage({ text, decision }: { text: string; decision?: (markdown: string) => ReactNode }) {
  const open = useContext(OpenPlan)
  const opened = useContext(OpenedPlans)
  const blocks = text.split(/(<proposed_plan>[\s\S]*?<\/proposed_plan>)/g)
  return blocks.map((block, index) => {
    if (!block.trim()) return null
    if (index % 2 === 0) return <MessageText key={index} text={block} />
    const markdown = block.slice(15, -16).trim()
    const compact = opened.has(markdown)
    const heading = planTitle(markdown)
    const excerpt = markdown.replace(/^#\s+[^\n]+\n?/, "").trimStart().slice(0, 1600)
    return <Fragment key={index}>
      <section aria-label={`Plan: ${heading}`} className="relative min-w-0 rounded-xl border border-border/30 bg-card">
        <div className="flex min-h-10 items-center justify-between gap-2 px-3">
          <span className="flex min-w-0 items-center gap-1.5 text-sm"><Icon icon={Note01Icon} size={15} className="shrink-0 text-muted-foreground" /><span className="truncate">{compact ? heading : "Plan"}</span></span>
          <Button type="button" variant="ghost" size="xs" className="after:absolute after:inset-0 after:rounded-xl"
            aria-label={compact ? `Currently open. Show ${heading}` : `Open plan: ${heading}`} disabled={!open} onClick={() => open?.(markdown)}>{compact ? "Currently open" : "Open plan"}</Button>
        </div>
        <div className="grid grid-rows-[1fr] data-compact:grid-rows-[0fr] data-compact:opacity-0 motion-safe:[transition:grid-template-rows_180ms_ease-out,opacity_140ms_ease-out]" data-compact={compact || undefined} aria-hidden={compact || undefined}>
          <div className="min-h-0 overflow-hidden">
            <div className="px-4 pb-3">
              <h3 className="wrap-anywhere font-semibold">{heading}</h3>
              {excerpt && <div aria-hidden="true" inert className="mt-2 max-h-26 overflow-hidden text-muted-foreground mask-b-from-65%"><MessageText text={excerpt} /></div>}
            </div>
          </div>
        </div>
      </section>
      {index === blocks.length - 2 && decision?.(markdown)}
    </Fragment>
  })
}

export function PlanDecisionButtons({ approve, decline, cancel, disabled }: {
  approve: () => void; decline: () => void; cancel: () => void; disabled?: boolean
}) {
  return <div role="group" aria-label="Plan decision" className="flex flex-wrap justify-end gap-2">
    <Button type="button" size="sm" disabled={disabled} onClick={approve}>Approve</Button>
    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={decline}>Decline</Button>
    <Button type="button" size="sm" variant="ghost" onClick={cancel}>Cancel</Button>
  </div>
}

export function PlanDecision({ disabled, implement, revise, cancel }: {
  disabled: boolean; implement: () => void; revise: (feedback: string) => void; cancel: () => void
}) {
  const [feedback, setFeedback] = useState<string>()
  if (feedback === undefined) return <PlanDecisionButtons approve={implement} decline={() => setFeedback("")} cancel={cancel} disabled={disabled} />
  return <form aria-label="Plan decision" className="flex w-full flex-wrap items-center justify-end gap-2" onSubmit={event => {
    event.preventDefault()
    if (!disabled && feedback.trim()) revise(feedback.trim())
  }}>
    <Textarea className="basis-full" autoFocus aria-label="Requested plan changes" placeholder="What should change in the plan?"
      value={feedback} onChange={event => setFeedback(event.target.value)} />
    <Button type="submit" size="sm" disabled={disabled || !feedback.trim()}>Send changes</Button>
    <Button type="button" size="sm" variant="ghost" onClick={cancel}>Cancel</Button>
  </form>
}

export function PlanPane({ markdown }: { markdown: string }) {
  return <SelectableText className="p-5"><GenerativeUiReply.Provider value><MessageText text={markdown} /></GenerativeUiReply.Provider></SelectableText>
}
