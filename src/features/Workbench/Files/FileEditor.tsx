import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { ReloadIcon, Search01Icon } from "@hugeicons/core-free-icons"
import type { EditorView } from "@codemirror/view"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { useWorkspaceAccess } from "@/features/Hub"
import { CodeEditor, findInCodeEditor } from "./CodeEditor"
import { fileEditDraft, fileEditDirty, setFileEditDraft, subscribeFileEdits, type EditableFile } from "./fileEditDrafts"
import type { Delimiter } from "./delimitedFile"

const FileDelimited = lazy(() => import("./FileDelimited"))

export default function FileEditor({
  tabId, active = true, directory, path, headerClass, headerPath, openInEditor, explicit, wrap = false, refreshKey = 0,
  beforeActions, afterActions, onDone, onSaved, onUnsupported, delimited,
}: {
  tabId: string; active?: boolean; directory: string; path: string; headerClass: string; headerPath: ReactNode; openInEditor: ReactNode
  explicit: boolean; wrap?: boolean; refreshKey?: number; beforeActions?: ReactNode; afterActions?: ReactNode
  onDone: () => void; onSaved: () => void; onUnsupported?: () => void
  delimited?: { delimiter: Delimiter; preview: boolean; showSource: () => void }
}) {
  const access = useWorkspaceAccess()
  const view = useRef<EditorView>(null)
  const editingCell = useRef(false)
  const [readError, setReadError] = useState<string>()
  const [reloadCount, setReloadCount] = useState(0)
  const [confirmAction, setConfirmAction] = useState<"discard" | "reload" | "overwrite">()
  const subscribe = useCallback((listener: () => void) => subscribeFileEdits(listener, tabId), [tabId])
  const snapshot = useCallback(() => fileEditDraft(tabId), [tabId])
  const draft = useSyncExternalStore(subscribe, snapshot)
  const dirty = fileEditDirty(draft)
  const unsupported = useEffectEvent(() => onUnsupported?.())

  useEffect(() => {
    if (!active || editingCell.current) return
    const existing = fileEditDraft(tabId)
    // Never overwrite unsaved edits or an in-flight save on background refresh.
    if (existing && (fileEditDirty(existing) || existing.saving)) return
    let live = true
    void access.invoke<EditableFile>("project_edit_file", { directory, path }).then(base => {
      if (!live || editingCell.current) return
      const current = fileEditDraft(tabId)
      if (current && (fileEditDirty(current) || current.saving)) return
      if (current && current.base.hash === base.hash && current.text === base.text) return
      setReadError(undefined)
      setFileEditDraft(tabId, { base, text: base.text })
    }, error => {
      if (!live) return
      if (!explicit && !fileEditDraft(tabId)) {
        unsupported()
        return
      }
      setReadError(error instanceof Error ? error.message : String(error))
    })
    return () => { live = false }
  }, [access, active, directory, explicit, path, refreshKey, reloadCount, tabId])

  async function save(overwrite = false) {
    const submitted = fileEditDraft(tabId)
    if (!submitted || submitted.saving || (!overwrite && !fileEditDirty(submitted))) return
    setFileEditDraft(tabId, { ...submitted, saving: true, error: undefined, conflict: false })
    try {
      const expectedHash = overwrite
        ? (await access.invoke<EditableFile>("project_edit_file", { directory, path })).hash
        : submitted.base.hash
      const hash = await access.invoke<string>("project_save_file", {
        directory, path, text: submitted.text, expectedHash, id: crypto.randomUUID(),
      })
      const current = fileEditDraft(tabId)
      if (current) setFileEditDraft(tabId, { base: { text: submitted.text, hash }, text: current.text, saved: true })
      onSaved()
    } catch (error) {
      const current = fileEditDraft(tabId)
      const message = error instanceof Error ? error.message : String(error)
      if (current) setFileEditDraft(tabId, { ...current, saving: false, error: message, conflict: message.includes("changed on disk") })
    }
  }

  async function reloadFromDisk() {
    const current = fileEditDraft(tabId)
    if (current?.saving) return
    try {
      const base = await access.invoke<EditableFile>("project_edit_file", { directory, path })
      setFileEditDraft(tabId, { base, text: base.text })
      setReadError(undefined)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (current) setFileEditDraft(tabId, { ...current, error: message, conflict: false })
      else setReadError(message)
    }
  }

  function discard() {
    const current = fileEditDraft(tabId)
    if (!current || current.saving) return
    setFileEditDraft(tabId, { base: current.base, text: current.base.text })
  }

  const update = useCallback((text: string) => {
    const current = fileEditDraft(tabId)
    if (current && current.text !== text) setFileEditDraft(tabId, { ...current, text, saved: false })
  }, [tabId])

  const saveLatest = useEffectEvent(() => void save())
  const handleSave = useCallback(() => saveLatest(), [])

  function find() {
    if (delimited?.preview) {
      delimited.showSource()
      requestAnimationFrame(() => findInCodeEditor(view.current))
    } else findInCodeEditor(view.current)
  }

  return <>
    <div className={headerClass}>
      {headerPath}
      <span className="text-xs text-muted-foreground empty:hidden" role="status">{dirty ? "Unsaved" : draft?.saved ? "Saved" : ""}</span>
      {(!explicit || delimited) && beforeActions}
      {openInEditor}
      {(explicit || dirty) && <>
        <Button type="button" size="xs" disabled={!dirty || draft?.saving} onClick={() => void save()}>{draft?.saving ? "Saving…" : "Save"}</Button>
        <Button type="button" size="xs" variant="ghost" disabled={draft?.saving} onClick={() => dirty ? setConfirmAction("discard") : explicit ? onDone() : discard()}>{explicit ? (dirty ? "Discard draft" : "Done") : "Discard"}</Button>
      </>}
      {!explicit && afterActions}
      <IconButton data-workspace-find label="Find in file" title="Find in file" size="icon-xs" disabled={!draft} onClick={find}><Icon icon={Search01Icon} /></IconButton>
      {!explicit && <IconButton label="Refresh file" title="Refresh file" size="icon-xs" disabled={dirty || draft?.saving} onClick={() => setReloadCount(count => count + 1)}><Icon icon={ReloadIcon} /></IconButton>}
    </div>
    <div className="mx-1.5 mb-1.5 flex min-h-0 flex-1 flex-col">
      {(readError || draft?.error) && <div className="flex flex-wrap items-center gap-2 px-2 pb-2" role="alert">
        <p className="text-xs text-destructive">{readError ?? draft?.error}</p>
        {draft?.conflict && <>
          <Button type="button" size="xs" variant="outline" disabled={draft.saving} onClick={() => setConfirmAction("reload")}>Reload from disk</Button>
          <Button type="button" size="xs" variant="destructive" disabled={draft.saving} onClick={() => setConfirmAction("overwrite")}>Overwrite file</Button>
        </>}
      </div>}
      {draft ? delimited?.preview ? <Suspense fallback={<p className="px-2 py-1 text-xs text-muted-foreground" role="status">Opening table…</p>}>
        <FileDelimited text={draft.text} delimiter={delimited.delimiter} tabId={tabId} onChange={update} onCellEditing={value => { editingCell.current = value }} />
      </Suspense> : <CodeEditor path={path} text={draft.text} wrap={wrap} autoFocus={explicit} viewRef={view} onSave={handleSave} onChange={update} />
      : !readError && <p className="px-2 py-1 text-xs text-muted-foreground" role="status">Opening file…</p>}
    </div>
    <Dialog open={!!confirmAction} onOpenChange={open => { if (!open) setConfirmAction(undefined) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{confirmAction === "overwrite" ? "Overwrite changes on disk?" : confirmAction === "reload" ? "Reload from disk?" : "Discard unsaved changes?"}</DialogTitle>
          <DialogDescription>{confirmAction === "overwrite"
            ? `${path} changed on disk since you opened it. Saving will replace those changes with your draft.`
            : confirmAction === "reload"
            ? `Reloading ${path} from disk will replace your unsaved edits.`
            : `${path} has unsaved edits.`}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setConfirmAction(undefined)}>{confirmAction === "overwrite" ? "Cancel" : "Keep editing"}</Button>
          <Button type="button" variant="destructive" onClick={() => {
            const action = confirmAction
            setConfirmAction(undefined)
            if (action === "discard") { if (explicit) onDone(); else discard() }
            else if (action === "reload") void reloadFromDisk()
            else if (action === "overwrite") void save(true)
          }}>{confirmAction === "overwrite" ? "Overwrite file" : confirmAction === "reload" ? "Reload" : "Discard changes"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
