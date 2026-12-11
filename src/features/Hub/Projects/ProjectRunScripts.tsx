import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { uid } from "@/features/Sessions"
import { sameProjectFolder, validProjectScriptCommand, type CustomProjectScript, type ProjectFolder } from "@/shared/hub"

type FolderOption = ProjectFolder & { computer: string }
const folderValue = (folder: ProjectFolder) => JSON.stringify([folder.hostId, folder.directory])

export function ProjectRunScripts({ scripts = [], folders, busy, save }: {
  scripts?: CustomProjectScript[]
  folders: FolderOption[]
  busy: boolean
  save: (scripts: CustomProjectScript[]) => Promise<boolean>
}) {
  const [editing, setEditing] = useState<CustomProjectScript>()
  const draft = editing
  const selected = draft && folders.find(folder => sameProjectFolder(folder, draft.folder))
  const canSave = Boolean(draft?.name.trim() && validProjectScriptCommand(draft.command) && selected)
  const change = (changes: Partial<CustomProjectScript>) => setEditing(current => current && ({ ...current, ...changes }))
  const returnFocus = useRef<HTMLElement>(null)

  return <section className="rounded-lg border bg-(--settings-surface)">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <h3 className="font-medium">Custom scripts</h3>
      <Button type="button" size="sm" variant="outline" disabled={busy || !folders.length || scripts.length >= 100}
        onClick={event => {
          returnFocus.current = event.currentTarget
          const { hostId, directory } = folders[0]
          setEditing({ id: uid(), name: "", command: "", folder: { hostId, directory } })
        }}>Add script</Button>
    </header>
    {scripts.length ? <ul className="divide-y divide-border">
      {scripts.map(script => {
        const folder = folders.find(option => sameProjectFolder(option, script.folder))
        return <li key={script.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
          <div className="min-w-0 space-y-1">
            <p className="font-medium wrap-anywhere">{script.name}</p>
            <code className="block text-xs wrap-anywhere">{script.command}</code>
            <p className="text-xs text-muted-foreground wrap-anywhere">{folder?.computer ?? "Folder unavailable"} · {script.folder.directory}</p>
          </div>
          <div className="flex gap-1">
            <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Edit ${script.name}`}
              onClick={event => {
                returnFocus.current = event.currentTarget
                setEditing(script)
              }}>Edit</Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Remove ${script.name}`}
              onClick={() => void save(scripts.filter(item => item.id !== script.id))}>Remove</Button>
          </div>
        </li>
      })}
    </ul> : <p className="px-4 py-3 text-sm text-muted-foreground">No custom scripts yet.</p>}
    <Dialog open={Boolean(draft)} onOpenChange={open => { if (!open && !busy) setEditing(undefined) }}>
      <DialogContent onCloseAutoFocus={event => { event.preventDefault(); returnFocus.current?.focus() }}>
        {draft && <form className="space-y-4" onSubmit={event => {
          event.preventDefault()
          if (busy || !canSave) return
          const script = { ...draft, name: draft.name.trim(), command: draft.command.trim() }
          const next = scripts.some(item => item.id === script.id) ? scripts.map(item => item.id === script.id ? script : item) : [...scripts, script]
          void save(next).then(saved => { if (saved) setEditing(undefined) })
        }}>
          <DialogHeader>
            <DialogTitle>{scripts.some(item => item.id === draft.id) ? "Edit script" : "Add script"}</DialogTitle>
            <DialogDescription>The command runs in the selected folder on its computer.</DialogDescription>
          </DialogHeader>
          <label className="block space-y-1 text-sm">
            <span>Name</span>
            <Input value={draft.name} onChange={event => change({ name: event.target.value })} required maxLength={120} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Shell command</span>
            <Input className="font-mono" value={draft.command} onChange={event => change({ command: event.target.value })}
              placeholder="npm run dev" required maxLength={4096} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Folder</span>
            <select className="block h-9 w-full rounded-md border bg-background px-2 text-sm" value={selected ? folderValue(selected) : ""}
              onChange={event => {
                const folder = folders.find(option => folderValue(option) === event.target.value)
                if (folder) change({ folder: { hostId: folder.hostId, directory: folder.directory } })
              }} required>
              {!selected && <option value="" disabled>Choose a project folder</option>}
              {folders.map(folder => <option key={folderValue(folder)} value={folderValue(folder)}>{folder.computer} · {folder.directory}</option>)}
            </select>
          </label>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditing(undefined)}>Cancel</Button>
            <Button type="submit" disabled={busy || !canSave}>Save script</Button>
          </DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
  </section>
}
