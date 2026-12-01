import { useMemo, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { projectVisible } from "@/shared/hub"
import type { NativeChat, SourceChat } from "@/shared/imports"
import { mergeHistory, projectName, type DesktopState } from "@/features/Sessions"
import type { HubClient } from "../client"

const key = (chat: NativeChat) => `${chat.accountId}\0${chat.nativeId}`
const shown = 200

/** Lists the chats in each agent's own history, opens them read-only, and imports the ones the user picks. */
export function NativeChatBrowser({ client, accountIds, state, restore, lock }: {
  client: HubClient; accountIds: string[]; state: DesktopState; restore: (state: DesktopState) => void; lock: (busy: boolean) => void
}) {
  const [chats, setChats] = useState<NativeChat[]>()
  const [warnings, setWarnings] = useState<string[]>([])
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState(""), [picked, setPicked] = useState<Set<string>>(new Set()), [projectId, setProjectId] = useState("")
  const [viewing, setViewing] = useState<{ chat: NativeChat; transcript?: SourceChat; error?: string }>()
  const [status, setStatus] = useState("")
  const visible = useMemo(() => (chats ?? []).filter(chat => `${chat.title} ${chat.directory} ${chat.accountName}`.toLowerCase().includes(filter.toLowerCase())), [chats, filter])
  const importable = (chat: NativeChat) => !chat.imported && !!(chat.projectId || projectId)

  async function load() {
    setLoading(true); setWarnings([]); setStatus(""); setPicked(new Set())
    try {
      const result = await client.api<{ chats: NativeChat[]; warnings: string[] }>("/imports/list", { accountIds }, AbortSignal.timeout(120_000))
      setChats(result.chats); setWarnings(result.warnings)
    } catch (error) { setWarnings([String(error)]) }
    finally { setLoading(false) }
  }
  async function view(chat: NativeChat) {
    setViewing({ chat })
    try { setViewing({ chat, transcript: await client.api<SourceChat>("/imports/view", { accountId: chat.accountId, nativeId: chat.nativeId, directory: chat.directory }, AbortSignal.timeout(120_000)) }) }
    catch (error) { setViewing({ chat, error: error instanceof Error ? error.message : String(error) }) }
  }
  async function importPicked() {
    const selections = chats!.filter(chat => picked.has(key(chat)) && importable(chat)).map(chat => ({ accountId: chat.accountId, nativeId: chat.nativeId, projectId: chat.projectId ? undefined : projectId }))
    setBusy(true); lock(true); setWarnings([]); setStatus("")
    try {
      const result = await client.importChats(state, selections)
      restore(mergeHistory(state, result.projects)); setWarnings(result.warnings)
      if (!result.warnings.length) {
        setChats(current => current?.map(chat => picked.has(key(chat)) && importable(chat) ? { ...chat, imported: true } : chat))
        setStatus(`${selections.length} ${selections.length === 1 ? "chat" : "chats"} imported. Open them in the project sidebar.`); setPicked(new Set())
      } else setStatus("Some chats were not imported. Refresh the list to see what changed.")
    } catch (error) { setWarnings([String(error)]) }
    finally { setBusy(false); lock(false) }
  }
  const toggle = (chat: NativeChat) => setPicked(current => { const next = new Set(current); if (!next.delete(key(chat))) next.add(key(chat)); return next })
  const selectAll = () => setPicked(new Set(visible.filter(importable).map(key)))

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={loading || busy || !accountIds.length} onClick={() => void load()}>{loading && <Spinner />}{chats ? "Refresh list" : "Browse chats"}</Button>
      <p className="text-xs text-muted-foreground">Reads each agent’s own history. Nothing is imported until you choose it.</p>
    </div>
    {chats && <>
      <div className="space-y-1"><Label htmlFor="native-chat-search">Find a chat</Label>
        <Input id="native-chat-search" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Title, folder or account" /></div>
      <div className="space-y-1"><Label htmlFor="native-chat-project">Project for chats outside your projects</Label>
        <Select value={projectId} disabled={busy} onValueChange={setProjectId}><SelectTrigger id="native-chat-project"><SelectValue placeholder="Choose a project" /></SelectTrigger>
          <SelectContent>{state.projects.filter(project => project.id && projectVisible(project)).map(project => <SelectItem key={project.id} value={project.id!}>{projectName(project)}</SelectItem>)}</SelectContent></Select></div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="xs" variant="outline" disabled={busy || !visible.some(importable)} onClick={selectAll}>Select all importable</Button>
        <Button size="xs" variant="ghost" disabled={busy || !picked.size} onClick={() => setPicked(new Set())}>Clear</Button>
        <Button size="sm" className="ml-auto" disabled={busy || !picked.size} onClick={() => void importPicked()}>{busy && <Spinner />}Import {picked.size || ""} {picked.size === 1 ? "chat" : "chats"}</Button>
      </div>
      <ul className="max-h-80 overflow-y-auto rounded-lg border" aria-label="Agent chats">
        {visible.slice(0, shown).map(chat => <li key={key(chat)} className="flex items-start gap-3 border-b p-3 last:border-b-0">
          <input type="checkbox" className="mt-1 size-4 accent-primary" aria-label={`Select ${chat.title}`} disabled={busy || !importable(chat)} checked={picked.has(key(chat))} onChange={() => toggle(chat)} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{chat.title}</p>
            <p className="truncate text-xs text-muted-foreground">{chat.accountName} · {chat.directory}</p>
            <p className="text-xs text-muted-foreground">{chat.updatedAt ? new Date(chat.updatedAt).toLocaleString() : "No date"}{!chat.projectId && !chat.imported && " · No matching project"}</p>
          </div>
          {chat.imported && <Badge variant="secondary">In Helios</Badge>}
          <Button size="xs" variant="outline" onClick={() => void view(chat)}>View</Button>
        </li>)}
        {!visible.length && <li className="p-3 text-sm text-muted-foreground">No chats found.</li>}
      </ul>
      {visible.length > shown && <p className="text-xs text-muted-foreground">Showing the first {shown} matches. Refine your search to see more.</p>}
    </>}
    {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
    {!!warnings.length && <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
    {viewing && <Dialog open onOpenChange={open => { if (!open) setViewing(undefined) }}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader><DialogTitle className="truncate">{viewing.chat.title}</DialogTitle></DialogHeader>
        {!viewing.transcript && !viewing.error && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />Reading the transcript…</p>}
        {viewing.error && <p role="alert" className="text-sm text-destructive">{viewing.error}</p>}
        {viewing.transcript && <div className="space-y-4 text-sm">
          {viewing.transcript.turns.map(turn => <div key={turn.id} className="space-y-2">
            {turn.prompt && <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{turn.prompt}</p>}
            {turn.parts.map((part, index) => part.type === "text" && part.text ? <p key={index} className="whitespace-pre-wrap">{part.text}</p> : null)}
          </div>)}
          {!viewing.transcript.turns.length && <p className="text-muted-foreground">This chat has no readable messages.</p>}
          {viewing.transcript.gaps.map((gap, index) => <p key={index} className="text-xs text-muted-foreground">{gap}</p>)}
        </div>}
      </DialogContent>
    </Dialog>}
  </div>
}
