import { DeviceTerminals } from "./DeviceTerminals"
import { DeviceIconPicker } from "./DeviceIconPicker"
import type { HubClient } from "../client"
import { DeviceIcon } from "@/components/DeviceIcon"
import type { DeviceCatalog } from "@/shared/devices"
import { DeviceGithubSettings, useDeviceGithub } from "./DeviceGithubSettings"
import { DeviceAgentSettings } from "./DeviceAgentSettings"
import { DeviceWarnings } from "./DeviceWarnings"
import { useEffect, useRef, useState } from "react"
import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel } from "@/components/ui/field"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import { githubSshError, runtimeSshError, type Host } from "@/shared/hosts"

export function HostDeviceRow({host,busy,pending,action,edit,signIn,client,changed,devices,onDevicesChange,focusNonce}:{devices:DeviceCatalog;onDevicesChange:(catalog:DeviceCatalog)=>void;client:HubClient;changed:()=>void;host:Host;busy:boolean;pending:string;action:(path:string,input:unknown)=>Promise<void>;edit:()=>void;signIn:()=>void;focusNonce?:number}) {
  const github=useDeviceGithub(client,host)
  const [open,setOpen]=useState(Boolean(focusNonce))
  const rowRef=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!focusNonce)return
    setOpen(true)
    rowRef.current?.scrollIntoView({block:'nearest'})
  },[focusNonce])
  const [password,setPassword]=useState('')
  const [changingPassword,setChangingPassword]=useState(false)
  const device=devices.devices.find(device=>device.hostId===host.id)
  const check=devices.checks?.find(check=>check.hostId===host.id)
  const checking=check?.state==='checking'
  const sharedSshFailure = !checking && (check?.error ?? device?.error) === runtimeSshError
    && github.available && github.state?.state === 'error' && github.state.message === githubSshError
  const connectionError = host.error || (sharedSshFailure && 'Could not check GitHub or the Helios runtime over SSH. Check the device connection and try again.')
  const working=pending.startsWith(`${host.id}:`)
  const status=working?'Connecting':device?.status==='unavailable'?'Device unavailable':host.attention==='signIn'?'Sign in needed':host.attention?'Review host key':host.status==='connected'?'SSH connected':host.status==='unchecked'?'Not checked':'Needs attention'
  return <Collapsible ref={rowRef} open={open} onOpenChange={setOpen} className="min-w-0">
    <div className="flex items-center gap-2">
    <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-3 rounded-lg p-3 text-left">
      <DeviceIcon computerId={host.id} kind={device?.kind} className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="truncate text-sm font-medium">{host.name}</span><span className="truncate text-xs text-muted-foreground">{host.target}</span>
        {(!open || device?.runtimeUpdate === 'available') && <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {device?.runtimeUpdate === 'available' ? 'Runtime update available' : checking ? <><Spinner /><span>Checking agents…</span></> : check?.state === 'failed' ? <span className="text-destructive">Agent check failed</span> : device?.accounts.length ? <><span>{device.accounts.length} {device.accounts.length === 1 ? 'account' : 'accounts'}{device.status === 'unavailable' ? ' · Unavailable' : ''}</span></> : device?.status === 'unavailable' ? 'Agents unavailable' : device ? 'No agent accounts found' : 'Agents not checked'}
        </span>}
        {!open && <span className={`mt-1 wrap-anywhere text-xs ${github.statusColor}`}>GitHub · {github.status}</span>}
      </span>
      {working&&<Spinner />}<Badge variant={!working && (host.status === 'unavailable' || device?.status === 'unavailable') ? 'error' : 'neutral'}>{status}</Badge>
      <Icon icon={ArrowDown01Icon} className="shrink-0 transition-transform group-data-[state=open]:rotate-180" />
    </CollapsibleTrigger>
    <DeviceWarnings hostId={host.id} computerName={host.name} layout="inline" className="mr-3 shrink-0" />
    </div>
    <CollapsibleContent className="px-3 pb-3">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 text-sm"><span>Device icon</span><DeviceIconPicker computerId={host.id} name={host.name} /></div>
        {device?.detection && <p className="text-sm">Codex {device.detection.codexVersion ?? 'unavailable'}</p>}
        {connectionError&&<Alert variant="destructive"><AlertDescription>{connectionError}</AlertDescription></Alert>}
        {host.passwordSaved && !changingPassword ? <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">Password saved</span>
          <div className="flex gap-2"><Button size="xs" variant="outline" disabled={busy} onClick={()=>setChangingPassword(true)}>Replace password</Button><Button size="xs" variant="ghost" disabled={busy} onClick={()=>void action('/hosts/password',{id:host.id,password:''})}>Forget</Button></div>
        </div> : <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();const value=password;setPassword('');setChangingPassword(false);void action('/hosts/password',{id:host.id,password:value})}}>
          <Field><FieldLabel htmlFor={`password-${host.id}`}>SSH password</FieldLabel><Input id={`password-${host.id}`} type="password" autoComplete="new-password" placeholder="Saved securely for future connections" value={password} disabled={busy} onChange={e=>setPassword(e.target.value)} /></Field>
          <Button size="sm" variant="outline" disabled={busy||!password}>Save and connect</Button>
          {host.passwordSaved&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>{setChangingPassword(false);setPassword('')}}>Cancel</Button>}
        </form>}
        {device?.autoStart === false && <p className="text-xs text-muted-foreground">The device service won’t start automatically after a restart. Use Check connection to start it again.</p>}
        {device && <DeviceTerminals client={client} device={device} busy={busy} onChange={onDevicesChange} />}
        <DeviceGithubSettings sharedSshFailure={sharedSshFailure} github={github} computerName={host.name} />
        <DeviceAgentSettings sharedSshFailure={sharedSshFailure} client={client} hostId={host.id} computerName={host.name} changed={changed} catalog={devices} onCatalogChange={onDevicesChange} />
        <div className="flex flex-wrap gap-2">{host.attention&&<Button size="xs" disabled={busy} onClick={signIn}>{host.attention==='signIn'?'Sign in':'Review host key'}</Button>}<Button size="xs" variant="outline" disabled={busy} onClick={()=>void action('/hosts/probe',{id:host.id})}>Check connection</Button><Button size="xs" variant="ghost" disabled={busy} onClick={edit}>Edit</Button><Button size="xs" variant="ghost" disabled={busy} onClick={()=>void action('/hosts/remove',{id:host.id})}>Remove</Button></div>
      </div>
    </CollapsibleContent>
  </Collapsible>
}
