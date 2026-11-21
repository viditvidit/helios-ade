import type { HubClient } from "./client"
import { DeviceAgentSettings } from "./device-agent-settings"
import { useState } from "react"
import { ArrowDown01Icon, ComputerIcon, Download01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel } from "@/components/ui/field"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import type { Host } from "@/shared/hosts"

export function HostDeviceRow({host,busy,pending,action,edit,client,changed}:{client:HubClient;changed:()=>void;host:Host;busy:boolean;pending:string;action:(path:string,input:unknown)=>Promise<void>;edit:()=>void}) {
  const [password,setPassword]=useState('')
  const updating=pending===`${host.id}:/hosts/update`
  const working=pending.startsWith(`${host.id}:`)
  const status=updating?'Updating Codex':working?'Connecting':host.updateRequired?'Update required':host.status==='connected'?'SSH connected':host.status==='unchecked'?'Not checked':'Needs attention'
  return <Collapsible className="min-w-0">
    <CollapsibleTrigger className="group flex w-full items-center gap-3 rounded-lg p-3 text-left">
      <Icon icon={ComputerIcon} className="size-5 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="truncate text-sm font-medium">{host.name}</span><span className="truncate text-xs text-muted-foreground">{host.target}</span></span>
      {working&&<Spinner />}<Badge variant={host.status==='connected'&&!working?'success':'neutral'}>{status}</Badge>
      <Icon icon={ArrowDown01Icon} className="shrink-0 transition-transform group-data-[state=open]:rotate-180" />
    </CollapsibleTrigger>
    <CollapsibleContent className="px-3 pb-3">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Codex {host.codexVersion??'not checked'}</span>{host.updateRequired&&<Button size="xs" disabled={busy} onClick={()=>void action('/hosts/update',{id:host.id})}>{updating?<Spinner />:<Icon icon={Download01Icon} data-icon="inline-start" />}Update to {host.requiredCodexVersion}</Button>}</div>
        {host.updateRequired&&<p className="text-xs text-muted-foreground">Install the compatible version for Helios on this device. Your existing Codex installation is kept.</p>}
        {host.error&&!host.updateRequired&&<Alert variant="destructive"><AlertDescription>{host.error}</AlertDescription></Alert>}
        {host.executorRestartRequired&&<Alert><AlertDescription>For compute-only connections, restart the remote executor. Device-owned agents use Reconnect agents below:<code className="break-all">{host.codex} exec-server --listen ws://127.0.0.1:{host.executorPort}</code></AlertDescription></Alert>}
        <form className="flex items-end gap-2" onSubmit={e=>{e.preventDefault();const value=password;setPassword('');void action('/hosts/password',{id:host.id,password:value})}}>
          <Field><FieldLabel htmlFor={`password-${host.id}`}>SSH password</FieldLabel><Input id={`password-${host.id}`} type="password" autoComplete="off" placeholder="Held until hub restart" value={password} disabled={busy} onChange={e=>setPassword(e.target.value)} /></Field>
          <Button size="sm" variant="outline" disabled={busy||!password}>Connect</Button>
        </form>
        <DeviceAgentSettings client={client} hostId={host.id} changed={changed} />
        <div className="flex flex-wrap gap-2"><Button size="xs" variant="outline" disabled={busy} onClick={()=>void action('/hosts/probe',{id:host.id})}>Check connection</Button><Button size="xs" variant="ghost" disabled={busy} onClick={edit}>Edit</Button><Button size="xs" variant="ghost" disabled={busy} onClick={()=>void action('/hosts/remove',{id:host.id})}>Remove</Button></div>
      </div>
    </CollapsibleContent>
  </Collapsible>
}
