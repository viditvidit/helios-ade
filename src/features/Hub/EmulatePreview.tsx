import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { ConversationTimeline } from "@/features/Conversations/ConversationTimeline"
import type { Turn } from "@/features/Sessions"

const providers = {
  codex: { name: "Codex", detail: "Reviewed the workspace and grouped the changes by file." },
  claude: { name: "Claude Code", detail: "Read the relevant files and summarized the existing behavior." },
  cursor: { name: "Cursor", detail: "Searched the workspace for the chat component." },
  antigravity: { name: "Antigravity", detail: "Reviewed the project structure and prepared a summary." },
} as const

export function EmulatePreview() {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [agent, setAgent] = useState<keyof typeof providers>("codex")
  const [state, setState] = useState<"reply" | "working" | "failed" | "stopped">("reply")
  const { name, detail } = providers[agent]
  // ponytail: preview the real renderer with fixture turns until these runners exist.
  const turn: Turn = {
    id: agent, participantName: name, prompt: "What did you find?",
    parts: state === "reply" ? [
      { type: "text", phase: "reasoning", text: detail },
      { type: "text", text: "The chat view is ready.\n\n- **Messages** display in order.\n- Work details can be expanded above." },
    ] : state === "failed" ? [] : [{ type: "text", text: "I started reviewing the workspace…" }],
    stopped: state === "stopped" || undefined,
    error: state === "failed" ? `Scripted ${name} connection error.` : undefined,
  }

  return <aside aria-label="Provider emulator" className="fixed bottom-4 right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2">
    {open && <section id={id} aria-label="Scripted chat preview" className="flex max-h-[70dvh] w-96 max-w-full flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-lg">
      <div className="flex flex-wrap gap-3 border-b p-3">
        <label className="flex flex-col gap-1 text-xs font-medium">Provider
          <select value={agent} onChange={event => setAgent(event.target.value as keyof typeof providers)} className="rounded-md border bg-background px-2 py-1 text-sm">
            {Object.entries(providers).map(([key, provider]) => <option key={key} value={key}>{provider.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">Chat state
          <select value={state} onChange={event => setState(event.target.value as typeof state)} className="rounded-md border bg-background px-2 py-1 text-sm">
            <option value="reply">Reply</option><option value="working">Working</option>
            <option value="failed">Failed</option><option value="stopped">Stopped</option>
          </select>
        </label>
      </div>
      <div className="overflow-auto p-3">
        <ConversationTimeline agent={agent === "claude" ? null : agent} turns={[turn]} running={state === "working"} sourceChat={false} />
      </div>
    </section>}
    <Button type="button" variant="outline" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)} className="shadow-md">{open ? "Close preview" : "Emulate provider"}</Button>
  </aside>
}
