import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { PreviewShare, WorkspaceComputer } from '@/shared/hosts'
import type { HubClient } from './client'

export function PreviewTunnels({ client, directory, devices }: { client: HubClient; directory: string; devices: WorkspaceComputer[] }) {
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
        const rows = await client.api<PreviewShare[]>('/project/previews?directory=' + encodeURIComponent(directory), undefined, controller.signal)
        if (!controller.signal.aborted) setShares(rows)
      } catch (e) { if (!controller.signal.aborted) setError(String(e)) }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 2000)
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [client, directory])

  async function update(id?: string) {
    setBusy(true)
    setError('')
    try {
      const path = id ? 'stop' : 'start'
      const body = id ? { directory, id } : { directory, hostId: selected?.id, source, port: Number(port), receiverPort: Number(receiver) }
      setShares(await client.api<PreviewShare[]>('/project/previews/' + path, body))
    } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  return <section className="settings-card space-y-3 p-4">
    <h3 className="font-medium">Preview tunnels</h3>
    {selected && <form className="space-y-3" onSubmit={e => { e.preventDefault(); void update() }}>
      <label className="block">Project device <select value={selected.id} onChange={e => setHost(e.target.value)}>{devices.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label className="block">App runs on <select value={source} onChange={e => setSource(e.target.value as PreviewShare['source'])}><option value="device">{selected.name}</option><option value="local">This computer</option></select></label>
      <div className="flex gap-3"><label>App port<Input required type="number" min={1024} max={65535} value={port} onChange={e => setPort(e.target.value)} /></label>
        <label>Port on {source === 'local' ? selected.name : 'this computer'}<Input required type="number" min={1024} max={65535} value={receiver} onChange={e => setReceiver(e.target.value)} /></label></div>
      <Button size="sm" disabled={busy || !selected.available}>Watch app port</Button>
    </form>}
    {!selected && <p>Link a project folder on a device to share a preview.</p>}
    {shares.map(s => {
      const name = devices.find(d => d.id === s.hostId)?.name ?? s.hostId
      return <div key={s.id} className="space-y-1 border-t pt-2 text-sm">
        <p>{s.source === 'local' ? 'This computer' : name} (port {s.port}) → {s.source === 'local' ? name : 'This computer'}</p>
        <p>{s.state === 'ready' ? <code>127.0.0.1:{s.receiverPort}</code> : s.state === 'waiting' ? 'Waiting for the app and SSH connection…' : s.error}</p>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void update(s.id)}>Stop watching</Button>
      </div>
    })}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>
}
