import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { PreviewShare, WorkspaceComputer } from '@/shared/hosts'
import type { HubClient } from '../client'

export function PreviewTunnels({ client, projectId, devices }: { client: HubClient; projectId: string; devices: WorkspaceComputer[] }) {
  const [host, setHost] = useState('')
  const [source, setSource] = useState<PreviewShare['source']>('device')
  const [port, setPort] = useState('3000')
  const [receiver, setReceiver] = useState('13000')
  const [shares, setShares] = useState<PreviewShare[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = devices.find(device => device.id === host) ?? devices[0]

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const rows = await client.api<PreviewShare[]>('/project/previews?projectId=' + encodeURIComponent(projectId), undefined, controller.signal)
        if (!controller.signal.aborted) setShares(rows)
      } catch (e) { if (!controller.signal.aborted) setError(String(e)) }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 2000)
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [client, projectId])

  async function update(id?: string) {
    setBusy(true)
    setError('')
    try {
      const path = id ? 'stop' : 'start'
      const body = id ? { projectId, id } : { projectId, hostId: selected?.id, source, port: Number(port), receiverPort: Number(receiver) }
      setShares(await client.api<PreviewShare[]>('/project/previews/' + path, body))
    } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  return <section className="rounded-lg border bg-(--settings-surface)">
    <header className="border-b px-4 py-3">
      <h3 className="font-medium">Preview tunnels</h3>
      <p className="text-xs text-muted-foreground">Open an app running on one computer from another.</p>
    </header>
    {selected && <form className="space-y-4 p-4" onSubmit={e => { e.preventDefault(); void update() }}>
      <div className="grid gap-3 @min-[440px]:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="preview-device">Project device</Label>
          <Select value={selected.id} onValueChange={setHost}>
            <SelectTrigger id="preview-device" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{devices.map(device => <SelectItem key={device.id} value={device.id}>{device.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="preview-source">App runs on</Label>
          <Select value={source} onValueChange={value => setSource(value === 'local' ? 'local' : 'device')}>
            <SelectTrigger id="preview-source" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="device">{selected.name}</SelectItem><SelectItem value="local">This computer</SelectItem></SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="preview-app-port">App port</Label>
          <Input id="preview-app-port" required type="number" min={1024} max={65535} value={port} onChange={e => setPort(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="preview-receiver-port">Port on {source === 'local' ? selected.name : 'this computer'}</Label>
          <Input id="preview-receiver-port" required type="number" min={1024} max={65535} value={receiver} onChange={e => setReceiver(e.target.value)} />
        </div>
      </div>
      <Button size="sm" variant="outline" disabled={busy || !selected.available}>Watch app port</Button>
    </form>}
    {!selected && <p className="px-4 py-3 text-sm text-muted-foreground">Link a project folder on a device to share a preview.</p>}
    {shares.map(s => {
      const name = devices.find(d => d.id === s.hostId)?.name ?? s.hostId
      return <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm">
        <div className="space-y-1">
          <p>{s.source === 'local' ? 'This computer' : name} (port {s.port}) → {s.source === 'local' ? name : 'This computer'}
            {s.automatic && <span className="ms-2 text-xs text-muted-foreground">Automatic</span>}
          </p>
          <p className="text-xs text-muted-foreground">{s.state === 'ready' ? <code>127.0.0.1:{s.receiverPort}</code> : s.state === 'waiting' ? 'Waiting for the app and SSH connection…' : s.error}</p>
        </div>
        {!s.automatic && <Button size="sm" variant="outline" disabled={busy} onClick={() => void update(s.id)}>Stop watching</Button>}
      </div>
    })}
    {error && <p role="alert" className="border-t px-4 py-3 text-sm text-destructive">{error}</p>}
  </section>
}
