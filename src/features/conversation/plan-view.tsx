import { createContext, useContext, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { MessageText } from "./message-text"

export const OpenPlan = createContext<((markdown: string) => void) | undefined>(undefined)
const title = (markdown: string) => markdown.match(/^#\s+(.+)$/m)?.[1] || "Plan"

export function PlanMessage({ text }: { text: string }) {
  const open = useContext(OpenPlan)
  const blocks = text.split(/(<proposed_plan>[\s\S]*?<\/proposed_plan>)/g)
  return blocks.map((block, index) => {
    if (!block.trim()) return null
    if (!open || !block.startsWith("<proposed_plan>")) return <MessageText key={index} text={block} />
    const markdown = block.slice(15, -16).trim()
    return <Button key={index} variant="outline" className="h-auto w-full justify-between gap-3 py-3 text-left" onClick={() => open(markdown)}>
      <span className="truncate">{title(markdown)}</span><span className="shrink-0 text-xs text-muted-foreground">Open plan →</span>
    </Button>
  })
}

export function PlanPane({ markdown, close }: { markdown: string; close: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [markdown])
  return <section className="flex min-h-0 flex-1 flex-col" aria-label="Plan" onKeyDown={event => { if (event.key === "Escape") close() }}>
    <header className="flex shrink-0 items-center justify-between gap-3 border-b p-4">
      <h2 ref={heading} tabIndex={-1} className="truncate text-sm font-medium">{title(markdown)}</h2>
      <Button size="xs" variant="ghost" onClick={close}>Close plan</Button>
    </header>
    <div className="min-h-0 flex-1 overflow-auto p-5"><MessageText text={markdown} /></div>
  </section>
}
