import { useCallback, useEffect, useState } from "react"
import { Add01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ModelPicker } from "@/components/model-picker"
import { Spinner } from "@/components/ui/spinner"
import type { Participant, ParticipantAccess } from "@/shared/participants"
import type { Model } from "@/shared/runner"

export function useParticipants(access: ParticipantAccess | undefined, threadId: string, running: boolean) {
  const [members, setMembers] = useState<Participant[]>([])
  const [loading, setLoading] = useState(Boolean(access))
  const [error, setError] = useState("")
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision(value => value + 1), [])
  useEffect(() => {
    if (!access) return
    let cancelled = false
    setLoading(true); setError("")
    void access.list(threadId).then(value => { if (!cancelled) setMembers(value) }, error => {
      if (!cancelled) setError(`${error instanceof Error ? error.message : String(error)} Retry loading participants.`)
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [access, threadId, running, revision])
  return { members, setMembers, loading, error, retry }
}

export function ParticipantPicker({ access, threadId, members, selected, models, disabled, choose, added }: {
  access: ParticipantAccess; threadId: string; members: Participant[]; selected?: string; models: readonly Model[]; disabled: boolean
  choose: (member: Participant) => void; added: (members: Participant[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [modelId, setModelId] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [commandId, setCommandId] = useState(() => crypto.randomUUID())
  const model = modelId ?? models[0]?.id
  return <div className="participant-controls">
    <label htmlFor={`participant-${threadId}`} className="text-muted-foreground">Participant</label>
    <select id={`participant-${threadId}`} value={selected ?? ""} disabled={disabled || !members.length}
      title={members.find(member => member.id === selected)?.name}
      className="participant-select" onChange={event => {
        const member = members.find(member => member.id === event.target.value)
        if (member) choose(member)
      }}>
      {!members.length && <option value="">Codex</option>}
      {members.map(member => <option key={member.id} value={member.id}>{member.name}{member.runtimeHostId ? ` · ${models.find(m => m.id === member.modelId)?.provider?.split(" · ")[0] ?? "Remote device"}` : ""}</option>)}
    </select>
    <Dialog open={open} onOpenChange={next => { if (saving) return; setOpen(next); if (next) { setName(""); setError(""); setModelId(undefined); setCommandId(crypto.randomUUID()) } }}>
      <DialogTrigger asChild><Button type="button" size="icon-xs" variant="ghost" title="Add participant" aria-label="Add participant" disabled={disabled || !models.length}><Icon icon={Add01Icon} /></Button></DialogTrigger>
      <DialogContent showCloseButton={!saving} className="motion-reduce:animate-none" overlayClassName="motion-reduce:animate-none">
        <DialogHeader><DialogTitle>Add participant</DialogTitle><DialogDescription>Choose an account on this computer or a connected device. Each participant keeps its own session and receives the shared context.</DialogDescription></DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={async event => {
          event.preventDefault()
          if (!model || !name.trim()) return
          setSaving(true); setError("")
          try {
            const next = await access.add({ id: commandId, threadId, name: name.trim(), modelId: model })
            added(next); choose(next.find(member => member.id === commandId)!); setOpen(false)
          } catch (error) { setError(`${error instanceof Error ? error.message : String(error)} Retry adding this participant.`) }
          finally { setSaving(false) }
        }}>
          <Label htmlFor={`participant-name-${threadId}`}>Name</Label>
          <Input id={`participant-name-${threadId}`} required maxLength={80} value={name} disabled={saving} placeholder="Planner or Implementer" onChange={event => { setName(event.target.value); setCommandId(crypto.randomUUID()) }} />
          <Label>Account and model</Label>
          <ModelPicker models={models} model={model} disabled={saving} label="Account and model" choose={value => { setModelId(value); setCommandId(crypto.randomUUID()) }} />
          <p className="text-xs text-muted-foreground">{models.find(entry => entry.id === model)?.provider ?? "Choose a connected account"}</p>
          {error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving || !model || !name.trim()}>{saving && <Spinner className="motion-reduce:animate-none" />}Add participant</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </div>
}
