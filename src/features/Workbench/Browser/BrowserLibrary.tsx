import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { clearHistory, useBrowserHistory } from "./browserHistory"
import type { BrowserProfile } from "@/shared/PreferencesProvider"

export type DownloadNotice = { id: string; name: string; path: string | null; state: "started" | "finished" | "failed" }
export type LibraryPage = "History" | "Downloads" | "Clear browsing data"

function History({ profile, open }: { profile: string; open: (url: string) => void }) {
  const [query, setQuery] = useState("")
  const history = useBrowserHistory(profile)
  const term = query.toLowerCase().trim()
  const rows = history.filter(visit => (visit.title + " " + visit.url).toLowerCase().includes(term))
  return <>
    <Input aria-label="Search history" placeholder="Search history…" value={query} onChange={event => setQuery(event.target.value)} />
    <div className="max-h-[50vh] overflow-y-auto">
      {rows.length === 0 && <p className="text-muted-foreground">{term ? "No matches" : "No history in this profile."}</p>}
      {rows.map(visit => <button key={visit.url} className="block w-full rounded-md p-2 text-start hover:bg-accent focus-visible:bg-accent"
        title={visit.url} onClick={() => open(visit.url)}>
        <span className="block truncate">{visit.title || visit.url}</span>
        <span className="block truncate text-xs text-muted-foreground">{visit.url}</span>
      </button>)}
    </div>
  </>
}

function Downloads({ tabId }: { tabId: string }) {
  const [items, setItems] = useState<DownloadNotice[]>([])
  const [error, setError] = useState("")
  useEffect(() => {
    let version = 0
    async function refresh() {
      const request = ++version
      try {
        const rows = await invoke<DownloadNotice[] | null>("browser_control", { sessionId: tabId, action: { kind: "downloads" } })
        if (request === version) { setItems(rows ?? []); setError("") }
      } catch (error) { setError(String(error)) }
    }
    const ready = listen("browser-download", refresh)
    void ready.then(refresh).catch(error => setError(String(error)))
    return () => { void ready.then(stop => stop()).catch(() => {}) }
  }, [tabId])
  return <div className="max-h-[50vh] overflow-y-auto">
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!items.length && !error && <p className="text-muted-foreground">No recent downloads.</p>}
    {items.map(item => <div key={item.id} className="flex items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate" title={item.name}>{item.name}</p>
        <p className="text-xs text-muted-foreground">{{ started: "Downloading…", finished: "Downloaded", failed: "Failed" }[item.state]}</p>
      </div>
      {item.path && <Button size="xs" variant="ghost" onClick={() => {
        setError("")
        void invoke("browser_reveal_download", { path: item.path }).catch(error => setError(String(error)))
      }}>Show in Finder</Button>}
    </div>)}
  </div>
}

function ClearData({ profile, close }: { profile: BrowserProfile; close: () => void }) {
  const [history, setHistory] = useState(false)
  const [sites, setSites] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function clear() {
    setBusy(true)
    try {
      if (sites) await invoke("browser_profile_clear", { profile: profile.id })
      if (history) clearHistory(profile.id)
      close()
    } catch (error) { setError(String(error)) }
    finally { setBusy(false) }
  }
  return <>
    <fieldset disabled={busy} className="grid gap-2">
      <label className="flex items-center gap-2"><input type="checkbox" checked={history} onChange={event => setHistory(event.target.checked)} />Browsing history</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={sites} onChange={event => setSites(event.target.checked)} />Cookies and site data</label>
    </fieldset>
    <p className="text-xs text-muted-foreground">This clears selected data for all tabs using {profile.name}. Clearing site data may sign you out. This cannot be undone.</p>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <div className="flex justify-end gap-2">
      <Button size="sm" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
      <Button size="sm" variant="destructive" disabled={busy || !(history || sites)} onClick={() => void clear()}>{busy ? "Clearing…" : "Clear selected data"}</Button>
    </div>
  </>
}

export function BrowserLibrary({ page, tabId, profile, open, close }: {
  page: LibraryPage; tabId: string; profile?: BrowserProfile; open: (url: string) => void; close: () => void
}) {
  return <Dialog open onOpenChange={value => { if (!value) close() }}>
    <DialogContent className="sm:max-w-md">
      <DialogTitle>{page}</DialogTitle>
      <DialogDescription className="break-words">{profile ? "Profile · " + profile.name : "Private tab"}</DialogDescription>
      {page === "History" && profile && <History profile={profile.id} open={url => { close(); open(url) }} />}
      {page === "Downloads" && <Downloads tabId={tabId} />}
      {page === "Clear browsing data" && profile && <ClearData profile={profile} close={close} />}
    </DialogContent>
  </Dialog>
}
