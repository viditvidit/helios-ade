import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import type { RemoteDiscovery, RemoteSource } from "@/shared/imports"
import { projectVisible } from "@/shared/hub"
import { projectName, type DesktopState } from "@/features/Sessions"
import type { HubClient } from "../client"
export function RemoteImportSettings({client,state,restore,lock}:{client:HubClient;state:DesktopState;restore:(state:DesktopState)=>void;lock:(busy:boolean)=>void}) {
  const [sources,setSources]=useState<RemoteSource[]>([]),[sourceId,setSourceId]=useState(''),[hostId,setHostId]=useState(''),[home,setHome]=useState('')
  const [found,setFound]=useState<RemoteDiscovery>(),[keys,setKeys]=useState<string[]>([]),[projectId,setProjectId]=useState(''),[filter,setFilter]=useState('')
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('')
  const [sourceChecks, setSourceChecks] = useState<Record<string, RemoteDiscovery | string>>({})
  const [loadingSources, setLoadingSources] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(70_000)])
    void client.api<RemoteSource[]>("/imports/remote/sources", undefined, signal).then(async list => {
      if (controller.signal.aborted) return
      setSources(list)
      setSourceId(current => current || list[0]?.id || "")
      await Promise.all(list.map(async source => {
        const result = await client.api<RemoteDiscovery>("/imports/remote/discover", { sourceId: source.id }, signal).catch(error => String(error))
        if (!controller.signal.aborted) setSourceChecks(current => ({ ...current, [source.id]: result }))
      }))
    }).catch(error => { if (!controller.signal.aborted) setError(String(error)) })
      .finally(() => { if (!controller.signal.aborted) setLoadingSources(false) })
    return () => controller.abort()
  }, [client])
  const cached = sourceChecks[sourceId]
  const displayed = found ?? (cached && typeof cached !== "string" ? cached : undefined)
  async function discover(){
    setBusy(true);setError('');setFound(undefined);setKeys([]);setStatus('Reading the source computer…')
    try{const result=await client.api<RemoteDiscovery>('/imports/remote/discover',sourceId?{sourceId}:{hostId,home});setFound(result);setSourceChecks(current => ({ ...current, [result.source.id]: result }));setSourceId(result.source.id);setSources(await client.api('/imports/remote/sources'));setStatus(`${result.conversations.length} chats found.`)}
    catch(e){setError(e instanceof Error?e.message:String(e));setStatus('Source unavailable')}
    finally{setBusy(false)}
  }
  async function link(){
    if(!displayed)return
    setBusy(true);setError('');lock(true)
    try{restore(await client.linkRemote(state,displayed.source.id,projectId,keys));setStatus(`${keys.length} chats linked. Open them in the project sidebar.`);setKeys([])}
    catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(false);lock(false)}
  }
  const visible=displayed?.conversations.filter(c=>`${c.title} ${c.directory}`.toLowerCase().includes(filter.toLowerCase()))??[]
  return <section className="rounded-lg border bg-(--settings-surface) min-w-0 p-4" aria-busy={busy || loadingSources}>
    <h3 className="font-medium">Codex chats on another computer</h3><p className="mt-1 text-sm text-muted-foreground">Link chats from their original source. Opening them requires that computer to be available.</p>
    {loadingSources && !displayed && <p role="status" className="mt-3 text-sm text-muted-foreground">Checking saved sources…</p>}
    {!client.hosts.hosts.length?<p className="mt-3 text-sm text-muted-foreground">Connect an SSH host in Devices to add a source.</p>:<form className="mt-4 flex flex-col gap-3" onSubmit={e=>{e.preventDefault();void discover()}}>
      {!!sources.length&&<><Label htmlFor="remote-source">Source</Label><Select disabled={busy} value={sourceId||'new'} onValueChange={id=>{setSourceId(id==='new'?'':id);setFound(undefined);setKeys([]);setError('');setStatus('')}}><SelectTrigger id="remote-source"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="new">Add a source</SelectItem>{sources.map(s=><SelectItem key={s.id} value={s.id}>{client.hosts.hosts.find(h=>h.id===s.hostId)?.name??'Unavailable host'} · {s.home}</SelectItem>)}</SelectContent></Select></>}
      {!sourceId&&<><Label htmlFor="remote-host">Source computer</Label><Select disabled={busy} value={hostId} onValueChange={setHostId}><SelectTrigger id="remote-host"><SelectValue placeholder="Choose a host" /></SelectTrigger><SelectContent>{client.hosts.hosts.map(h=><SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}</SelectContent></Select><Label htmlFor="remote-home">Codex home</Label><Input id="remote-home" disabled={busy} value={home} onChange={e=>setHome(e.target.value)} placeholder="Detect the default account home" /><p className="text-xs text-muted-foreground">Leave blank to detect CODEX_HOME or ~/.codex on the source computer.</p></>}
      <Button type="submit" size="sm" variant="outline" disabled={busy || (loadingSources && !!sourceId) || (!sourceId && !hostId)}>{busy&&<Spinner className="motion-reduce:animate-none" />}Discover chats</Button>
    </form>}
    {displayed&&<div className="mt-4 space-y-3"><p className="text-xs text-muted-foreground">Connect the original device account and checkout to resume its Codex session.</p>
      <p className="break-all text-xs text-muted-foreground">{client.hosts.hosts.find(h=>h.id===displayed.source.hostId)?.name} · {displayed.source.home}</p>
      <Label htmlFor="remote-search">Find a chat</Label><Input id="remote-search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Title or project directory" />
      <div className="max-h-72 overflow-y-auto rounded-lg border">{visible.slice(0,100).map(c=><div key={c.key} className="flex items-start gap-3 border-b p-3 last:border-b-0"><Button size="xs" variant={keys.includes(c.key)?'secondary':'outline'} aria-pressed={keys.includes(c.key)} disabled={busy||(!keys.includes(c.key)&&keys.length>=20)} onClick={()=>setKeys(current=>current.includes(c.key)?current.filter(k=>k!==c.key):[...current,c.key])}>{keys.includes(c.key)?'Selected':'Select'}</Button><div className="min-w-0 flex-1"><p className="break-words text-sm">{c.title}</p><p className="break-all text-xs text-muted-foreground">{c.directory}</p><p className="text-xs text-muted-foreground">{new Date(c.updatedAt).toLocaleString()}</p>{c.gaps.map(gap=><p key={gap} className="text-xs text-muted-foreground">{gap}</p>)}</div></div>)}{!visible.length&&<p className="p-3 text-sm text-muted-foreground">No matching chats.</p>}</div>
      {visible.length>100&&<p className="text-xs text-muted-foreground">Showing the first 100 matches. Refine your search to see more.</p>}
      <Label htmlFor="remote-project">Helios project</Label><Select value={projectId} disabled={busy} onValueChange={setProjectId}><SelectTrigger id="remote-project"><SelectValue placeholder="Choose a project" /></SelectTrigger><SelectContent>{state.projects.filter(p=>p.id && projectVisible(p)).map(p=><SelectItem key={p.id} value={p.id!}>{projectName(p)}</SelectItem>)}</SelectContent></Select>
      <p className="text-xs text-muted-foreground">Choose an existing project, or open Projects to add one. Linking does not change its execution host.</p>
      <Button size="sm" disabled={busy||!projectId||!keys.length} onClick={()=>void link()}>Link {keys.length||''} {keys.length===1?'chat':'chats'}</Button>
      {displayed.warnings.map((warning,i)=><p key={i} className="text-xs text-muted-foreground">{warning}</p>)}
    </div>}
    {status&&<p role="status" className="mt-3 text-sm text-muted-foreground">{status}</p>}
    {!error && !found && typeof cached === "string" && <p role="alert" className="mt-3 text-sm text-destructive">{cached}</p>}
    {error&&<p role="alert" className="mt-3 break-words text-sm text-destructive">{error}</p>}
  </section>
}
