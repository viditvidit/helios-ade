import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import type { DesktopState } from "@/features/sessions/workspace-state"
import type { HostCatalog } from "@/shared/hosts"
import type { HubClient } from "./client"
export function HostSettings({client,state,changed}:{client:HubClient;state:DesktopState;changed:()=>void}) {
  const [catalog,setCatalog]=useState<HostCatalog>(client.hosts),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const [name,setName]=useState(''),[target,setTarget]=useState(''),[node,setNode]=useState('/usr/bin/node'),[codex,setCodex]=useState('/usr/local/bin/codex'),[tokenFile,setTokenFile]=useState(''),[port,setPort]=useState('4222')
  const [hostId,setHostId]=useState(''),[projectId,setProjectId]=useState(''),[directory,setDirectory]=useState('')
  useEffect(()=>{void client.refreshHosts().then(value=>{setCatalog(value);changed()}).catch(e=>setError(String(e)))},[client])
  async function action(path:string,input:unknown){setBusy(true);setError('');try{await client.api(path,input);setCatalog(await client.refreshHosts());changed()}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
  return <section className="settings-card min-w-0 p-4">
    <h3 className="font-medium">Execution hosts</h3><p className="mt-1 text-sm text-muted-foreground">Connect an existing Linux computer using your SSH configuration. Sessions stay in the hub.</p>
    <div className="divide-y">{catalog.hosts.map(host=><div key={host.id} className="flex flex-wrap items-center gap-2 py-3"><strong className="flex-1 text-sm font-medium">{host.name}</strong><Badge variant={host.status==='connected'?'success':'neutral'}>{host.status==='connected'?'SSH verified':host.status}</Badge><Button size="xs" variant="outline" disabled={busy} onClick={()=>void action('/hosts/probe',{id:host.id})}>Check connection</Button><Button size="xs" variant="ghost" disabled={busy} onClick={()=>void action('/hosts/remove',{id:host.id})}>Remove</Button>{host.error&&<p className="w-full break-words text-xs text-destructive">{host.error}</p>}</div>)}</div>
    <details className="mt-3"><summary className="cursor-pointer text-sm">Add SSH host</summary><form className="mt-3 flex flex-col gap-3" onSubmit={e=>{e.preventDefault();void action('/hosts/save',{id:crypto.randomUUID(),name,target,node,codex,executorPort:Number(port),...(tokenFile?{tokenFile}:{})})}}>
      {[['Host name',name,setName],['SSH alias or user@host',target,setTarget],['Node executable',node,setNode],['Codex executable',codex,setCodex],['Executor port',port,setPort],['Executor token file (optional)',tokenFile,setTokenFile]].map(([label,value,set],i)=><div key={String(label)} className="flex flex-col gap-1.5"><Label htmlFor={`ssh-${i}`}>{String(label)}</Label><Input id={`ssh-${i}`} value={String(value)} disabled={busy} required={i!==5} onChange={e=>(set as (s:string)=>void)(e.target.value)} /></div>)}
      <p className="text-xs text-muted-foreground">Requires Node 24+, Python 3, and Codex 0.171.0. Start its executor on loopback: codex exec-server --listen ws://127.0.0.1:4222. SSH host keys must already be trusted.</p>
      <Button size="sm" disabled={busy}>{busy&&<Spinner />}Add host</Button>
    </form></details>
    {catalog.hosts.length>0&&<details className="mt-4"><summary className="cursor-pointer text-sm">Project workspace location</summary><form className="mt-3 flex flex-col gap-3" onSubmit={e=>{e.preventDefault();void action('/hosts/bind',{projectId,hostId,directory})}}>
      <Label>Project</Label><Select value={projectId} onValueChange={setProjectId}><SelectTrigger><SelectValue placeholder="Choose a project" /></SelectTrigger><SelectContent>{state.projects.filter(p=>p.id).map(p=><SelectItem key={p.id} value={p.id!}>{p.directory.split('/').at(-1)}</SelectItem>)}</SelectContent></Select>
      <Label>Execution host</Label><Select value={hostId} onValueChange={setHostId}><SelectTrigger><SelectValue placeholder="Choose a host" /></SelectTrigger><SelectContent>{catalog.hosts.map(h=><SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}</SelectContent></Select>
      <Label htmlFor="ssh-workspace">Remote directory</Label><Input id="ssh-workspace" value={directory} onChange={e=>setDirectory(e.target.value)} required placeholder="/home/me/project" />
      <p className="text-xs text-muted-foreground">Choose the location before running this project's agents. Moving existing sessions is a separate phase.</p><Button size="sm" disabled={busy||!hostId||!projectId}>Use remote workspace</Button>
    </form></details>}
    {catalog.locations.map(l=><p key={l.projectId} className="mt-3 break-all text-xs text-muted-foreground">{l.localDirectory.split('/').at(-1)} → {catalog.hosts.find(h=>h.id===l.hostId)?.name}: {l.directory}</p>)}
    {catalog.pending?.map(operation=><div key={operation.id} className="mt-3 space-y-2 text-sm"><p>A remote operation has an uncertain outcome in {operation.directory}. Inspect its Git changes or terminal before acknowledging. It will not be replayed.</p><Button size="xs" variant="outline" disabled={busy} onClick={()=>void action('/hosts/reconcile',{id:operation.id,reviewed:true})}>I inspected the outcome</Button></div>)}
    {error&&<p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
  </section>
}
