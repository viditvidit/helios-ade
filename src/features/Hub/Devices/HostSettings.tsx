import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowDown01Icon, Add01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { parseSshAddress } from "./sshAddress"
import { HostDeviceRow } from "./HostDeviceRow"
import { SshSignIn } from "./SshSignIn"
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

export function HostSettings({client,changed,devices,onDevicesChange,focusHost}:{client:HubClient;changed:()=>void;devices:DeviceCatalog;onDevicesChange:(catalog:DeviceCatalog)=>void;focusHost?:{id:string;nonce:number}}) {
  const [catalog,setCatalog]=useState<HostCatalog>(client.hosts),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const [pending,setPending]=useState(''),[sshPort,setSshPort]=useState('')
  const [name,setName]=useState(''),[target,setTarget]=useState(''),[node,setNode]=useState(''),[codex,setCodex]=useState('')
  const [editing,setEditing]=useState(''),[formOpen,setFormOpen]=useState(false),[newPassword,setNewPassword]=useState('')
  const [checking, setChecking] = useState(true)
  const [aliases, setAliases] = useState<string[]>([])
  const activeSignIn = useRef<string | null>(null)
  useEffect(() => {
    activeSignIn.current = ''
    return () => {
      const id = activeSignIn.current
      activeSignIn.current = null
      if (id) void client.api('/hosts/sign-in', { id, action: 'cancel' }).catch(() => {})
    }
  }, [client])
  const [signIn, setSignIn] = useState<{ id: string; name: string; isNew?: boolean }>()
  const edited = catalog.hosts.find(host => host.id === editing)
  const moving = Boolean(edited && (target.trim() !== edited.target || sshPort !== String(edited.sshPort ?? '')))
  useEffect(() => {
    if (!formOpen || editing) return
    let live = true
    client.api<string[]>('/hosts/aliases').then(found => { if (live) setAliases(found) }, () => { /* Typing an address still works. */ })
    return () => { live = false }
  }, [client, formOpen, editing, catalog])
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
    setEditing('');setName('');setTarget('');setNode('');setCodex('');setNewPassword('');setSshPort('');setFormOpen(false)
  }
  async function action(path:string,input:unknown){setBusy(true);setPending(`${(input as {id?:string}).id??''}:${path}`);setError('');try{await client.api(path,input,AbortSignal.timeout(70_000));if(path==='/hosts/remove'&&(input as {id?:string}).id===editing)resetHostForm();await refreshDevices()}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false);setPending('')}}
  async function startSignIn(host: { id: string; name: string; isNew?: boolean }, address?: ReturnType<typeof parseSshAddress>) {
    // The connection probe can finish after the user leaves Settings.
    if (activeSignIn.current === null) return
    activeSignIn.current = host.id
    await client.api('/hosts/sign-in', { id: host.id, action: 'start', address })
    if (activeSignIn.current === host.id) setSignIn(host)
  }
  async function finishSignIn(outcome: 'connected' | 'cancelled' | 'failed') {
    const host = signIn
    activeSignIn.current = ''
    setSignIn(undefined)
    // Cancelling the first contact leaves nothing behind.
    if (host?.isNew && outcome === 'cancelled') await action('/hosts/remove', { id: host.id })
    else await refreshDevices().catch(e => setError(e instanceof Error ? e.message : String(e)))
  }
  async function saveHost() {
    setBusy(true);setError('')
    const id=editing||crypto.randomUUID(),password=newPassword
    setNewPassword('')
    try {
      const address = parseSshAddress(target, sshPort)
      // A new address is saved only after the device there proves to be the same one.
      await client.api('/hosts/save',{id,name,...(moving&&edited?{target:edited.target,sshPort:edited.sshPort}:address),node,codex})
      if (moving) await startSignIn({id,name},address)
      else {
        const { hosts } = await client.api<HostCatalog>(password?'/hosts/password':'/hosts/probe',password?{id,password}:{id})
        if (hosts.find(host=>host.id===id)?.attention) await startSignIn({id,name,isNew:!editing})
      }
      await refreshDevices();resetHostForm()
    } catch(e) {setError(e instanceof Error?e.message:String(e));try{setCatalog(await client.refreshHosts())}catch{ /* Keep the original connection error. */ }}
    finally {setBusy(false)}
  }
  return <section className="flex min-w-0 flex-col gap-4">
    <section className="min-w-0" aria-label="Connected devices" aria-busy={checking}>
    <h3 className="font-medium">Connected devices</h3><p className="mt-1 text-sm text-muted-foreground">Connect a Linux computer over SSH to use its own coding agents and accounts. Each device keeps its sessions; Helios brings their work into one chat.</p>
    {checking && <p className="mt-3 text-sm text-muted-foreground" role="status">Checking connections…</p>}
    <div className="rounded-lg border bg-(--settings-surface) mt-4 flex flex-col divide-y divide-border">{catalog.hosts.map(host=><HostDeviceRow client={client} devices={devices} onDevicesChange={onDevicesChange} key={host.id} host={host} busy={busy || checking || Boolean(signIn)} pending={pending} action={action} signIn={()=>{setError('');void startSignIn(host).catch(e=>setError(e instanceof Error?e.message:String(e)))}} focusNonce={focusHost?.id === host.id ? focusHost.nonce : undefined} edit={()=>{setEditing(host.id);setName(host.name);setTarget(host.target);setNode(host.node);setCodex(host.codex);setSshPort(String(host.sshPort??''));setNewPassword('');setFormOpen(true)}} />)}</div>
    </section>
    {signIn && <SshSignIn key={signIn.id} client={client} hostId={signIn.id} name={signIn.name} onClose={outcome => void finishSignIn(outcome)} />}
    <DeviceSettingsSection title={editing?'Edit SSH host':'Add SSH host'} icon={Add01Icon} open={formOpen} onOpenChange={open=>{setFormOpen(open);if(!open)setNewPassword('')}}><form className="flex flex-col gap-4" onSubmit={e=>{e.preventDefault();void saveHost()}}>
      <FieldGroup className="gap-4">
        {!editing && aliases.length > 0 && <div role="group" aria-label="From your SSH config" className="flex flex-col gap-2">
          <span className="text-sm font-medium">From your SSH config</span>
          <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">{aliases.map(alias => <Button key={alias} type="button" size="xs" variant="outline" aria-pressed={target === alias} disabled={busy}
            onClick={() => { setTarget(alias); setSshPort(''); setName(name && name !== target ? name : alias) }}>{alias}</Button>)}</div>
        </div>}
        <Field><FieldLabel htmlFor="ssh-name">Host name</FieldLabel><Input key={editing} autoFocus={Boolean(editing)} id="ssh-name" value={name} disabled={busy} required onChange={e=>setName(e.target.value)} placeholder="My development computer" /></Field>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-start gap-3">
          <Field><FieldLabel htmlFor="ssh-target">SSH alias or command</FieldLabel><Input id="ssh-target" value={target} disabled={busy} required onChange={e=>setTarget(e.target.value)} placeholder="ssh -p 2222 user@hostname" /></Field>
          <Field><FieldLabel htmlFor="ssh-port">SSH port</FieldLabel><Input id="ssh-port" type="number" min={1} max={65535} value={sshPort} disabled={busy} placeholder="Auto" onChange={e=>setSshPort(e.target.value)} /></Field>
        </div>
        <Field>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="ssh-password">SSH password (optional)</FieldLabel>
            {edited?.passwordSaved && <Button type="button" size="xs" variant="ghost" disabled={busy || moving} onClick={() => {
              setNewPassword("")
              void action("/hosts/password", { id: editing, password: "" })
            }}>Forget saved password</Button>}
          </div>
          <Input id="ssh-password" type="password" autoComplete="new-password" value={newPassword} disabled={busy||moving} onChange={e=>setNewPassword(e.target.value)} placeholder={edited?.passwordSaved ? "Leave blank to keep the saved password" : "Use SSH keys or save a password"} />
        </Field>
      </FieldGroup>
      <p className="text-xs text-muted-foreground">{moving ? 'Helios connects to the new address and keeps the change only if it reaches the same device. ' : ''}Paste an SSH command, SSH URI, or alias. A port in the command takes precedence over the port field. Leave the port empty to use your SSH configuration. Passwords are saved securely in this computer’s OS credential store and reused when Helios reopens.</p>
      <Collapsible key={editing||'new'}>
        <CollapsibleTrigger asChild><Button type="button" size="xs" variant="ghost">Advanced settings</Button></CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <FieldGroup className="gap-4">
            {[['Node executable',node,setNode],['Codex executable',codex,setCodex]].map(([label,value,set],i)=><Field key={String(label)}><FieldLabel htmlFor={`ssh-advanced-${i}`}>{String(label)}</FieldLabel><Input id={`ssh-advanced-${i}`} value={String(value)} disabled={busy} placeholder={i<2?'Auto-detect':undefined} onChange={e=>(set as (s:string)=>void)(e.target.value)} /></Field>)}
          </FieldGroup>
          <p className="mt-3 text-xs text-muted-foreground">Helios uses the device’s existing Node and Codex installations. Their Node version does not need to match this computer.</p>
        </CollapsibleContent>
      </Collapsible>
      <Button size="sm" disabled={busy||Boolean(signIn)}>{busy&&<Spinner />}{editing?'Save and connect':'Connect host'}</Button>
      {editing&&<Button size="sm" variant="ghost" disabled={busy} onClick={resetHostForm}>Cancel</Button>}
    </form></DeviceSettingsSection>
    {catalog.pending?.map(operation=><div key={operation.id} className="mt-3 space-y-2 text-sm"><p>A workspace operation has an uncertain outcome in {operation.directory}{operation.hostId && ` on ${operation.hostId === "local" ? "this computer" : catalog.hosts.find(host => host.id === operation.hostId)?.name ?? operation.hostId}`}. Inspect its Git changes or terminal before acknowledging.</p><Button size="xs" variant="outline" disabled={busy} onClick={()=>void action('/hosts/reconcile',{id:operation.id,reviewed:true})}>I inspected the outcome</Button></div>)}
    {error&&<p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
  </section>
}
