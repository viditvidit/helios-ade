import { useEffect, useState, type ReactNode } from "react"
import { ArrowDown01Icon, Add01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { parseSshAddress } from "./sshAddress"
import { HostDeviceRow } from "./HostDeviceRow"
import { Input } from "@/components/ui/input"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import type { DeviceCatalog } from "@/shared/devices"
import type { HostCatalog } from "@/shared/hosts"
import type { HubClient } from "../client"
function DeviceSettingsSection({ title, icon, open, onOpenChange, children }: {
  title: string
  icon: typeof Add01Icon
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode
}) {
  return <Collapsible className="rounded-lg border bg-(--settings-surface) min-w-0" open={open} onOpenChange={onOpenChange}>
    <CollapsibleTrigger className="group flex w-full items-center gap-3 rounded-lg p-4 text-start hover:bg-muted/50 focus-visible:outline-none">
      <Icon icon={icon} className="size-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 text-sm font-medium">{title}</span>
      <Icon icon={ArrowDown01Icon} className="shrink-0 group-data-[state=open]:rotate-180" />
    </CollapsibleTrigger>
    <CollapsibleContent className="border-t border-border p-4">{children}</CollapsibleContent>
  </Collapsible>
}

export function HostSettings({client,changed,devices,onDevicesChange}:{client:HubClient;changed:()=>void;devices:DeviceCatalog;onDevicesChange:(catalog:DeviceCatalog)=>void}) {
  const [catalog,setCatalog]=useState<HostCatalog>(client.hosts),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const [pending,setPending]=useState(''),[sshPort,setSshPort]=useState('22')
  const [name,setName]=useState(''),[target,setTarget]=useState(''),[node,setNode]=useState(''),[codex,setCodex]=useState('')
  const [editing,setEditing]=useState(''),[formOpen,setFormOpen]=useState(false),[newPassword,setNewPassword]=useState('')
  const [pairOpen,setPairOpen]=useState(false),[pairName,setPairName]=useState(''),[pairLink,setPairLink]=useState(''),[pairError,setPairError]=useState('')
  const [checking, setChecking] = useState(true)
  async function refreshDevices() {
    const [hosts, devices] = await Promise.all([client.refreshHosts(), client.api<DeviceCatalog>('/devices')])
    setCatalog(hosts); onDevicesChange(devices); changed()
  }
  useEffect(() => {
    let live = true
    void Promise.all([client.refreshHosts(), client.api<DeviceCatalog>("/devices?check=1", undefined, AbortSignal.timeout(120_000))])
      .then(([hosts, devices]) => { if (live) { setCatalog(hosts); onDevicesChange(devices) } })
      .catch(error => { if (live) setError(String(error)) })
      .finally(() => { if (live) setChecking(false) })
    return () => { live = false }
  }, [client, onDevicesChange])
  function resetHostForm() {
    setEditing('');setName('');setTarget('');setNode('');setCodex('');setNewPassword('');setSshPort('22');setFormOpen(false)
  }
  async function action(path:string,input:unknown){setBusy(true);setPending(`${(input as {id?:string}).id??''}:${path}`);setError('');try{await client.api(path,input,AbortSignal.timeout(70_000));if(path==='/hosts/remove'&&(input as {id?:string}).id===editing)resetHostForm();await refreshDevices()}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false);setPending('')}}
  async function pairDevice() {
    setBusy(true);setPairError('')
    try {
      await client.api('/hosts/pair',{name:pairName,pairingUrl:pairLink},AbortSignal.timeout(70_000))
      setPairName('');setPairLink('');setPairOpen(false);await refreshDevices()
    } catch(e) {setPairError(e instanceof Error?e.message:String(e))}
    finally {setBusy(false)}
  }
  async function saveHost() {
    setBusy(true);setError('')
    const id=editing||crypto.randomUUID(),password=newPassword
    setNewPassword('')
    try {
      const address = parseSshAddress(target, sshPort)
      await client.api('/hosts/save',{id,name,...address,node,codex})
      await client.api(password?'/hosts/password':'/hosts/probe',password?{id,password}:{id})
      await refreshDevices();resetHostForm()
    } catch(e) {setError(e instanceof Error?e.message:String(e));try{setCatalog(await client.refreshHosts())}catch{ /* Keep the original connection error. */ }}
    finally {setBusy(false)}
  }
  return <section className="flex min-w-0 flex-col gap-4">
    <section className="min-w-0" aria-label="Connected devices" aria-busy={checking}>
    <h3 className="font-medium">Connected devices</h3><p className="mt-1 text-sm text-muted-foreground">Connect a Linux computer over SSH to use its own coding agents and accounts. Each device keeps its sessions; Helios brings their work into one chat.</p>
    {checking && <p className="mt-3 text-sm text-muted-foreground" role="status">Checking connections…</p>}
    <div className="rounded-lg border bg-(--settings-surface) mt-4 flex flex-col divide-y divide-border">{catalog.hosts.map(host=><HostDeviceRow client={client} changed={changed} devices={devices} onDevicesChange={onDevicesChange} key={host.id} host={host} busy={busy || checking} pending={pending} action={action} edit={()=>{setEditing(host.id);setName(host.name);setTarget(host.target);setNode(host.node);setCodex(host.codex);setSshPort(String(host.sshPort??22));setNewPassword('');setFormOpen(true)}} />)}</div>
    </section>
    <DeviceSettingsSection title="Pair a Windows PC" icon={Add01Icon} open={pairOpen} onOpenChange={setPairOpen}><form className="flex flex-col gap-4" onSubmit={e=>{e.preventDefault();void pairDevice()}}>
      <FieldGroup className="gap-4">
        <Field><FieldLabel htmlFor="pair-name">Computer name</FieldLabel><Input id="pair-name" value={pairName} disabled={busy} required onChange={e=>setPairName(e.target.value)} placeholder="My Windows PC" /></Field>
        <Field><FieldLabel htmlFor="pair-link">Pairing link</FieldLabel><Input id="pair-link" value={pairLink} disabled={busy} required onChange={e=>setPairLink(e.target.value)} placeholder="helios-pair://192.168.1.20:7777#fp=…&code=…" /></Field>
      </FieldGroup>
      <p className="text-xs text-muted-foreground">Start Helios on the Windows PC and copy the pairing link it shows. The link pins the PC’s certificate and works once, for five minutes. Both computers must be on the same network.</p>
      {pairError&&<p role="alert" className="text-sm text-destructive">{pairError}</p>}
      <Button size="sm" disabled={busy}>{busy&&<Spinner />}Pair computer</Button>
    </form></DeviceSettingsSection>
    <DeviceSettingsSection title={editing?'Edit SSH host':'Add SSH host'} icon={Add01Icon} open={formOpen} onOpenChange={setFormOpen}><form className="flex flex-col gap-4" onSubmit={e=>{e.preventDefault();void saveHost()}}>
      <FieldGroup className="gap-4">
        <Field><FieldLabel htmlFor="ssh-name">Host name</FieldLabel><Input id="ssh-name" value={name} disabled={busy} required onChange={e=>setName(e.target.value)} placeholder="My development computer" /></Field>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-start gap-3">
          <Field><FieldLabel htmlFor="ssh-target">SSH alias or command</FieldLabel><Input id="ssh-target" value={target} disabled={busy||Boolean(editing)} required onChange={e=>setTarget(e.target.value)} placeholder="ssh -p 2222 user@hostname" /></Field>
          <Field><FieldLabel htmlFor="ssh-port">SSH port</FieldLabel><Input id="ssh-port" type="number" min={1} max={65535} value={sshPort} disabled={busy||Boolean(editing)} required onChange={e=>setSshPort(e.target.value)} /></Field>
        </div>
        <Field><FieldLabel htmlFor="ssh-password">SSH password (optional)</FieldLabel><Input id="ssh-password" type="password" autoComplete="off" value={newPassword} disabled={busy} onChange={e=>setNewPassword(e.target.value)} placeholder={editing && catalog.hosts.find(host=>host.id===editing)?.passwordSaved ? "Leave blank to keep the saved password" : "Use SSH keys or save a password"} /></Field>
      </FieldGroup>
      <p className="text-xs text-muted-foreground">Paste an SSH command, SSH URI, or alias. A port in the command takes precedence over the port field. Uses your existing SSH configuration. Passwords are saved securely in this computer’s OS credential store and reused when Helios reopens.</p>
      <Collapsible key={editing||'new'}>
        <CollapsibleTrigger asChild><Button type="button" size="xs" variant="ghost">Advanced settings</Button></CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <FieldGroup className="gap-4">
            {[['Node executable',node,setNode],['Codex executable',codex,setCodex]].map(([label,value,set],i)=><Field key={String(label)}><FieldLabel htmlFor={`ssh-advanced-${i}`}>{String(label)}</FieldLabel><Input id={`ssh-advanced-${i}`} value={String(value)} disabled={busy} placeholder={i<2?'Auto-detect':undefined} onChange={e=>(set as (s:string)=>void)(e.target.value)} /></Field>)}
          </FieldGroup>
          <p className="mt-3 text-xs text-muted-foreground">Helios uses the device’s existing Node and Codex installations. Their Node version does not need to match this computer. SSH host keys must already be trusted.</p>
        </CollapsibleContent>
      </Collapsible>
      <Button size="sm" disabled={busy}>{busy&&<Spinner />}{editing?'Save and connect':'Connect host'}</Button>
      {editing&&<Button size="sm" variant="ghost" disabled={busy} onClick={resetHostForm}>Cancel</Button>}
    </form></DeviceSettingsSection>
    {catalog.pending?.map(operation=><div key={operation.id} className="mt-3 space-y-2 text-sm"><p>A workspace operation has an uncertain outcome in {operation.directory}{operation.hostId && ` on ${operation.hostId === "local" ? "this computer" : catalog.hosts.find(host => host.id === operation.hostId)?.name ?? operation.hostId}`}. Inspect its Git changes or terminal before acknowledging.</p><Button size="xs" variant="outline" disabled={busy} onClick={()=>void action('/hosts/reconcile',{id:operation.id,reviewed:true})}>I inspected the outcome</Button></div>)}
    {error&&<p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
  </section>
}
