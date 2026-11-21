import { PreviewTunnels } from './PreviewTunnels'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import type { WorkspaceComputer } from '@/shared/hosts'
import type { HubClient } from './client'

export function ProjectSettings({ client, directory, hostId }: { client: HubClient; directory: string; hostId?: string }) {
  const [rows, setRows] = useState<WorkspaceComputer[]>([])
  const [host, setHost] = useState(hostId ?? '')
  const [destination, setDestination] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    client.computers(directory).then(rows => { if (live) setRows(rows) }).catch(e => { if (live) setError(String(e)) })
    return () => { live = false }
  }, [client, directory])
  const candidates = rows.filter(row => !row.directory && row.available && row.kind !== 'local')
  const target = candidates.find(row => row.id === host) ?? candidates[0]
  async function add() {
    if (!target) return
    setBusy(true); setError('')
    try {
      await client.addProjectToDevice(directory, target.id, destination)
      setRows(await client.computers(directory)); setDestination('')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  return <><section className="settings-card space-y-4 p-4">
    <h3 className="font-medium">Project folders</h3>
    {rows.filter(row => row.directory).map(row => <div key={row.id}><p>{row.name}</p><p className="break-all text-xs text-muted-foreground">{row.directory}</p></div>)}
    {target ? <form className="space-y-3 border-t pt-3" onSubmit={event => { event.preventDefault(); void add() }}>
      <Label htmlFor="project-device">Add device</Label>
      <Select value={target.id} onValueChange={setHost} disabled={busy}><SelectTrigger id="project-device"><SelectValue /></SelectTrigger><SelectContent>{candidates.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>
      <Label htmlFor="project-destination">Project folder on device</Label>
      <Input id="project-destination" placeholder={'~/Projects/' + directory.split('/').pop()} value={destination} disabled={busy} onChange={e => setDestination(e.target.value)} />
      <p className="text-xs text-muted-foreground">Helios reuses a matching checkout or clones the default branch. Projects without an origin are copied once over SSH.</p>
      <Button size="sm" disabled={busy || (!!destination && !destination.startsWith('/'))}>{busy && <Spinner />}{busy ? 'Setting up project…' : 'Add device'}</Button>
    </form> : <p className="text-sm text-muted-foreground">Connect another computer in Devices to add a project folder.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section><PreviewTunnels client={client} directory={directory} devices={rows.filter(row => row.kind !== 'local' && row.directory)} /></>
}
