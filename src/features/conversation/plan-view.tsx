import { createContext, useContext } from "react"
import { Button } from "@/components/ui/button"
import { MessageText } from "./message-text"

export const OpenPlan = createContext<((markdown: string) => void) | undefined>(undefined)
export const planTitle = (markdown: string) => markdown.match(/^#\s+(.+)$/m)?.[1] || "Plan"

export function PlanMessage({ text }: { text: string }) {
  const open = useContext(OpenPlan)
  const blocks = text.split(/(<proposed_plan>[\s\S]*?<\/proposed_plan>)/g)
  return blocks.map((block, index) => {
    if (!block.trim()) return null
    if (!open || !block.startsWith("<proposed_plan>")) return <MessageText key={index} text={block} />
    const markdown = block.slice(15, -16).trim()
    return <Button key={index} variant="outline" className="h-auto w-full justify-between gap-3 py-3 text-left" onClick={() => open(markdown)}>
      <span className="truncate">{planTitle(markdown)}</span><span className="shrink-0 text-xs text-muted-foreground">Open plan →</span>
    </Button>
  })
}

export function PlanPane({ markdown }: { markdown: string }) {
  return <div className="p-5"><MessageText text={markdown} /></div>
}
