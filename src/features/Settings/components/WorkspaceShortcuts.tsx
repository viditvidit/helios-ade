import { useEffect, useEffectEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { usePreferences } from "@/shared/PreferencesProvider"
import { eventShortcut, reservedShortcuts, shortcutKey, shortcutLabel, workspaceShortcutIds, workspaceShortcuts, type WorkspaceShortcut } from "@/shared/workspaceShortcuts"

export function WorkspaceShortcuts({ mac }: { mac: boolean }) {
  const { preferences: { shortcuts }, update } = usePreferences()
  const [recording, setRecording] = useState<WorkspaceShortcut>()
  const [error, setError] = useState("")

  function save(id: WorkspaceShortcut, key?: string) {
    const next = { ...shortcuts }
    if (key === undefined) delete next[id]
    else next[id] = key
    update({ shortcuts: next })
    setRecording(undefined)
    setError("")
  }

  function recordKey(id: WorkspaceShortcut, chord: string) {
    const conflict = workspaceShortcutIds.find(other => other !== id && shortcutKey(other, shortcuts) === chord)
    if (!chord) setError("Use a function key or a shortcut with the primary modifier.")
    else if (reservedShortcuts.has(chord)) setError("That shortcut is already used by the app or operating system.")
    else if (conflict) setError(`That shortcut is assigned to ${workspaceShortcuts[conflict].label}.`)
    else save(id, chord)
  }

  const onNativeKey = useEffectEvent((event: Event) => {
    if (recording) recordKey(recording, (event as CustomEvent<string>).detail)
  })
  useEffect(() => {
    window.addEventListener("helios-record-shortcut", onNativeKey)
    return () => window.removeEventListener("helios-record-shortcut", onNativeKey)
  }, [])

  return workspaceShortcutIds.map(id => {
    const { label, key: defaultKey } = workspaceShortcuts[id]
    const key = shortcutKey(id, shortcuts)
    const editing = recording === id
    const defaultUsed = workspaceShortcutIds.some(other => other !== id && defaultKey && shortcutKey(other, shortcuts) === defaultKey)
    return <div key={id} className="grid gap-1 px-4 py-2">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <span>{label}</span>
        <div className="flex items-center gap-1">
          <Button size="xs" variant="ghost" aria-label={`Change shortcut for ${label}`} aria-pressed={editing} data-shortcut-recording={editing || undefined}
            onClick={() => { setRecording(id); setError("") }}
            onBlur={() => { if (editing) { setRecording(undefined); setError("") } }}
            onKeyDown={event => {
              if (!editing || event.key === "Tab") return
              event.preventDefault()
              event.stopPropagation()
              if (event.nativeEvent.isComposing || event.repeat) return
              if (event.key === "Escape") { setRecording(undefined); setError(""); return }
              if (["Shift", "Control", "Meta", "Alt"].includes(event.key)) return
              recordKey(id, eventShortcut(event.nativeEvent, mac))
            }}>{editing ? "Press shortcut…" : <Kbd>{shortcutLabel(key, mac)}</Kbd>}</Button>
          {key && <Button size="xs" variant="ghost" aria-label={`Unassign shortcut for ${label}`} onClick={() => save(id, "")}>Unassign</Button>}
          {shortcuts[id] !== undefined && <Button size="xs" variant="ghost" aria-label={`Reset shortcut for ${label}`} disabled={defaultUsed}
            title={defaultUsed ? "The default shortcut is assigned to another action" : undefined} onClick={() => save(id)}>Reset</Button>}
        </div>
      </div>
      {editing && error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  })
}
