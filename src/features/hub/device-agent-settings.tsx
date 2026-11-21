import { useEffect, useState } from 'react'
import { AgentIcon } from '@/components/agent-icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import type { DeviceCatalog } from '@/shared/devices'
import type { HubSnapshot } from '@/shared/hub'
import type { HubClient } from './client'

export function DeviceAgentSettings({ client, hostId, changed, catalog, onCatalogChange }: { catalog: DeviceCatalog; onCatalogChange: (catalog: DeviceCatalog) => void; client: HubClient; hostId: string; changed: () => void }) {
  const [projects, setProjects] = useState<HubSnapshot['projects']>([])
  const [projectId, setProjectId] = useState(''), [directory, setDirectory] = useState('')
  const [mode, setMode] = useState('device')
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState('')
  const device = catalog.devices.find(d => d.hostId === hostId)
  const check = catalog.checks?.find(check => check.hostId === hostId)
  const checking = check?.state === 'checking'
  const discoveryError = check?.error ?? device?.error
  useEffect(() => {
    let cancelled = false
    void client.api<HubSnapshot>('/snapshot').then(snapshot => {
      if (!cancelled) setProjects(snapshot.projects)
    }).catch(e => { if (!cancelled) setError(String(e)) }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [client, hostId])
  async function action(path: string, body: unknown) {
    setBusy(true); setError('')
    try {
      await client.api(path, body, AbortSignal.timeout(190_000))
      onCatalogChange(await client.api<DeviceCatalog>('/devices')); await client.refreshHosts(); changed()
    }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  return <section className="min-w-0 space-y-3 border-t pt-3" aria-label="Agents on this device" aria-busy={busy || loading || checking}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-medium">Agents on this device</h4>
      {checking || loading ? <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner />Checking agents…</span> : (discoveryError || device?.status === 'unavailable') && <Button size="xs" variant="outline" disabled={busy} onClick={() => void action('/devices/connect', { hostId })}>{busy && <Spinner />}Retry check</Button>}
    </div>
    <p className="text-xs text-muted-foreground">Use this computer’s Codex account and subscription. Sessions and credentials stay here; the shared chat stays in Helios.</p>
    {!device && !loading && !checking && !discoveryError && <p className="text-xs text-muted-foreground">Agents are checked automatically when this device connects.</p>}
    {device && <>
      <div className="flex items-center gap-2 text-xs"><Badge variant={device.status === 'connected' ? 'success' : 'neutral'}>{device.status === 'connected' ? 'Connected' : 'Unavailable'}</Badge><span className="text-muted-foreground">Device runtime</span></div>
      {device.accounts.map(account => <div key={account.id} className="flex min-w-0 items-center gap-3 rounded-md border p-3"><AgentIcon agent="codex" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{account.name}</p><p className="wrap-anywhere text-xs text-muted-foreground">{account.identity ?? 'Sign in from Agents settings'}</p>{account.plan && <p className="text-xs text-muted-foreground">Plan: <span className="capitalize">{account.plan}</span></p>}{account.error && <p className="wrap-anywhere text-xs text-destructive">{account.error}</p>}</div><Badge variant={device.status === 'connected' && account.identity && !account.error ? 'success' : 'neutral'}>{device.status !== 'connected' ? 'Unavailable' : account.identity && !account.error ? 'Connected' : 'Needs attention'}</Badge></div>)}
      {!checking && !device.accounts.length && device.status === 'connected' && <p className="text-xs text-muted-foreground">No Codex account found. Sign in to Codex on this device, then check the connection again.</p>}
      <div className="space-y-1">{catalog.workspaces.filter(w => w.hostId === hostId).map(w => <p key={w.projectId} className="wrap-anywhere text-xs text-muted-foreground">{projects.find(p => p.id === w.projectId)?.directory.split('/').at(-1) ?? 'Project'} → {w.directory}</p>)}</div>
    </>}
    {!checking && discoveryError && <p role="alert" className="wrap-anywhere text-xs text-destructive">{discoveryError}</p>}
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); void action(mode === 'device' ? '/devices/setup-project' : '/hosts/bind', { hostId, projectId, directory }) }}>
        <Field><FieldLabel htmlFor={`device-mode-${hostId}`}>Agent account</FieldLabel><Select value={mode} disabled={busy} onValueChange={setMode}><SelectTrigger id={`device-mode-${hostId}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="device">Use this device’s account</SelectItem><SelectItem value="compute">Use a hub account</SelectItem></SelectContent></Select></Field>
        <Field><FieldLabel htmlFor={`device-project-${hostId}`}>Project on this device</FieldLabel><Select value={projectId} disabled={busy || !projects.length} onValueChange={value => { setProjectId(value); setDirectory(catalog.workspaces.find(w => w.hostId === hostId && w.projectId === value)?.directory ?? '') }}><SelectTrigger id={`device-project-${hostId}`}><SelectValue placeholder="Choose a Helios project" /></SelectTrigger><SelectContent>{projects.map(project => <SelectItem key={project.id} value={project.id}>{project.directory.split('/').at(-1)}</SelectItem>)}</SelectContent></Select></Field>
        <Field><FieldLabel htmlFor={`device-directory-${hostId}`}>Workspace folder</FieldLabel><Input id={`device-directory-${hostId}`} value={directory} disabled={busy} required={mode === "compute"} placeholder={mode === "compute" ? "/home/user/projects/my-app" : "~/Projects/" + (projects.find(p => p.id === projectId)?.directory.split("/").pop() ?? "my-app")} onChange={event => setDirectory(event.target.value)} /></Field>
        <p className="text-xs text-muted-foreground">{mode === 'device' ? 'Reuse a matching checkout or clone the default branch. Leave the folder blank to use the suggested path.' : 'A hub account keeps the native session and uses this computer for execution. A compatible Codex executor must be running.'}</p>
        <Button size="sm" variant="outline" disabled={busy || !projectId || ((mode === 'compute' || !!directory) && !directory.startsWith('/'))}>{busy && <Spinner />}{mode === 'device' ? 'Add project' : 'Save workspace'}</Button>
        {mode === 'device' && device && directory.startsWith('/') && <Button type="button" variant="ghost" size="sm" disabled={busy || !projectId} onClick={() => void action('/devices/bind', { hostId, projectId, directory })}>Link existing folder</Button>}
      </form>
    {error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
  </section>
}
