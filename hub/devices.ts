import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import type { Store } from './store.ts'
import type { Hosts } from './hosts.ts'
import { lanPin, lanRequest, lanSocket, parsePairingLink, probeLanCertificate, type DeviceSocket, type LanPin } from './lanTransport.ts'
import type { Host } from '../src/shared/hosts.ts'
import { devicePlatform, isAbsoluteDevicePath, type DevicePlatform } from '../src/shared/devicePaths.ts'
import { hubServiceFiles } from './remotePackage.ts'
import { WorktreePreparationRejected } from './gitWorktree.ts'
import { quote, remoteRuntime } from './remoteRuntime.ts'
import { DEVICE_PROTOCOL, accountDevice, deviceAccount, isTerminalUpdateBlocker } from '../src/shared/devices.ts'
import type { DeviceCatalog, DeviceConnection, DeviceHealth, OpenDeviceTerminal } from '../src/shared/devices.ts'
import { CODEX_VERSION } from './codex.ts'
import type { Catalog } from '../src/shared/runtime.ts'
import { CATALOG_VERSION } from '../src/shared/runtime.ts'

const LAN_UPDATE_MESSAGE = 'Update the companion on the device. Helios cannot install updates over LAN yet.'

function packageDevice() {
  const files = hubServiceFiles()
  return { files, release: createHash('sha256').update(JSON.stringify(files)).digest('hex') }
}

export class Devices {
  private store: Store
  private hosts: Hosts
  private failures = new Map<string, string>()
  private connecting = new Map<string, Promise<DeviceCatalog>>()
  private bundle?: ReturnType<typeof packageDevice>
  constructor(store: Store, hosts: Hosts) {
    this.store = store; this.hosts = hosts
    store.db.exec('CREATE TABLE IF NOT EXISTS devices(host_id TEXT PRIMARY KEY,data TEXT NOT NULL)')
  }
  private connections(): DeviceConnection[] { return this.store.db.prepare('SELECT data FROM devices').all().map(r => JSON.parse(String(r.data))) }
  private save(device: DeviceConnection) { this.store.db.prepare('INSERT INTO devices VALUES (?,?) ON CONFLICT(host_id) DO UPDATE SET data=excluded.data').run(device.hostId, JSON.stringify(device)) }
  catalog(): DeviceCatalog {
    const devices = this.connections().map(({ token: _token, port: _port, catalog, ...device }) => {
      const version = catalog?.version
      const runtimeUpdate = version === undefined || version === CATALOG_VERSION ? device.runtimeUpdate
        : version > CATALOG_VERSION ? 'newer' as const : 'available' as const
      return { ...device, catalogVersion: version, runtimeUpdate }
    })
    const checks: NonNullable<DeviceCatalog['checks']> = []
    for (const host of this.hosts.hosts()) {
      if (this.connecting.has(host.id)) checks.push({ hostId: host.id, state: 'checking' })
      else if (this.failures.has(host.id)) checks.push({ hostId: host.id, state: 'failed', error: this.failures.get(host.id) })
    }
    const workspaces = this.store.db.prepare('SELECT project_id AS projectId,host_id AS hostId,directory FROM device_workspaces').all() as DeviceCatalog['workspaces']
    return { expectedCatalogVersion: CATALOG_VERSION, checks, devices, workspaces }
  }
  async check(hostId?: string) {
    const known = new Set(this.hosts.hosts().map(host => host.id))
    // Let an in-flight handshake or update settle so callers act on the device's real state.
    await Promise.allSettled([...this.connecting].filter(([id]) => !hostId || id === hostId).map(([, pending]) => pending))
    await Promise.allSettled(this.connections().filter(device => (!hostId || device.hostId === hostId) && known.has(device.hostId) && !this.connecting.has(device.hostId))
      .map(async device => {
        try {
          const health = await this.call<DeviceHealth>(device.hostId, '/device/health')
          await this.recordHealth(device.hostId, health)
          this.failures.delete(device.hostId)
        } catch (error) {
          this.failures.set(device.hostId, error instanceof Error ? error.message : String(error))
        }
      }))
    return this.catalog()
  }
  /** The device's platform from its last health check. Devices that predate the report are POSIX. */
  platformOf(hostId: string): DevicePlatform { return hostId === 'local' ? devicePlatform(process.platform) : devicePlatform(this.connections().find(device => device.hostId === hostId)?.platform) }
  connection(id: string) { const device = this.connections().find(d => d.hostId === id); if (!device) throw new Error('Connect this device’s agents in Settings → Devices'); return device }
  async socket(hostId: string): Promise<{ socket: DeviceSocket; token: string; deviceId: string }> {
    const device = this.connection(hostId)
    const endpoint = await this.endpoint(hostId)
    const socket: DeviceSocket = endpoint.kind === 'lan' ? await lanSocket(endpoint.pin, '/ws') : new WebSocket(`ws://127.0.0.1:${endpoint.port}/ws`)
    return { socket, token: device.token, deviceId: device.deviceId }
  }
  socketConnected(hostId: string) {
    const device = this.connection(hostId)
    if (device.status !== 'connected') this.save({ ...device, status: 'connected', error: undefined })
  }
  compatibilityIssue(hostId: string) {
    const version = this.connection(hostId).catalog?.version
    if (version === CATALOG_VERSION) return
    return version !== undefined && version > CATALOG_VERSION ? 'Update the local Helios build to match the newer device runtime.' : 'Update the Helios device runtime in Settings → Updates.'
  }
  requireCurrentCatalog(hostId: string) {
    const issue = this.compatibilityIssue(hostId)
    if (issue) throw new Error(issue)
  }
  /** The one place that decides how the coordinator reaches a device: a loopback SSH tunnel, or a pinned LAN TLS connection. */
  private async endpoint(hostId: string): Promise<{ kind: 'ssh'; port: number } | { kind: 'lan'; pin: LanPin }> {
    const host = this.hosts.host(hostId)
    if (host.transport === 'lan') return { kind: 'lan', pin: lanPin(host) }
    return { kind: 'ssh', port: await this.hosts.tunnel(hostId, this.connection(hostId).port) }
  }
  private async send(hostId: string, token: string, path: string, input: unknown, timeout: number): Promise<{ ok: boolean; deviceId?: string | null; data: unknown }> {
    const method = input === undefined ? 'GET' : 'POST'
    const endpoint = await this.endpoint(hostId)
    if (endpoint.kind === 'lan') {
      const reply = await lanRequest(endpoint.pin, path, { method, token, body: input, timeout })
        .catch(cause => { throw new Error('Could not reach the Helios runtime on the LAN.', { cause }) })
      return { ok: reply.status >= 200 && reply.status < 300, deviceId: reply.deviceId, data: reply.data }
    }
    const response = await fetch(`http://127.0.0.1:${endpoint.port}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(input === undefined ? {} : { body: JSON.stringify(input) }), signal: AbortSignal.timeout(timeout) })
      .catch(cause => { throw new Error('Could not reach the Helios runtime through SSH.', { cause }) })
    return { ok: response.ok, deviceId: response.headers.get('X-Helios-Device'), data: await response.json() }
  }
  async call<T>(hostId: string, path: string, input?: unknown, timeout = 65_000): Promise<T> {
    const device = this.connection(hostId)
    let responded = false
    try {
      const reply = await this.send(hostId, device.token, path, input, timeout)
      if (reply.deviceId !== device.deviceId) throw new Error('Device identity changed; restore its original data before continuing')
      const data = reply.data as T & { error?: string; code?: string }
      responded = true
      if (!reply.ok && data.code === 'worktree_preparation_rejected') throw new WorktreePreparationRejected(data.error)
      if (!reply.ok) throw new Error(data.error ?? 'Device request failed')
      if (device.status !== "connected") this.save({ ...this.connection(hostId), status: "connected", error: undefined })
      return data
    } catch (error) {
      if (!responded) this.save({ ...this.connection(hostId), status: 'unavailable', error: error instanceof Error ? error.message : String(error) })
      throw error
    }
  }
  discover(hostId: string) {
    void this.connect(hostId, true).catch(() => { /* The catalog exposes the failure for retry. */ })
  }
  async connect(hostId: string, detectOnly = false, stopProcesses = false): Promise<DeviceCatalog> {
    const old = this.connecting.get(hostId); if (old) return old
    this.failures.delete(hostId)
    const pending = this.install(hostId, undefined, undefined, detectOnly, stopProcesses).catch(error => {
      this.failures.set(hostId, error instanceof Error ? error.message : String(error)); throw error
    }); this.connecting.set(hostId, pending)
    try { return await pending } finally { this.connecting.delete(hostId) }
  }
  async updateRuntime(hostId: string, stopProcesses = false) {
    if (this.connecting.has(hostId)) throw new Error("Wait for the current device check or update to finish.")
    this.connection(hostId)
    return this.connect(hostId, false, stopProcesses)
  }
  async updateCodex(hostId: string, stopRuns?: () => Promise<void>) {
    if (this.hosts.host(hostId).transport === 'lan') throw new Error(LAN_UPDATE_MESSAGE)
    if (this.connecting.has(hostId)) throw new Error("Wait for the device connection to finish")
    if (this.connection(hostId).catalog?.detection?.codexUpdate !== CODEX_VERSION) throw new Error("Check the device for an available Codex update")
    const work = async () => {
      if (stopRuns) {
        const health = await this.call<DeviceHealth>(hostId, '/device/health')
        if (health.active && health.canStopForUpdate === false) throw new Error(health.blockers?.join(" ") || "Resolve pending device work before updating.")
        await stopRuns()
      }
      await this.hosts.update(hostId, CODEX_VERSION, async binary => {
        try { await this.install(hostId, binary, CODEX_VERSION, false, Boolean(stopRuns)) }
        catch (error) {
          // If replacement began, restore the previous service configuration.
          await this.install(hostId).catch(() => {})
          throw error
        }
      })
      return this.catalog()
    }
    const pending = work()
    this.connecting.set(hostId, pending)
    try { return await pending } finally { this.connecting.delete(hostId) }
  }
  private async recordHealth(hostId: string, health: DeviceHealth, binary?: string) {
    const host = this.hosts.host(hostId)
    const bundle = this.bundle ??= packageDevice()
    let openTerminals = health.openTerminals
    // Older runtimes report only a terminal count.
    if (!openTerminals && host.transport !== 'lan' && health.release && /^[a-f0-9]{64}$/.test(health.release) && health.blockers?.some(isTerminalUpdateBlocker)) {
      const root = `"$HOME"/${quote(`.helios/devices/${this.store.hubId}`)}`
      const script = ['hub/terminal_processes.py', 'hub/stop_device_terminals.py'].map(path => bundle.files[path]).join('\n')
      const command = `python3 -c ${quote(script)} ${root}/releases/${health.release} ${root}/data --list`
      try {
        const ssh = this.hosts.ssh(host)
        const { stdout } = await promisify(execFile)('ssh', [...ssh.args, command], { env: ssh.env, timeout: 8000, maxBuffer: 65_536 })
        openTerminals = (JSON.parse(stdout) as OpenDeviceTerminal[]).filter(terminal => typeof terminal.directory === 'string')
      } catch { /* Keep the device's blocker if its terminal paths are unavailable. */ }
    }
    const device = this.connection(hostId)
    const version = health.catalogVersion ?? device.catalog?.version
    const runtimeUpdate = version !== undefined && version > CATALOG_VERSION ? 'newer'
      : version !== CATALOG_VERSION || health.release !== bundle.release || health.codex !== (binary ?? host.deviceCodex ?? host.codex ?? '') ? 'available' : 'current'
    const updateBlockers = health.active ? health.blockers?.length ? health.blockers
      : ['Close open terminals and finish or reconcile work on this computer.'] : undefined
    this.save({ ...device, platform: health.platform ?? device.platform, runtimeUpdate, updateBlockers, openTerminals, canStopForUpdate: health.canStopForUpdate })
    return runtimeUpdate
  }
  private async install(hostId: string, binary?: string, expectedVersion?: string, detectOnly = false, stopProcesses = false) {
    const host = this.hosts.host(hostId)
    if (host.transport === 'lan') return this.detectLan(hostId, detectOnly)
    const old = this.connections().find(device => device.hostId === hostId)
    if (!detectOnly && (old?.catalog?.version ?? 0) > CATALOG_VERSION) throw new Error('Update the desktop build to match the newer device runtime.')
    const { files, release } = this.bundle ??= packageDevice()
    const ssh = this.hosts.ssh(host)
    const command = remoteRuntime(host.node, ['--input-type=module', '-e', readFileSync(new URL('./deviceInstall.mjs', import.meta.url), 'utf8')])
    const output = await new Promise<string>((resolve, reject) => {
      const child = spawn('ssh', [...ssh.args, command], { env: ssh.env, stdio: ['pipe', 'pipe', 'pipe'] })
      let stdout = '', stderr = ''
      const timer = setTimeout(() => { child.kill(); reject(new Error('Device setup timed out; reconnect to check its existing service')) }, 60_000)
      child.stdout.on('data', b => { stdout += b; if (stdout.length > 65_536) child.kill() })
      child.stderr.on('data', b => { stderr = (stderr + b).slice(-2000) })
      child.stdin.on('error', () => {})
      child.on('error', e => { clearTimeout(timer); reject(e) })
      child.on('exit', code => { clearTimeout(timer); code === 0 ? resolve(stdout) : reject(new Error(stderr || 'SSH device setup failed')) })
      child.stdin.end(JSON.stringify({ coordinatorId: this.store.hubId, release, files, detectOnly, stopProcesses, deviceId: old?.deviceId, catalogVersion: CATALOG_VERSION, codex: binary ?? host.deviceCodex ?? host.codex }))
    })
    const result = JSON.parse(output) as { deviceId: string; protocol: number; port: number; token: string; health: DeviceHealth }
    if (result.protocol !== DEVICE_PROTOCOL || !Number.isInteger(result.port) || result.port < 1 || result.port > 65535 || typeof result.token !== 'string' || result.token.length < 32 || typeof result.deviceId !== 'string') throw new Error('Incompatible device runtime')
    if (old && old.deviceId !== result.deviceId) throw new Error('Device identity changed; its original sessions must be recovered before reconnecting')
    this.save({ ...old, hostId, deviceId: result.deviceId, port: result.port, token: result.token, status: 'connected', accounts: old?.accounts ?? [] })
    const catalog = await this.refresh(hostId)
    const releaseStatus = await this.recordHealth(hostId, result.health, binary)
    if (!detectOnly && releaseStatus !== 'current') throw new Error('The device started a different runtime than this hub expected. Check for updates again.')
    if (expectedVersion && catalog.detection?.codexVersion !== expectedVersion) throw new Error("The device could not start with the updated Codex executable")
    return this.catalog()
  }
  // LAN devices have no SSH installer, so connecting only reads the running runtime. Installing waits for the device's own installer.
  private async detectLan(hostId: string, detectOnly: boolean) {
    if (!detectOnly) throw new Error(LAN_UPDATE_MESSAGE)
    await this.recordHealth(hostId, await this.call<DeviceHealth>(hostId, '/device/health'))
    await this.refresh(hostId)
    return this.catalog()
  }
  /** Pairs a LAN computer from the link its device shows. The link's fingerprint must match before the code is sent. */
  async pair(name: unknown, link: unknown) {
    if (typeof name !== 'string' || !name.trim() || name.length > 80) throw new Error('Enter a name for this computer')
    const { address, port, fingerprint, code } = parsePairingLink(String(link))
    if (this.hosts.hosts().some(host => host.transport === 'lan' && host.target === address && host.port === port)) throw new Error('This computer is already paired.')
    const certificate = await probeLanCertificate(address, port, fingerprint)
    const pin: LanPin = { address, port, fingerprint, certificate }
    const reply = await lanRequest(pin, '/device/pair', { body: { code }, timeout: 15_000 })
    const body = reply.data as { error?: string; deviceId?: unknown; protocol?: unknown; token?: unknown } | null
    if (reply.status !== 200 || !body) throw new Error(body?.error ?? 'The Windows PC rejected the pairing code.')
    if (body.protocol !== DEVICE_PROTOCOL || typeof body.deviceId !== 'string' || body.deviceId !== reply.deviceId || typeof body.token !== 'string' || body.token.length < 32) throw new Error('Incompatible device runtime')
    const hostId = randomUUID()
    const host: Host = { id: hostId, name: name.trim(), target: address, node: '', codex: '', transport: 'lan', port, fingerprint, certificate, status: 'connected' }
    this.hosts.savePaired(host)
    this.save({ hostId, deviceId: body.deviceId, port, token: body.token, status: 'connected', accounts: [] })
    // The pairing is kept even if the first read fails; the host and device rows then show the error and Check connection retries it.
    await this.recordHealth(hostId, await this.call<DeviceHealth>(hostId, '/device/health')).catch(() => { /* The read below reports the failure. */ })
    await this.refresh(hostId).catch(error => {
      const message = error instanceof Error ? error.message : String(error)
      this.failures.set(hostId, message)
      this.hosts.savePaired({ ...host, status: 'unavailable', error: message })
    })
    return this.catalog()
  }
  /** Forgets a LAN computer's pairing. Its token is revoked when the device answers; an offline device keeps accepting the token until its pairing is reset. */
  async forgetLan(hostId: string) {
    if (this.hosts.host(hostId).transport !== 'lan') throw new Error('Only LAN computers are forgotten here')
    const blocker = this.hosts.removalBlocker(hostId)
    if (blocker) throw new Error(blocker)
    if (this.connections().some(device => device.hostId === hostId)) await this.call(hostId, '/device/revoke', {}, 8_000).catch(() => { /* Unreachable: the local pairing is removed anyway. */ })
    this.store.db.prepare('DELETE FROM devices WHERE host_id=?').run(hostId)
    this.failures.delete(hostId)
  }
  async refresh(hostId: string) {
    const catalog = await this.call<Catalog>(hostId, '/catalog')
    const host = this.hosts.host(hostId)
    const qualify = (a: Catalog['accounts'][number]) => ({ ...a, id: deviceAccount(hostId, a.id), hostId, hostName: host.name })
    const qualified = { ...catalog, accounts: catalog.accounts.map(qualify), removedAccounts: catalog.removedAccounts?.map(qualify), models: catalog.models.map(m => ({ ...m, id: deviceAccount(hostId, m.id.split('/')[0]) + m.id.slice(m.id.indexOf('/')), provider: `${host.name} · ${m.provider}` })) }
    this.save({ ...this.connection(hostId), status: 'connected', error: undefined, kind: catalog.deviceKind, detection: catalog.detection, accounts: qualified.accounts, catalog: qualified })
    return qualified
  }
  accounts() { return this.connections().flatMap(d => d.accounts.map(a => ({ ...a, ...(d.status === 'unavailable' ? { error: `${this.hosts.host(d.hostId).name} unavailable` } : {}) }))) }
  async catalogs() {
    await Promise.allSettled(this.connections().filter(d => !this.connecting.has(d.hostId)).map(d => this.refresh(d.hostId)))
    return this.connections().map(d => ({ accounts: this.accounts().filter(a => accountDevice(a.id)?.hostId === d.hostId), models: d.status === 'connected' ? d.catalog?.models ?? [] : [], removedAccounts: d.catalog?.removedAccounts ?? [] }))
  }
  location(threadId: string, hostId: string, folder?: string) {
    if (this.connection(hostId).status !== "connected") throw new Error("This computer is unavailable. Reconnect it in Devices.")
    return { hostId, directory: this.store.threadFolder(threadId, hostId, folder) }
  }
  async projectFolder(hostId: string, directory: string, command: 'verify' | 'listFolders') {
    const host = this.hosts.host(hostId)
    if (this.connection(host.id).status !== 'connected') throw new Error('This computer is unavailable. Reconnect it in Devices.')
    return this.call(hostId, '/device/workspace', { command, directory })
  }
  async bind(projectId: string, hostId: string, directory: string) {
    this.connection(hostId)
    if (!isAbsoluteDevicePath(directory, this.platformOf(hostId)) || !this.store.db.prepare('SELECT 1 FROM projects WHERE id=?').get(projectId)) throw new Error('Select a project and an absolute path on the device')
    const checked = await this.call<{ directory: string }>(hostId, '/device/workspace', { command: 'verify', directory })
    this.hosts.linkWorkspace(projectId, hostId, checked.directory)
    return this.catalog()
  }
}
