import { createContext, useContext } from "react"
import { Note01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { MessageText } from "./message-text"

export const OpenPlan = createContext<((markdown: string) => void) | undefined>(undefined)
export const OpenedPlans = createContext<ReadonlySet<string>>(new Set())
export const planTitle = (markdown: string) => markdown.match(/^#\s+(.+)$/m)?.[1] || "Plan"
const planTag = /<proposed_plan>([\s\S]*?)<\/proposed_plan>/g
export const proposedPlans = (text: string) => [...text.matchAll(planTag)].map(match => match[1].trim())

export function PlanMessage({ text }: { text: string }) {
  const open = useContext(OpenPlan)
  const opened = useContext(OpenedPlans)
  const blocks = text.split(/(<proposed_plan>[\s\S]*?<\/proposed_plan>)/g)
  return blocks.map((block, index) => {
    if (!block.trim()) return null
    if (!open || !block.startsWith("<proposed_plan>")) return <MessageText key={index} text={block} />
    const markdown = block.slice(15, -16).trim()
    const compact = opened.has(markdown)
    const heading = planTitle(markdown)
    const excerpt = markdown.replace(/^#\s+[^\n]+\n?/, "").trimStart().slice(0, 1600)
    return <section key={index} aria-label={`Plan: ${heading}`} className="relative min-w-0 rounded-xl border bg-card">
      <div className="flex min-h-10 items-center justify-between gap-2 px-3">
        <span className="flex min-w-0 items-center gap-1.5 text-sm"><Icon icon={Note01Icon} size={15} className="shrink-0 text-muted-foreground" /><span className="truncate">{compact ? heading : "Plan"}</span></span>
        <Button type="button" variant="ghost" size="xs" className="after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
          aria-label={`Open plan: ${heading}`} onClick={() => open(markdown)}>{compact ? "Open" : "Open plan"}</Button>
      </div>
      <div className="plan-card-preview" data-compact={compact || undefined} aria-hidden={compact || undefined}>
        <div className="min-h-0 overflow-hidden">
          <div className="px-4 pb-3">
            <h3 className="wrap-anywhere font-semibold">{heading}</h3>
            {excerpt && <div aria-hidden="true" inert className="mt-2 max-h-26 overflow-hidden text-muted-foreground mask-b-from-65%"><MessageText text={excerpt} /></div>}
          </div>
        </div>
      </div>
    </section>
  })
}

export function PlanPane({ markdown }: { markdown: string }) {
  return <div className="p-5"><MessageText text={markdown} /></div>
}
