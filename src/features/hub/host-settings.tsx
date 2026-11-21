import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { HostDeviceRow } from "./host-device-row"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import type { DesktopState } from "@/features/sessions/workspace-state"
import type { HostCatalog } from "@/shared/hosts"
import type { HubClient } from "./client"
export function HostSettings({client,state,changed}:{client:HubClient;state:DesktopState;changed:()=>void}) {
  const [catalog,setCatalog]=useState<HostCatalog>(client.hosts),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const [pending,setPending]=useState(''),[sshPort,setSshPort]=useState('22')
  const [name,setName]=useState(''),[target,setTarget]=useState(''),[node,setNode]=useState(''),[codex,setCodex]=useState(''),[tokenFile,setTokenFile]=useState(''),[port,setPort]=useState('4222')
  const [editing,setEditing]=useState(''),[formOpen,setFormOpen]=useState(false),[newPassword,setNewPassword]=useState('')
  const [hostId,setHostId]=useState(''),[projectId,setProjectId]=useState(''),[directory,setDirectory]=useState('')
  useEffect(()=>{void client.refreshHosts().then(value=>{setCatalog(value);changed()}).catch(e=>setError(String(e)))},[client])
  async function action(path:string,input:unknown){setBusy(true);setPending(`${(input as {id?:string}).id??''}:${path}`);setError('');try{await client.api(path,input,AbortSignal.timeout(path==='/hosts/update'?200_000:70_000));setCatalog(await client.refreshHosts());changed()}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false);setPending('')}}
  async function saveHost() {
    setBusy(true);setError('')
    const id=editing||crypto.randomUUID(),password=newPassword
    setNewPassword('')
    try {
      await client.api('/hosts/save',{id,name,target,node,codex,sshPort:Number(sshPort),executorPort:Number(port),...(tokenFile?{tokenFile}:{})})
      await client.api(password?'/hosts/password':'/hosts/probe',password?{id,password}:{id})
      setCatalog(await client.refreshHosts());changed();setEditing('');setName('');setTarget('');setNode('');setCodex('');setTokenFile('');setSshPort('22');setPort('4222');setFormOpen(false)
    } catch(e) {setError(e instanceof Error?e.message:String(e));try{setCatalog(await client.refreshHosts())}catch{ /* Keep the original connection error. */ }}
    finally {setBusy(false)}
  }
  return <section className="settings-card min-w-0 p-4">
    <h3 className="font-medium">Execution hosts</h3><p className="mt-1 text-sm text-muted-foreground">Connect an existing Linux computer using your SSH configuration. Sessions stay in the hub.</p>
    <div className="mt-4 flex flex-col gap-2">{catalog.hosts.map(host=><HostDeviceRow key={host.id} host={host} busy={busy} pending={pending} action={action} edit={()=>{setEditing(host.id);setName(host.name);setTarget(host.target);setNode(host.node);setCodex(host.codex);setSshPort(String(host.sshPort??22));setPort(String(host.executorPort));setTokenFile(host.tokenFile??'');setNewPassword('');setFormOpen(true)}} />)}</div>
    <details className="mt-3" open={formOpen} onToggle={e=>setFormOpen(e.currentTarget.open)}><summary className="cursor-pointer text-sm">{editing?'Edit SSH host':'Add SSH host'}</summary><form className="mt-3 flex flex-col gap-3" onSubmit={e=>{e.preventDefault();void saveHost()}}>
      <FieldGroup>
        <Field><FieldLabel htmlFor="ssh-name">Host name</FieldLabel><Input id="ssh-name" value={name} disabled={busy} required onChange={e=>setName(e.target.value)} placeholder="My development computer" /></Field>
        <Field><FieldLabel htmlFor="ssh-target">SSH alias or user@host</FieldLabel><Input id="ssh-target" value={target} disabled={busy||Boolean(editing)} required onChange={e=>setTarget(e.target.value)} placeholder="dev-server or user@hostname" /></Field>
        <Field><FieldLabel htmlFor="ssh-password">SSH password (optional)</FieldLabel><Input id="ssh-password" type="password" autoComplete="off" value={newPassword} disabled={busy} onChange={e=>setNewPassword(e.target.value)} placeholder="Use SSH keys or enter a password" /></Field>
      </FieldGroup>
      <p className="text-xs text-muted-foreground">Uses your existing SSH configuration. Passwords are held until the hub restarts.</p>
      <Collapsible key={editing||'new'}>
        <CollapsibleTrigger asChild><Button type="button" size="xs" variant="ghost">Advanced settings</Button></CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <FieldGroup>
            {[['Node executable',node,setNode],['Codex executable',codex,setCodex],['SSH port',sshPort,setSshPort],['Codex executor port',port,setPort],['Executor token file (optional)',tokenFile,setTokenFile]].map(([label,value,set],i)=><Field key={String(label)}><FieldLabel htmlFor={`ssh-advanced-${i}`}>{String(label)}</FieldLabel><Input id={`ssh-advanced-${i}`} value={String(value)} disabled={busy||Boolean(editing&&i===2)} placeholder={i<2?'Auto-detect':undefined} onChange={e=>(set as (s:string)=>void)(e.target.value)} /></Field>)}
          </FieldGroup>
          <p className="mt-3 text-xs text-muted-foreground">Node and Codex are detected automatically. The remote executor uses port 4222 by default. Start it with codex exec-server --listen ws://127.0.0.1:4222. SSH host keys must already be trusted.</p>
        </CollapsibleContent>
      </Collapsible>
      <Button size="sm" disabled={busy}>{busy&&<Spinner />}{editing?'Save and connect':'Connect host'}</Button>
      {editing&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>{setEditing('');setName('');setTarget('');setNode('');setCodex('');setTokenFile('');setNewPassword('');setSshPort('22');setPort('4222');setFormOpen(false)}}>Cancel</Button>}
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
