import { useEffect, useState } from "react"
import { UserMultipleIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { ModelPicker } from "@/components/ModelPicker"
import { Icon } from "@/components/ui/icon"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import type { TeamAccess, Assignment } from "@/shared/team"
import type { Model } from "@/shared/runner"
import type { Participant, ParticipantInput } from "@/shared/participants"

export function TeamPanel({ access, threadId, members, computerId, models, addWorker }: { access: TeamAccess; threadId: string; members: Participant[]; computerId?: string; models: readonly Model[]; addWorker?: (input: ParticipantInput) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [kind, setKind] = useState("task")
  const targetUnavailable = kind === "task" && !computerId
  const [worker, setWorker] = useState("")
  const [workerModel, setWorkerModel] = useState<string>()
  const modelId = models.some(model => model.id === workerModel) ? workerModel : undefined
  const eligibleWorkers = members.slice(1).filter(member => !member.nativeId ||
    assignments.some(assignment => assignment.workerId === member.id && !assignment.senderId))
  const [prompt, setPrompt] = useState("")
  const [commandId, setCommandId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [review, setReview] = useState<{ id: string; patch: string }>()
  useEffect(() => {
    if (!open) return
    let cancelled = false, polling = false
    const refresh = async () => {
      if (polling) return
      polling = true
      try { const next = await access.list(threadId); if (!cancelled) setAssignments(next) }
      catch (error) { if (!cancelled) setError(String(error)) }
      finally { polling = false }
    }
    void refresh(); const timer = setInterval(() => void refresh(), 1500)
    return () => { cancelled = true; clearInterval(timer) }
  }, [open, access, threadId])
  async function action(id: string, action: "cancel" | "review" | "integrate" | "reconcile") {
    setBusy(true); setError("")
    try { const next = await access.action(id, action); setAssignments(next.assignments); if (next.patch !== undefined) setReview({ id, patch: next.patch }); else setReview(undefined) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  async function createWorker() {
    if (!addWorker || !modelId || !members[0]) return
    setBusy(true); setError("")
    const id = crypto.randomUUID()
    let name = "Worker"
    for (let suffix = 2; members.some(member => member.name.toLowerCase() === name.toLowerCase()); suffix++) name = `Worker ${suffix}`
    try { await addWorker({ id, threadId, name, modelId }); setWorker(id); setCommandId(crypto.randomUUID()) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" variant="ghost" size="xs" aria-label="Team" title="Team">
      <Icon icon={UserMultipleIcon} />Team
    </Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Team</DialogTitle><DialogDescription>{members[0]?.name ?? "First participant"} leads this chat. Workers use isolated workspaces. Up to three agents can run at once.</DialogDescription></DialogHeader>
      <form className="flex flex-col gap-3" onSubmit={async event => {
        event.preventDefault(); if (!members[0] || !worker || !prompt.trim() || targetUnavailable) return
        setBusy(true); setError("")
        try { setAssignments(kind === "peer" ? await access.message({ id: commandId, threadId, recipientId: worker, prompt: prompt.trim() }) : await access.assign({ id: commandId, threadId, leadId: members[0].id, workerId: worker, prompt: prompt.trim(), mode: "build", computerId })); setPrompt(""); setCommandId(crypto.randomUUID()) }
        catch (error) { setError(error instanceof Error ? error.message : String(error)) }
        finally { setBusy(false) }
      }}>
        <Label htmlFor="team-kind">Action</Label>
        <Select value={kind} disabled={busy} onValueChange={value => { setKind(value); setWorker(""); setCommandId(crypto.randomUUID()) }}>
          <SelectTrigger id="team-kind"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="task">Assign task</SelectItem><SelectItem value="peer">Message peer</SelectItem></SelectContent>
        </Select>
        {kind === "peer" && <p className="text-xs text-muted-foreground">Address a participant explicitly. Peer replies are read-only; use assignments for code changes.</p>}
        {targetUnavailable && <p className="text-xs text-muted-foreground">Select an available computer to assign work.</p>}
        <Label htmlFor="team-worker">{kind === "peer" ? "Recipient" : "Worker"}</Label>
        <Select value={worker} disabled={busy} onValueChange={value => { setWorker(value); setCommandId(crypto.randomUUID()) }}>
          <SelectTrigger id="team-worker" className="w-full"><SelectValue placeholder="Select a participant" /></SelectTrigger>
          <SelectContent>{(kind === "peer" ? members : eligibleWorkers).map(member => <SelectItem key={member.id} value={member.id}>{member.name}</SelectItem>)}</SelectContent>
        </Select>
        {kind === "task" && addWorker && members[0] && <div className="flex flex-wrap items-center gap-2">
          <ModelPicker models={models} model={modelId} disabled={busy} label="Choose worker model" choose={setWorkerModel} />
          <Button type="button" size="xs" variant="outline" disabled={busy || !modelId} onClick={() => void createWorker()}>Add worker</Button>
        </div>}
        {kind === "task" && !members[0] && <p className="text-xs text-muted-foreground">Send a turn to establish the lead before adding a worker.</p>}
        <Label htmlFor="team-objective">Assignment</Label>
        <Textarea id="team-objective" value={prompt} maxLength={100000} disabled={busy} placeholder="Describe the task, constraints and expected result…" onChange={event => { setPrompt(event.target.value); setCommandId(crypto.randomUUID()) }} />
        <div className="flex justify-end"><Button size="sm" disabled={busy || !worker || !prompt.trim() || targetUnavailable}>{busy && <Spinner />}{kind === "peer" ? "Send message" : "Assign task"}</Button></div>
      </form>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-col divide-y" aria-label="Assignments">
        {assignments.map(a => <section key={a.id} className="flex flex-col gap-2 py-3">
          <div className="flex items-center justify-between gap-3"><strong className="text-sm font-medium">{members.find(p => p.id === a.workerId)?.name ?? "Worker"}</strong><Badge variant={a.state === "integrated" ? "success" : "neutral"}>{a.senderId && a.state === "integrated" ? "replied" : a.state}</Badge></div>
          {a.senderName && <p className="text-xs text-muted-foreground">From {a.senderName} · Peer message</p>}
          <p className="whitespace-pre-wrap text-sm">{a.prompt}</p>
          {a.summary && <pre className="tool-output text-xs">{a.summary}</pre>}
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
