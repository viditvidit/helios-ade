import { useEffect, useState } from "react"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Button } from "@/components/ui/button"
import type { SavedTerminalTab } from "@/features/Terminal"
import type { RetainedTree } from "@/shared/worktrees"
import type { HubClient } from "./client"

export function WorktreeSettings({ client, terminals }: { client: HubClient; terminals: SavedTerminalTab[] }) {
  const [rows, setRows] = useState<RetainedTree[]>([])
  const [selected, select] = useState<string[]>([])
  const [accepted, accept] = useState<string[]>([])
  const [results, report] = useState<string[]>([])
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState("")
  const [review, confirm] = useState(false)
  async function refresh() {
    setBusy(true)
    setError("")
    select([])
    accept([])
    confirm(false)
    try {
      const list = await client.api<RetainedTree[]>("/worktrees/list", {})
      setRows(list.sort((a, b) => a.computerId.localeCompare(b.computerId) || a.checkout.localeCompare(b.checkout)))
    } catch (error) { setError(String(error)) }
    finally { setBusy(false) }
  }
  useEffect(() => { void refresh() }, [])
  if (busy && !rows.length) return <div role="status" aria-label="Loading worktrees" className="pointer-events-none absolute inset-0 grid place-items-center">
    <HeliosMark cubesOnly size={64} decorative loading monochrome />
  </div>
  const chosen = rows.filter(row => selected.includes(row.threadId))
  const local = terminals.filter(tab => tab.computerId === "local").map(tab => tab.directory)
  async function apply(trees: RetainedTree[]) {
    setBusy(true)
    report([])
    for (const tree of trees) {
      const { threadId, directory, branch, removed } = tree
      try {
        await client.api("/worktrees/change", { threadId, directory, branch, recreate: removed, terminals: local,
          acknowledged: accepted.includes(threadId) ? tree.ignored : undefined })
        report(prev => [...prev, directory + (removed ? " recreated" : " removed")])
      } catch (error) { report(prev => [...prev, directory + " · " + String(error)]) }
    }
    await refresh()
  }
  return <section className="space-y-3 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" disabled={busy} onClick={() => void refresh()}>{busy ? "Refreshing…" : "Refresh worktrees"}</Button>
      {!review && rows.length > 0 && <Button disabled={busy || !chosen.length} onClick={() => { accept([]); confirm(true) }}>Review removal ({chosen.length})</Button>}
    </div>
    {error && <p role="alert" className="wrap-anywhere text-destructive">{error}</p>}
    {results.map(result => <p key={result} role="status" className="wrap-anywhere">{result}</p>)}
    {!error && !rows.length && <p>No recorded worktrees.</p>}
    {(review ? chosen : rows).map((tree, index, list) => {
      const { threadId, directory, checkout, computerId, branch } = tree
      const prior = list[index - 1]
      const blocker = tree.blocker ?? (local.some(path => path === directory || path.startsWith(directory + "/")) ? "Close terminal tabs first" : undefined)
      return <div key={threadId} className="space-y-2 wrap-anywhere">
        {(prior?.computerId !== computerId || prior.checkout !== checkout) && <h3 className="pt-3 font-medium">{client.computerName(computerId) ?? computerId} · {checkout}</h3>}
        <div className="rounded-lg border bg-(--settings-surface) p-3">
          <label>{!tree.removed && !review && <input type="checkbox" disabled={busy || Boolean(blocker)} checked={selected.includes(threadId)}
            onChange={event => select(event.target.checked ? [...selected, threadId] : selected.filter(id => id !== threadId))} />} {directory} · {branch}</label>
          <p className="text-xs text-muted-foreground">{tree.title || "Deleted chat"} · {tree.updatedAt ? new Date(tree.updatedAt).toLocaleString() : "Activity unknown"} · {tree.kib === undefined ? "Size unknown" : Math.ceil(tree.kib / 1024) + " MiB"}</p>
          <p>{blocker || (tree.removed ? "Removed · branch retained" : tree.recommendation || "Eligible")}</p>
          {tree.removed && !blocker && <Button disabled={busy} variant="outline" onClick={() => void apply([tree])}>Recreate from {branch}</Button>}
          {review && tree.ignored.length > 0 && <>
            <pre className="max-h-40 overflow-auto text-xs">{tree.ignored.join("\n")}</pre>
            <label><input type="checkbox" checked={accepted.includes(threadId)} disabled={busy}
              onChange={event => accept(event.target.checked ? [...accepted, threadId] : accepted.filter(id => id !== threadId))} /> Delete these ignored files</label>
          </>}
        </div>
      </div>
    })}
    {review && <>
      <p>Removal deletes the selected folders, including ignored files. Branches and chat history stay available.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} variant="outline" onClick={() => confirm(false)}>Cancel</Button>
        <Button disabled={busy || chosen.some(tree => tree.ignored.length && !accepted.includes(tree.threadId))} onClick={() => void apply(chosen)}>Remove selected worktrees</Button>
      </div>
    </>}
  </section>
}
