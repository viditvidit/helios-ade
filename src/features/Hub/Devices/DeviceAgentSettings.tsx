import { useState } from 'react'
import { AgentIcon } from '@/components/AgentIcon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { DeviceCatalog } from '@/shared/devices'
import type { HubClient } from '../client'

export function DeviceAgentSettings({ client, hostId, computerName, changed, catalog, onCatalogChange, sharedSshFailure }: { sharedSshFailure: boolean; catalog: DeviceCatalog; onCatalogChange: (catalog: DeviceCatalog) => void; client: HubClient; hostId: string; computerName: string; changed: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const device = catalog.devices.find(d => d.hostId === hostId)
  const check = catalog.checks?.find(check => check.hostId === hostId)
  const checking = check?.state === 'checking'
  const discoveryError = check?.error ?? device?.error
  const message = error || discoveryError
  async function retry() {
    setBusy(true); setError('')
    try {
      await client.api('/devices/connect', { hostId, detectOnly: true }, AbortSignal.timeout(190_000))
      onCatalogChange(await client.api<DeviceCatalog>('/devices')); await client.refreshHosts(); changed()
    }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  return <section className="min-w-0 space-y-3 border-t pt-3" aria-label={`Agents on ${computerName}`} aria-busy={busy || checking}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-medium">Agents on {computerName}</h4>
      {checking ? <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner />Checking agents…</span> : (discoveryError || device?.status === 'unavailable') && <Button size="xs" variant="outline" disabled={busy} onClick={() => void retry()}>{busy && <Spinner />}Retry check</Button>}
    </div>
    <p className="text-xs text-muted-foreground">Accounts listed here keep their native sessions and credentials on {computerName}.</p>
    {!device && !checking && !discoveryError && <p className="text-xs text-muted-foreground">Agents are checked automatically when {computerName} connects.</p>}
    {device && <>
      <div className="flex items-center gap-2 text-xs"><Badge variant={device.status === 'unavailable' ? 'error' : 'neutral'}>{device.status === 'connected' ? 'Connected' : 'Unavailable'}</Badge><span className="text-muted-foreground">Device runtime</span></div>
      {device.accounts.map(account => <div key={account.id} className="flex min-w-0 items-center gap-3 rounded-md border p-3"><AgentIcon agent={account.providerKind ?? "codex"} identity={account.registryId ?? account.binary} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{account.name}</p><p className="wrap-anywhere text-xs text-muted-foreground">{account.identity ?? 'Sign in from Agents settings'}</p>{account.plan && <p className="text-xs text-muted-foreground">Plan: <span className="capitalize">{account.plan}</span></p>}{account.error && <p className="wrap-anywhere text-xs text-destructive">{account.error}</p>}</div><Badge variant={account.error ? 'error' : 'neutral'}>{device.status !== 'connected' ? 'Unavailable' : account.identity && !account.error ? 'Connected' : 'Needs attention'}</Badge></div>)}
      {!checking && !device.accounts.length && device.status === 'connected' && <p className="text-xs text-muted-foreground">No accounts found. Add an account for {computerName} in Agents settings.</p>}
    </>}
    {!checking && message && (!sharedSshFailure || message !== discoveryError) && <p role="alert" className="wrap-anywhere text-xs text-destructive">{message}</p>}
  </section>
}
