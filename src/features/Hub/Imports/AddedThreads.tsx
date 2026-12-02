import { useState } from "react"
import { SourceTranscriptDialog } from "@/components/SourceTranscriptDialog"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { SourceChat } from "@/shared/imports"

export type AddedThread = { id: string; title: string; agent: string; directory: string; project: string }

/** Chats added from an agent's history. They are readable here and join the sidebar when imported. */
export function AddedThreads({ threads, importThreads, read }: {
  threads: AddedThread[]; importThreads: (ids: string[]) => Promise<void>; read?: (id: string) => Promise<SourceChat>
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const [viewing, setViewing] = useState<{ thread: AddedThread; transcript?: SourceChat; error?: string }>()
  async function run(ids: string[]) {
    setBusy(true); setError("")
    try { await importThreads(ids) } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
    finally { setBusy(false) }
  }
  async function view(thread: AddedThread) {
    setViewing({ thread })
    try { const transcript = await read!(thread.id); setViewing(current => current?.thread.id === thread.id ? { thread, transcript } : current) }
    catch (failure) { setViewing(current => current?.thread.id === thread.id ? { thread, error: failure instanceof Error ? failure.message : String(failure) } : current) }
  }
  if (!threads.length) return null
  return <div className="space-y-2 border-t pt-3">
    <div className="flex items-center gap-2">
      <h4 className="text-sm font-medium">Added · {threads.length} not in the sidebar yet</h4>
      {threads.length > 1 && <Button type="button" variant="outline" size="xs" className="ml-auto" disabled={busy} onClick={() => void run(threads.map(thread => thread.id))}>{busy && <Spinner />}Import all</Button>}
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <ul className="max-h-64 overflow-y-auto overscroll-contain rounded-lg border" aria-label="Added chats">
      {threads.map(thread => <li key={thread.id} className="flex items-center gap-3 border-b p-3 last:border-b-0">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{thread.title}</p>
          <p className="truncate text-xs text-muted-foreground">{thread.agent} · {thread.project} · {thread.directory}</p>
        </div>
        {read && <Button type="button" size="xs" variant="outline" onClick={() => void view(thread)}>View</Button>}
        <Button type="button" size="xs" disabled={busy} onClick={() => void run([thread.id])}>Import</Button>
      </li>)}
    </ul>
    {viewing && <SourceTranscriptDialog title={viewing.thread.title} transcript={viewing.transcript} error={viewing.error} close={() => setViewing(undefined)} />}
  </div>
}
