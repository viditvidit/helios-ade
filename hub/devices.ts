import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import type { Store } from './store.ts'
import type { Hosts } from './hosts.ts'
import { remoteFiles } from './remote-package.ts'
import { remoteRuntime } from './remote-runtime.ts'
import { DEVICE_PROTOCOL, accountDevice, deviceAccount } from '../src/shared/devices.ts'
import type { DeviceCatalog, DeviceConnection } from '../src/shared/devices.ts'
import type { Catalog } from '../src/shared/runtime.ts'

export class Devices {
  private store: Store
  private hosts: Hosts
  private failures = new Map<string, string>()
  private connecting = new Map<string, Promise<DeviceCatalog>>()
  constructor(store: Store, hosts: Hosts) {
    this.store = store; this.hosts = hosts
    store.db.exec('CREATE TABLE IF NOT EXISTS devices(host_id TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS device_workspaces(project_id TEXT NOT NULL,host_id TEXT NOT NULL,directory TEXT NOT NULL,PRIMARY KEY(project_id,host_id))')
  }
  private connections(): DeviceConnection[] { return this.store.db.prepare('SELECT data FROM devices').all().map(r => JSON.parse(String(r.data))) }
  private save(device: DeviceConnection) { this.store.db.prepare('INSERT INTO devices VALUES (?,?) ON CONFLICT(host_id) DO UPDATE SET data=excluded.data').run(device.hostId, JSON.stringify(device)) }
  catalog(): DeviceCatalog {
    return { checks: this.hosts.hosts().flatMap<NonNullable<DeviceCatalog['checks']>[number]>(host => this.connecting.has(host.id) ? [{ hostId: host.id, state: 'checking' as const }] : this.failures.has(host.id) ? [{ hostId: host.id, state: 'failed' as const, error: this.failures.get(host.id) }] : []), devices: this.connections().map(({ token: _token, port: _port, catalog: _catalog, ...device }) => device), workspaces: this.store.db.prepare('SELECT project_id AS projectId,host_id AS hostId,directory FROM device_workspaces').all() as DeviceCatalog['workspaces'] }
  }
  connection(id: string) { const device = this.connections().find(d => d.hostId === id); if (!device) throw new Error('Connect this device’s agents in Settings → Devices'); return device }
  async call<T>(hostId: string, path: string, input?: unknown): Promise<T> {
    const device = this.connection(hostId)
    try {
      const port = await this.hosts.tunnel(hostId, device.port)
      const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: input === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${device.token}`, 'Content-Type': 'application/json' }, ...(input === undefined ? {} : { body: JSON.stringify(input) }), signal: AbortSignal.timeout(65_000) })
      if (response.headers.get('X-Helios-Device') !== device.deviceId) throw new Error('Device identity changed; restore its original data before continuing')
      const data = await response.json() as T & { error?: string }
      if (!response.ok) throw new Error(data.error ?? 'Device request failed')
      if (device.status !== "connected") this.save({ ...this.connection(hostId), status: "connected", error: undefined })
      return data
    } catch (error) { this.save({ ...this.connection(hostId), status: 'unavailable', error: error instanceof Error ? error.message : String(error) }); throw error }
  }
  discover(hostId: string) {
    void this.connect(hostId).catch(() => { /* The catalog exposes the failure for retry. */ })
  }
  async connect(hostId: string): Promise<DeviceCatalog> {
    const old = this.connecting.get(hostId); if (old) return old
    this.failures.delete(hostId)
    const pending = this.install(hostId).catch(error => {
      this.failures.set(hostId, error instanceof Error ? error.message : String(error)); throw error
    }); this.connecting.set(hostId, pending)
    try { return await pending } finally { this.connecting.delete(hostId) }
  }
  private async install(hostId: string) {
    const host = this.hosts.host(hostId), paths: string[] = []
    // Reuse the service, compiling on the hub so remote Node need not understand TypeScript.
    for (const folder of ['hub', 'src/shared']) for (const name of readdirSync(new URL(`../${folder}/`, import.meta.url)).sort()) {
      if (!/\.(ts|js|mjs|py)$/.test(name)) continue
      paths.push(`${folder}/${name}`)
    }
    const files = { 'package.json': '{"type":"module"}', ...remoteFiles(paths) }
    const release = createHash('sha256').update(JSON.stringify(files)).digest('hex')
    const ssh = this.hosts.ssh(host)
    const command = remoteRuntime(host.node, ['--input-type=module', '-e', readFileSync(new URL('./device-install.mjs', import.meta.url), 'utf8')])
    const output = await new Promise<string>((resolve, reject) => {
      const child = spawn('ssh', [...ssh.args, command], { env: ssh.env, stdio: ['pipe', 'pipe', 'pipe'] })
      let stdout = '', stderr = ''
      const timer = setTimeout(() => { child.kill(); reject(new Error('Device setup timed out; reconnect to check its existing service')) }, 60_000)
      child.stdout.on('data', b => { stdout += b; if (stdout.length > 65_536) child.kill() })
      child.stderr.on('data', b => { stderr = (stderr + b).slice(-2000) })
      child.stdin.on('error', () => {})
      child.on('error', e => { clearTimeout(timer); reject(e) })
      child.on('exit', code => { clearTimeout(timer); code === 0 ? resolve(stdout) : reject(new Error(stderr || 'SSH device setup failed')) })
      child.stdin.end(JSON.stringify({ coordinatorId: this.store.hubId, release, files, codex: host.codex }))
    })
    const result = JSON.parse(output) as { deviceId: string; protocol: number; port: number; token: string }
    if (result.protocol !== DEVICE_PROTOCOL || !Number.isInteger(result.port) || result.port < 1 || result.port > 65535 || typeof result.token !== 'string' || result.token.length < 32 || typeof result.deviceId !== 'string') throw new Error('Incompatible device runtime')
    const old = this.connections().find(d => d.hostId === hostId)
    if (old && old.deviceId !== result.deviceId) throw new Error('Device identity changed; its original sessions must be recovered before reconnecting')
    this.save({ ...old, hostId, deviceId: result.deviceId, port: result.port, token: result.token, status: 'connected', accounts: old?.accounts ?? [] })
    await this.refresh(hostId)
    return this.catalog()
  }
  async refresh(hostId: string) {
    const catalog = await this.call<Catalog>(hostId, '/catalog')
    const host = this.hosts.host(hostId)
    const qualify = (a: Catalog['accounts'][number]) => ({ ...a, id: deviceAccount(hostId, a.id), hostId, hostName: host.name })
    const qualified = { ...catalog, accounts: catalog.accounts.map(qualify), removedAccounts: catalog.removedAccounts?.map(qualify), models: catalog.models.map(m => ({ ...m, id: deviceAccount(hostId, m.id.split('/')[0]) + m.id.slice(m.id.indexOf('/')), provider: `${host.name} · ${m.provider}` })) }
    this.save({ ...this.connection(hostId), status: 'connected', error: undefined, kind: catalog.deviceKind, accounts: qualified.accounts, catalog: qualified })
    return qualified
  }
  accounts() { return this.connections().flatMap(d => d.accounts.map(a => ({ ...a, ...(d.status === 'unavailable' ? { error: `${this.hosts.host(d.hostId).name} unavailable` } : {}) }))) }
  async catalogs() {
    await Promise.allSettled(this.connections().filter(d => !this.connecting.has(d.hostId)).map(d => this.refresh(d.hostId)))
    return this.connections().map(d => ({ accounts: this.accounts().filter(a => accountDevice(a.id)?.hostId === d.hostId), models: d.status === 'connected' ? d.catalog?.models ?? [] : [], removedAccounts: d.catalog?.removedAccounts ?? [] }))
  }
  location(threadId: string, hostId: string) {
    const row = this.store.db.prepare('SELECT l.directory FROM device_workspaces l JOIN threads t ON t.project_id=l.project_id WHERE t.id=? AND l.host_id=?').get(threadId, hostId)
    if (!row) throw new Error('Map this project on the selected device in Settings → Devices')
    return { hostId, directory: String(row.directory) }
  }
  async bind(projectId: string, hostId: string, directory: string) {
    this.connection(hostId)
    if (typeof directory !== 'string' || !directory.startsWith('/') || !this.store.db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) throw new Error('Select a project and an absolute path on the device')
    const used = () => this.store.db.prepare('SELECT account_id FROM participants p JOIN threads t ON t.id=p.thread_id WHERE t.project_id=?').all(projectId).some(p => accountDevice(String(p.account_id))?.hostId === hostId)
    if (used()) throw new Error('This device already has participants in the project. Keep their original workspace.')
    const checked = await this.call<{ directory: string }>(hostId, '/device/workspace', { command: 'verify', directory })
    if (used()) throw new Error('A participant was added while checking this workspace; the mapping was not changed')
    this.store.db.prepare('INSERT INTO device_workspaces VALUES (?,?,?) ON CONFLICT(project_id,host_id) DO UPDATE SET directory=excluded.directory').run(projectId, hostId, checked.directory)
    return this.catalog()
  }
}
