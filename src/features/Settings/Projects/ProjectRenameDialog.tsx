import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { projectName, type Project } from "@/features/Sessions"

export function ProjectRenameDialog({ project, update, close, returnFocus }: {
  project: Project
  update: (name: string) => void | Promise<void>
  close: () => void
  returnFocus: HTMLElement
}) {
  const id = useId()
  const [name, setName] = useState(() => projectName(project))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit() {
    const next = name.trim()
    if (!next || busy) return
    setBusy(true)
    setError("")
    try { await update(next); close() }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent showCloseButton={!busy} aria-describedby={undefined} onCloseAutoFocus={event => {
      if (returnFocus.isConnected) { event.preventDefault(); returnFocus.focus() }
    }}>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit() }}>
        <DialogHeader><DialogTitle>Rename project</DialogTitle></DialogHeader>
        <div className="space-y-2">
          <Label htmlFor={id}>Project name</Label>
          <Input id={id} value={name} required maxLength={120} disabled={busy} onFocus={event => event.currentTarget.select()} onChange={event => setName(event.target.value)} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={busy || !name.trim()}>Save name</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
