import { useMemo, useRef, useState } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SourceTranscriptDialog } from "@/components/SourceTranscriptDialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { projectVisible } from "@/shared/hub"
import type { NativeChat, SourceChat } from "@/shared/imports"
import type { AccountView } from "@/shared/runtime"
import { mergeHistory, projectName, type DesktopState } from "@/features/Sessions"
import type { HubClient } from "../client"

const key = (chat: NativeChat) => `${chat.accountId}\0${chat.nativeId}`
const shown = 200
const agentIcons = ["codex", "cursor", "antigravity", "claude", "opencode"] as const
/** Accounts that sign in as the same person share one pill, with their chats listed together. */
const agentGroups = (accounts: AccountView[]) => {
  const groups = new Map<string, AccountView[]>()
  for (const account of accounts) {
    const id = `${account.providerKind ?? "codex"}\0${account.identity ?? account.id}`
    groups.set(id, [...(groups.get(id) ?? []), account])
  }
  return [...groups.values()]
}
const readable = (transcript: SourceChat) => transcript.turns.filter(turn => turn.prompt || turn.parts.some(part => part.type === "text" && part.text))

/** Lists the chats in each agent's own history, reads them without importing, and adds the ones the user picks. */
export function NativeChatBrowser({ client, accounts, state, restore, lock }: {
  client: HubClient; accounts: AccountView[]; state: DesktopState; restore: (state: DesktopState) => void; lock: (busy: boolean) => void
}) {
  const [accountId, setAccountId] = useState("")  // the lead account of the chosen pill
  const [lists, setLists] = useState<Record<string, NativeChat[]>>({})
  const [empty, setEmpty] = useState<Set<string>>(new Set())
  const groups = useMemo(() => agentGroups(accounts), [accounts])
  const accountIds = groups.find(group => group[0].id === accountId)?.map(account => account.id) ?? []
  const chats = lists[accountId]
  const [warnings, setWarnings] = useState<string[]>([])
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState(""), [picked, setPicked] = useState<Set<string>>(new Set()), [projectId, setProjectId] = useState("")
  const [viewing, setViewing] = useState<{ chat: NativeChat; transcript?: SourceChat; error?: string }>()
  const [status, setStatus] = useState("")
  const viewRequest = useRef(0)
  const visible = useMemo(() => (chats ?? []).filter(chat => `${chat.title} ${chat.directory} ${chat.accountName}`.toLowerCase().includes(filter.toLowerCase())), [chats, filter])
  const importable = (chat: NativeChat) => !chat.state && !empty.has(key(chat)) && !!(chat.projectId || projectId)

  async function load(id: string, ids: string[]) {
    setAccountId(id); setPicked(new Set()); setStatus(""); setWarnings([])
    if (lists[id] && id !== accountId) return
    setLoading(true)
    try {
      const result = await client.api<{ chats: NativeChat[]; warnings: string[] }>("/imports/list", { accountIds: ids }, AbortSignal.timeout(120_000))
      setLists(current => ({ ...current, [id]: result.chats })); setWarnings(result.warnings)
    } catch (error) { setWarnings([String(error)]) }
    finally { setLoading(false) }
  }
  async function importProject() {
    setBusy(true); lock(true); setWarnings([]); setStatus("")
    try {
      const result = await client.refreshHistory(state, accountIds)
      restore(mergeHistory(state, result.projects)); setWarnings(result.warnings)
      if (!result.warnings.length) {
        setLists(current => ({ ...current, [accountId]: current[accountId]?.map(chat => chat.projectId && !chat.state ? { ...chat, state: "added" as const } : chat) ?? [] }))
        setStatus("Chats from your project folders are added. Import them below.")
      }
    } catch (error) { setWarnings([String(error)]) }
    finally { setBusy(false); lock(false) }
  }
  async function view(chat: NativeChat) {
    // A reply only counts while its dialog is still the one the user is looking at.
    const request = ++viewRequest.current
    const current = () => request === viewRequest.current
    setViewing({ chat })
    try {
      const transcript = await client.api<SourceChat>("/imports/view", { accountId: chat.accountId, nativeId: chat.nativeId, directory: chat.directory }, AbortSignal.timeout(120_000))
      const turns = readable(transcript)
      if (turns.length) { if (current()) setViewing({ chat, transcript: { ...transcript, turns } }) }
      else {
        if (current()) setViewing(undefined)
        setEmpty(known => new Set(known).add(key(chat))); setPicked(known => { const next = new Set(known); next.delete(key(chat)); return next })
      }
    } catch (error) { if (current()) setViewing({ chat, error: error instanceof Error ? error.message : String(error) }) }
  }
  async function importPicked() {
    const selections = chats!.filter(chat => picked.has(key(chat)) && importable(chat)).map(chat => ({ accountId: chat.accountId, nativeId: chat.nativeId, projectId: chat.projectId ? undefined : projectId }))
    setBusy(true); lock(true); setWarnings([]); setStatus("")
    try {
      const result = await client.importChats(state, selections)
      restore(mergeHistory(state, result.projects)); setWarnings(result.warnings)
      if (!result.warnings.length) {
        setLists(current => ({ ...current, [accountId]: current[accountId]?.map(chat => picked.has(key(chat)) && importable(chat) ? { ...chat, state: "added" as const } : chat) ?? [] }))
        setStatus(`${selections.length} ${selections.length === 1 ? "chat" : "chats"} added. Import ${selections.length === 1 ? "it" : "them"} below.`); setPicked(new Set())
      } else setStatus("Some chats were not added. Refresh the list to see what changed.")
    } catch (error) { setWarnings([String(error)]) }
    finally { setBusy(false); lock(false) }
  }
  const agent = groups.find(group => group[0].id === accountId)?.[0]
  const toggle = (chat: NativeChat) => setPicked(current => { const next = new Set(current); if (!next.delete(key(chat))) next.add(key(chat)); return next })
  // Only the rows on screen are selected, so each can be deselected and the batch stays within the server's limit.
  const selectAll = () => { setPicked(new Set(visible.slice(0, shown).filter(importable).map(key))); if (visible.length > shown) setStatus(`Selected from the first ${shown} matches. Refine your search to select more.`) }

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Agents">
      {groups.map(([account, ...others]) => {
        const kind = account.providerKind ?? "codex"
        return <Button key={account.id} size="sm" variant={account.id === accountId ? "secondary" : "outline"} aria-pressed={account.id === accountId}
          className="rounded-full" disabled={loading || busy} onClick={() => void load(account.id, [account.id, ...others.map(other => other.id)])}>
          {(agentIcons as readonly string[]).includes(kind) && <AgentIcon agent={kind as typeof agentIcons[number]} compact />}{account.name}
        </Button>
      })}
    </div>
    {!agent && <p className="text-xs text-muted-foreground">Choose an agent to read its chat history. Nothing is added until you choose it.</p>}
    {loading && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />Reading {agent?.name}…</p>}
    {chats && agent && <>
      <div className="space-y-1"><Label htmlFor="native-chat-search">Find a chat</Label>
        <Input id="native-chat-search" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Title, folder or account" /></div>
      {visible.some(chat => !chat.projectId && !chat.state) && <div className="space-y-1"><Label htmlFor="native-chat-project">Project for chats outside your folders</Label>
        <Select value={projectId} disabled={busy} onValueChange={setProjectId}><SelectTrigger id="native-chat-project"><SelectValue placeholder="Choose a project" /></SelectTrigger>
          <SelectContent>{state.projects.filter(project => project.id && projectVisible(project)).map(project => <SelectItem key={project.id} value={project.id!}>{projectName(project)}</SelectItem>)}</SelectContent></Select></div>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="xs" variant="outline" disabled={busy || !visible.some(importable)} onClick={selectAll}>Select all</Button>
        <Button size="xs" variant="ghost" disabled={busy || !picked.size} onClick={() => setPicked(new Set())}>Clear</Button>
        <Button size="xs" variant="outline" disabled={busy || loading} onClick={() => void load(accountId, accountIds)}>Refresh</Button>
        <Button size="xs" variant="outline" disabled={busy || loading} onClick={() => void importProject()}>Add all {agent.name} project chats</Button>
        <Button size="sm" className="ml-auto" disabled={busy || !picked.size} onClick={() => void importPicked()}>{busy && <Spinner />}Add {picked.size || ""} {picked.size === 1 ? "chat" : "chats"}</Button>
      </div>
      <ul className="max-h-80 overflow-y-auto overscroll-contain rounded-lg border" aria-label="Agent chats">
        {visible.slice(0, shown).map(chat => <li key={key(chat)} className="flex items-start gap-3 border-b p-3 last:border-b-0">
          <input type="checkbox" className="mt-1 size-4 accent-primary" aria-label={`Select ${chat.title}`} disabled={busy || !importable(chat)} checked={picked.has(key(chat))} onChange={() => toggle(chat)} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{chat.title}</p>
            <p className="truncate text-xs text-muted-foreground">{chat.accountName} · {chat.directory}</p>
            <p className="text-xs text-muted-foreground">{chat.updatedAt ? new Date(chat.updatedAt).toLocaleString() : "No date"}{!chat.projectId && !chat.state && " · No matching project"}{empty.has(key(chat)) && " · No messages"}</p>
          </div>
          {chat.state && <Badge variant="secondary">{chat.state === "imported" ? "In sidebar" : "Added"}</Badge>}
          <Button size="xs" variant="outline" disabled={empty.has(key(chat))} onClick={() => void view(chat)}>View</Button>
        </li>)}
        {!visible.length && <li className="p-3 text-sm text-muted-foreground">No chats found.</li>}
      </ul>
      {visible.length > shown && <p className="text-xs text-muted-foreground">Showing the first {shown} matches. Refine your search to see more.</p>}
    </>}
    {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
    {!!warnings.length && <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
    {viewing && <SourceTranscriptDialog title={viewing.chat.title} transcript={viewing.transcript} error={viewing.error} close={() => { viewRequest.current++; setViewing(undefined) }} />}
  </div>
}
