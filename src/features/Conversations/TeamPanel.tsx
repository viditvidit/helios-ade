import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import type { TeamAccess, Assignment } from "@/shared/team"

export function TeamPanel({ access, threadId }: { access: TeamAccess; threadId: string }) {
  const [open, setOpen] = useState(false)
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [review, setReview] = useState<{ id: string; patch: string }>()
  useEffect(() => {
    let cancelled = false, polling = false
    const refresh = async () => {
      if (polling) return
      polling = true
      try { const next = await access.list(threadId); if (!cancelled) setAssignments(next) }
      catch (error) { if (!cancelled) setError(String(error)) }
      finally { polling = false }
    }
    void refresh(); const timer = open ? setInterval(() => void refresh(), 1500) : undefined
    return () => { cancelled = true; clearInterval(timer) }
  }, [open, access, threadId])
  async function action(id: string, action: "cancel" | "review" | "integrate" | "reconcile") {
    setBusy(true); setError("")
    try { const next = await access.action(id, action); setAssignments(next.assignments); if (next.patch !== undefined) setReview({ id, patch: next.patch }); else setReview(undefined) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  if (!assignments.length) return null
  return <Dialog open={open} onOpenChange={setOpen}>
    <div className="chat-controls composer-shelf" role="group" aria-label="Chat controls">
      <div className="chat-control-actions">
        <DialogTrigger asChild><Button type="button" variant="ghost" size="xs">Previous Team work</Button></DialogTrigger>
      </div>
    </div>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Previous Team work</DialogTitle><DialogDescription>Review results and recover assignments created before delegated chats.</DialogDescription></DialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-col divide-y" aria-label="Assignments">
        {assignments.map(a => <section key={a.id} className="flex flex-col gap-2 py-3">
          <div className="flex items-center justify-between gap-3"><strong className="text-sm font-medium">{a.senderId ? "Peer message" : "Assignment"}</strong><Badge variant={a.state === "integrated" ? "success" : "neutral"}>{a.senderId && a.state === "integrated" ? "replied" : a.state}</Badge></div>
          {a.senderName && <p className="text-xs text-muted-foreground">From {a.senderName} · Peer message</p>}
          <p className="whitespace-pre-wrap text-sm">{a.prompt}</p>
          {a.summary && <pre className="tool-output text-xs">{a.summary}</pre>}
          {a.state === "queued" && <Button className="self-start" size="xs" variant="outline" onClick={() => {
            void navigator.clipboard.writeText(a.prompt).catch(error => setError(String(error)))
          }}>Copy task</Button>}
          {a.error && <p className="text-xs text-destructive">{a.error}</p>}
          {a.workspace && <details className="text-xs text-muted-foreground"><summary>Workspace</summary><p className="break-all">{a.workspace}</p></details>}
          <div className="flex flex-wrap gap-2">
            {["queued", "running", "cancelling", "review"].includes(a.state) && <Button size="xs" variant="outline" disabled={busy} onClick={() => void action(a.id, "cancel")}>Cancel task</Button>}
            {a.patch && <Button size="xs" variant="outline" disabled={busy} onClick={() => void action(a.id, "review")}>Review result</Button>}
            {a.state === "uncertain" && <Button size="xs" variant="outline" disabled={busy} onClick={() => void action(a.id, "reconcile")}>Reconcile</Button>}
          </div>
          {review?.id === a.id && <><pre className="tool-output max-h-64" tabIndex={0}>{review.patch || "No file changes."}</pre>{a.state === "review" && <div className="flex justify-end"><Button size="sm" disabled={busy} onClick={() => void action(a.id, "integrate")}>Integrate reviewed changes</Button></div>}</>}
        </section>)}
      </div>
    </DialogContent>
  </Dialog>
}
