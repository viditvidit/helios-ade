import type { HubClient } from "./client"
import { DeviceIcon } from "@/components/DeviceIcon"
import type { DeviceCatalog } from "@/shared/devices"
import { DeviceGithubSettings, useDeviceGithub } from "./DeviceGithubSettings"
import { DeviceAgentSettings } from "./DeviceAgentSettings"
import { useState } from "react"
import { ArrowDown01Icon, Download01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel } from "@/components/ui/field"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import type { Host } from "@/shared/hosts"

export function HostDeviceRow({host,busy,pending,action,edit,client,changed,devices,onDevicesChange}:{devices:DeviceCatalog;onDevicesChange:(catalog:DeviceCatalog)=>void;client:HubClient;changed:()=>void;host:Host;busy:boolean;pending:string;action:(path:string,input:unknown)=>Promise<void>;edit:()=>void}) {
  const github=useDeviceGithub(client,host)
  const [password,setPassword]=useState('')
  const [changingPassword,setChangingPassword]=useState(false)
  const device=devices.devices.find(device=>device.hostId===host.id)
  const check=devices.checks?.find(check=>check.hostId===host.id)
  const checking=check?.state==='checking'
  const updating=pending===`${host.id}:/hosts/update`
  const working=pending.startsWith(`${host.id}:`)
  const status=updating?'Updating Codex':working?'Connecting':device?.status==='unavailable'?'Device unavailable':host.status==='connected'?'SSH connected':host.status==='unchecked'?'Not checked':'Needs attention'
  return <Collapsible className="min-w-0">
    <CollapsibleTrigger className="group flex w-full items-center gap-3 rounded-lg p-3 text-left">
      <DeviceIcon kind={device?.kind} className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="truncate text-sm font-medium">{host.name}</span><span className="truncate text-xs text-muted-foreground">{host.target}</span>
        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {checking ? <><Spinner /><span>Checking agents…</span></> : check?.state === 'failed' ? <span className="text-destructive">Agent check failed</span> : device?.accounts.length ? <><span>{device.accounts.length} {device.accounts.length === 1 ? 'account' : 'accounts'}{device.status === 'unavailable' ? ' · Unavailable' : ''}</span></> : device?.status === 'unavailable' ? 'Agents unavailable' : device ? 'No agent accounts found' : 'Agents not checked'}
        </span>
        <span className={`mt-1 wrap-anywhere text-xs ${github.statusColor}`}>GitHub · {github.status}</span>
      </span>
      {working&&<Spinner />}<Badge variant={!working && (host.status === 'unavailable' || device?.status === 'unavailable') ? 'error' : 'neutral'}>{status}</Badge>
      <Icon icon={ArrowDown01Icon} className="shrink-0 transition-transform group-data-[state=open]:rotate-180" />
    </CollapsibleTrigger>
    <CollapsibleContent className="px-3 pb-3">
      <div className="flex flex-col gap-3">
        {device?.detection && <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Codex {device.detection.codexVersion ?? 'unavailable'}</span>{device.detection.codexUpdate&&<Button size="xs" disabled={busy} onClick={()=>void action('/hosts/update',{id:host.id})}>{updating?<Spinner />:<Icon icon={Download01Icon} data-icon="inline-start" />}Update to {device.detection.codexUpdate}</Button>}</div>}
        {device?.detection?.codexUpdate&&<p className="text-xs text-muted-foreground">Install the compatible version for Helios on this device. Your existing Codex installation is kept.</p>}
        {host.error&&<Alert variant="destructive"><AlertDescription>{host.error}</AlertDescription></Alert>}
        {host.executorRestartRequired&&<Alert><AlertDescription>Restart this executor to recover an earlier run:<code className="break-all">{host.codex} exec-server --listen ws://127.0.0.1:{host.executorPort}</code></AlertDescription></Alert>}
        {host.passwordSaved && !changingPassword ? <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">Password saved</span>
          <div className="flex gap-2"><Button size="xs" variant="outline" disabled={busy} onClick={()=>setChangingPassword(true)}>Replace password</Button><Button size="xs" variant="ghost" disabled={busy} onClick={()=>void action('/hosts/password',{id:host.id,password:''})}>Forget</Button></div>
        </div> : <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();const value=password;setPassword('');setChangingPassword(false);void action('/hosts/password',{id:host.id,password:value})}}>
          <Field><FieldLabel htmlFor={`password-${host.id}`}>SSH password</FieldLabel><Input id={`password-${host.id}`} type="password" autoComplete="new-password" placeholder="Saved securely for future connections" value={password} disabled={busy} onChange={e=>setPassword(e.target.value)} /></Field>
          <Button size="sm" variant="outline" disabled={busy||!password}>Save and connect</Button>
          {host.passwordSaved&&<Button size="sm" variant="ghost" disabled={busy} onClick={()=>{setChangingPassword(false);setPassword('')}}>Cancel</Button>}
        </form>}
        <DeviceGithubSettings github={github} computerName={host.name} />
        <DeviceAgentSettings client={client} hostId={host.id} computerName={host.name} changed={changed} catalog={devices} onCatalogChange={onDevicesChange} />
        <div className="flex flex-wrap gap-2"><Button size="xs" variant="outline" disabled={busy} onClick={()=>void action('/hosts/probe',{id:host.id})}>Check connection</Button><Button size="xs" variant="ghost" disabled={busy} onClick={edit}>Edit</Button><Button size="xs" variant="ghost" disabled={busy} onClick={()=>void action('/hosts/remove',{id:host.id})}>Remove</Button></div>
      </div>
    </CollapsibleContent>
  </Collapsible>
}
