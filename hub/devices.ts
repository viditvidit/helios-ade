import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import type { Store } from './store.ts'
import { runtimeSshError } from '../src/shared/hosts.ts'
import type { Hosts } from './hosts.ts'
import { hubServiceFiles } from './remotePackage.ts'
import { WorktreePreparationRejected } from './gitWorktree.ts'
import { quote, remoteRuntime } from './remoteRuntime.ts'
import { DEVICE_PROTOCOL, accountDevice, deviceAccount, isTerminalUpdateBlocker } from '../src/shared/devices.ts'
import type { DeviceCatalog, DeviceConnection, DeviceHealth, OpenDeviceTerminal } from '../src/shared/devices.ts'
import {
  DEVICE_HEALTH_POLL_MS,
  evaluateDeviceHealth,
  recordDeviceReading,
  type DeviceHealthTracker,
  type DeviceResources,
} from '../src/shared/deviceWarnings.ts'
import { CodexUpdates } from './codexUpdates.ts'
import type { Catalog } from '../src/shared/runtime.ts'
import { CATALOG_VERSION } from '../src/shared/runtime.ts'

// Matches sha256(JSON.stringify(files)) without materializing one multi-megabyte JSON string.
function hashServiceFiles(files: Record<string, string>) {
  const hash = createHash('sha256')
  hash.update('{')
  let first = true
  for (const [path, content] of Object.entries(files)) {
    if (!first) hash.update(',')
    first = false
    hash.update(JSON.stringify(path))
    hash.update(':')
    hash.update(JSON.stringify(content))
  }
  hash.update('}')
  return hash.digest('hex')
}

export class DeviceRequestRejected extends Error {}

export class Devices {
  private store: Store
  private hosts: Hosts
  private codex = new CodexUpdates()
  private failures = new Map<string, string>()
  private connecting = new Map<string, Promise<DeviceCatalog>>()
  private healthTrackers = new Map<string, DeviceHealthTracker>()
  private healthTimer?: ReturnType<typeof setInterval>
  private pollingHealth = false
  private nextProbe = new Map<string, number>()
  private release?: string
  resolveRunThread?: (runId: string) => string | undefined
  constructor(store: Store, hosts: Hosts) {
    this.store = store; this.hosts = hosts
    store.db.exec('CREATE TABLE IF NOT EXISTS devices(host_id TEXT PRIMARY KEY,data TEXT NOT NULL)')
  }
  private connections(): DeviceConnection[] { return this.store.db.prepare('SELECT data FROM devices').all().map(r => JSON.parse(String(r.data))) }
  private save(device: DeviceConnection) { this.store.db.prepare('INSERT INTO devices VALUES (?,?) ON CONFLICT(host_id) DO UPDATE SET data=excluded.data').run(device.hostId, JSON.stringify(device)) }
  catalog(): DeviceCatalog {
    const now = Date.now()
    const devices = this.connections().map(({ token: _token, port: _port, catalog, ...device }) => {
      const version = catalog?.version
      const runtimeUpdate = version === undefined || version === CATALOG_VERSION ? device.runtimeUpdate
        : version > CATALOG_VERSION ? 'newer' as const : 'available' as const
      const detection = device.detection && { ...device.detection, codexUpdate: this.codex.available(device.detection.codexVersion) }
      const health = evaluateDeviceHealth(this.healthTrackers.get(device.hostId), now)
      return { ...device, detection, catalogVersion: version, runtimeUpdate, health }
    })
    const checks: NonNullable<DeviceCatalog['checks']> = []
    for (const host of this.hosts.hosts()) {
      if (this.connecting.has(host.id)) checks.push({ hostId: host.id, state: 'checking' })
      else if (this.failures.has(host.id)) checks.push({ hostId: host.id, state: 'failed', error: this.failures.get(host.id) })
    }
    const workspaces = this.store.db.prepare('SELECT project_id AS projectId,host_id AS hostId,directory FROM device_workspaces').all() as DeviceCatalog['workspaces']
    return { expectedCatalogVersion: CATALOG_VERSION, checks, devices, workspaces, localCodex: this.codex.local, codexCheckError: this.codex.error }
  }
  async checkUpdates() {
    await Promise.all([this.check(), this.codex.check()])
    return this.catalog()
  }
  private registeredDirectories(hostId: string): string[] {
    const dirs = new Set<string>()
    for (const row of this.store.db.prepare("SELECT host_id,directory,folders FROM projects WHERE COALESCE(registration,'added')='added'").all()) {
      if (row.host_id === hostId && typeof row.directory === 'string') dirs.add(row.directory)
      for (const folder of JSON.parse(String(row.folders ?? '[]')) as { hostId?: string; directory?: string }[]) {
        if (folder.hostId === hostId && typeof folder.directory === 'string') dirs.add(folder.directory)
      }
    }
    for (const row of this.store.db.prepare('SELECT directory FROM device_workspaces WHERE host_id=?').all(hostId)) {
      if (typeof row.directory === 'string') dirs.add(row.directory)
    }
    return [...dirs].slice(0, 64)
  }
  private healthPath(hostId: string) {
    let path = "/device/health?resources=1"
    for (const directory of this.registeredDirectories(hostId)) {
      const query = new URLSearchParams({ path: directory }).toString()
      if (path.length + query.length > 8192) continue
      path += "&" + query
    }
    return path
  }
  health() {
    const now = Date.now()
    return Object.fromEntries([...this.healthTrackers].map(([id, tracker]) => [id, evaluateDeviceHealth(tracker, now)]))
  }
  private enrichResources({ resources, openTerminals }: DeviceHealth): DeviceResources | undefined {
    if (!resources) return undefined
    if (!resources.processes?.length) return resources
    return {
      ...resources,
      processes: resources.processes.map(item => item.kind === 'run'
        ? { ...item, threadId: item.threadId ?? this.resolveRunThread?.(item.id) }
        : { ...item, owner: openTerminals?.find(shell => shell.sessionId === item.id && shell.directory === item.directory)?.owner }),
    }
  }
  /** Background health check that never marks a device unavailable, so warnings cannot block work. */
  private async probeHealth(hostId: string) {
    const device = this.findConnection(hostId)
    if (!device || device.status !== 'connected') return
    const port = await this.hosts.tunnel(hostId, device.port)
    const response = await fetch(`http://127.0.0.1:${port}${this.healthPath(hostId)}`, {
      headers: { Authorization: `Bearer ${device.token}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok || response.headers.get('X-Helios-Device') !== device.deviceId) throw new Error('Device health unavailable')
    const health = await response.json() as DeviceHealth
    const receivedAt = Date.now()
    this.healthTrackers.set(hostId, recordDeviceReading(this.healthTrackers.get(hostId), this.enrichResources(health), receivedAt))
  }
  /** Reads device health while `wanted`, since only an open desktop shows it. */
  startHealthPolling(wanted: () => boolean) {
    if (this.healthTimer) return
    this.healthTimer = setInterval(() => { if (wanted()) void this.pollHealth() }, DEVICE_HEALTH_POLL_MS)
    this.healthTimer.unref()
  }
  async pollHealth() {
    if (this.pollingHealth) return
    this.pollingHealth = true
    try {
      const known = new Set(this.hosts.hosts().filter(host => !host.attention).map(host => host.id))
      const targets = this.connections().filter(device => device.status === 'connected' && known.has(device.hostId) && !this.connecting.has(device.hostId))
      await Promise.all(targets.map(async ({ hostId }) => {
        if (Date.now() < (this.nextProbe.get(hostId) ?? 0)) return
        try { await this.probeHealth(hostId); this.nextProbe.delete(hostId) }
        catch { this.nextProbe.set(hostId, Date.now() + 2 * DEVICE_HEALTH_POLL_MS) }
      }))
    } finally { this.pollingHealth = false }
  }
  stopHealthPolling() {
    clearInterval(this.healthTimer)
    this.healthTimer = undefined
  }
  async check(hostId?: string) {
    const known = new Set(this.hosts.hosts().map(host => host.id))
    // Let an in-flight handshake or update settle so callers act on the device's real state.
    await Promise.allSettled([...this.connecting].filter(([id]) => !hostId || id === hostId).map(([, pending]) => pending))
    await Promise.allSettled(this.connections().filter(device => (!hostId || device.hostId === hostId) && known.has(device.hostId) && !this.connecting.has(device.hostId))
      .map(async device => {
        try {
          const health = await this.call<DeviceHealth>(device.hostId, this.healthPath(device.hostId))
          await this.recordHealth(device.hostId, health)
          this.failures.delete(device.hostId)
        } catch (error) {
          this.failures.set(device.hostId, error instanceof Error ? error.message : String(error))
        }
      }))
    return this.catalog()
  }
  findConnection(id: string): DeviceConnection | undefined {
    const row = this.store.db.prepare("SELECT data FROM devices WHERE host_id=?").get(id)
    if (row) return JSON.parse(String(row.data))
  }
  connection(id: string) { const device = this.findConnection(id); if (!device) throw new Error('Connect this device’s agents in Settings → Devices'); return device }
  async socket(hostId: string) {
    const device = this.connection(hostId)
    const port = await this.hosts.tunnel(hostId, device.port)
    return { socket: new WebSocket(`ws://127.0.0.1:${port}/ws`), token: device.token, deviceId: device.deviceId }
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
  async call<T>(hostId: string, path: string, input?: unknown, timeout = 65_000): Promise<T> {
    const device = this.connection(hostId)
    let responded = false
    try {
      const port = await this.hosts.tunnel(hostId, device.port)
      const binary = input instanceof Blob
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method: input === undefined ? 'GET' : 'POST',
        headers: { Authorization: `Bearer ${device.token}`, 'Content-Type': binary ? 'application/octet-stream' : 'application/json' },
        body: binary ? input : JSON.stringify(input), signal: AbortSignal.timeout(timeout),
      })
        .catch(cause => { throw new Error(runtimeSshError, { cause }) })
      if (response.headers.get('X-Helios-Device') !== device.deviceId) throw new Error('Device identity changed; restore its original data before continuing')
      const data = await response.json() as T & { error?: string; code?: string }
      responded = true
      if (!response.ok && data.code === 'worktree_preparation_rejected') throw new WorktreePreparationRejected(data.error)
      if (!response.ok) throw new DeviceRequestRejected(data.error ?? 'Device request failed')
      if (device.status !== "connected") this.save({ ...this.connection(hostId), status: "connected", error: undefined })
      return data
    } catch (error) {
      if (!responded) this.save({ ...this.connection(hostId), status: 'unavailable', error: error instanceof Error ? error.message : String(error) })
      throw error
    }
  }
  /** Streams a saved artifact, so a large file is never held in memory or encoded as JSON. */
  artifact(hostId: string, hash: string) { return this.download(hostId, `/artifacts/${hash}`) }
  async download(hostId: string, path: string) {
    const device = this.connection(hostId)
    const port = await this.hosts.tunnel(hostId, device.port)
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { Authorization: `Bearer ${device.token}` }, signal: AbortSignal.timeout(600_000) })
    if (response.headers.get('X-Helios-Device') !== device.deviceId) throw new Error('Device identity changed; restore its original data before continuing')
    if (!response.ok || !response.body) throw new Error('The device could not supply the file.')
    return response.body
  }
  discover(hostId: string) {
    void this.connect(hostId, true).catch(() => { /* The catalog exposes the failure for retry. */ })
  }
  async connect(hostId: string, detectOnly = false, stopProcesses = false): Promise<DeviceCatalog> {
    const old = this.connecting.get(hostId); if (old) return old
    this.failures.delete(hostId)
    const pending = this.install(hostId, undefined, undefined, detectOnly, stopProcesses).catch(error => {
      const message = error instanceof Error ? error.message : String(error)
      this.hosts.flag(hostId, message)
      this.failures.set(hostId, message); throw error
    }); this.connecting.set(hostId, pending)
    try { return await pending } finally { this.connecting.delete(hostId) }
  }
  async updateRuntime(hostId: string, stopProcesses = false) {
    if (this.connecting.has(hostId)) throw new Error("Wait for the current device check or update to finish.")
    this.connection(hostId)
    return this.connect(hostId, false, stopProcesses)
  }
  async updateCodex(hostId: string, version: string, stopRuns?: () => Promise<void>) {
    if (hostId === 'local') return this.codex.installLocal(version)
    if (this.connecting.has(hostId)) throw new Error("Wait for the device connection to finish")
    const detection = this.connection(hostId).catalog?.detection
    if (!detection || !version || version !== this.codex.available(detection.codexVersion)) throw new Error("Check the device for an available Codex update")
    const work = async () => {
      if (stopRuns) {
        const health = await this.call<DeviceHealth>(hostId, '/device/health')
        if (health.active && health.canStopForUpdate === false) throw new Error(health.blockers?.join(" ") || "Resolve pending device work before updating.")
        await stopRuns()
      }
      await this.hosts.update(hostId, version, async binary => {
        try { await this.install(hostId, binary, version, false, Boolean(stopRuns)) }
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
    const release = this.release ??= hashServiceFiles(hubServiceFiles())
    let openTerminals = health.openTerminals
    // Older runtimes report only a terminal count.
    if (!openTerminals && health.release && /^[a-f0-9]{64}$/.test(health.release) && health.blockers?.some(isTerminalUpdateBlocker)) {
      const root = `"$HOME"/${quote(`.helios/devices/${this.store.hubId}`)}`
      const script = ['./terminal_processes.py', './stop_device_terminals.py'].map(path => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n')
      const command = `python3 -c ${quote(script)} ${root}/releases/${health.release} ${root}/data --list`
      try {
        const ssh = this.hosts.ssh(host)
        const { stdout } = await promisify(execFile)('ssh', [...ssh.args, command], { env: ssh.env, timeout: 8000, maxBuffer: 65_536 })
        openTerminals = (JSON.parse(stdout) as OpenDeviceTerminal[]).filter(terminal => typeof terminal.directory === 'string')
      } catch { /* Keep the device's blocker if its terminal paths are unavailable. */ }
    }
    const device = this.connection(hostId)
    this.nextProbe.delete(hostId)
    const version = health.catalogVersion ?? device.catalog?.version
    const runtimeUpdate = version !== undefined && version > CATALOG_VERSION ? 'newer'
      : version !== CATALOG_VERSION || health.release !== release || health.codex !== (binary ?? host.deviceCodex ?? host.codex ?? '') ? 'available' : 'current'
    const updateBlockers = health.active ? health.blockers?.length ? health.blockers
      : ['Close open terminals and finish or reconcile work on this computer.'] : undefined
    this.healthTrackers.set(hostId, recordDeviceReading(this.healthTrackers.get(hostId), this.enrichResources(health), Date.now()))
    this.save({ ...device, runtimeUpdate, updateBlockers, openTerminals, deviceQueue: health.deviceQueue === true, autoStart: health.autoStart === true, canStopForUpdate: health.canStopForUpdate })
    return runtimeUpdate
  }
  private async install(hostId: string, binary?: string, expectedVersion?: string, detectOnly = false, stopProcesses = false) {
    const host = this.hosts.host(hostId)
    const old = this.findConnection(hostId)
    if (!detectOnly && (old?.catalog?.version ?? 0) > CATALOG_VERSION) throw new Error('Update the desktop build to match the newer device runtime.')
    const files = hubServiceFiles()
    const release = this.release = hashServiceFiles(files)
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
      child.once('close', code => { clearTimeout(timer); code === 0 ? resolve(stdout) : reject(new Error(stderr || 'SSH device setup failed')) })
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
  async refresh(hostId: string, options?: { refresh?: boolean; accountId?: string }) {
    const query = new URLSearchParams()
    if (options?.refresh) query.set("refresh", "1")
    if (options?.accountId) query.set("accountId", options.accountId)
    const path = query.size ? `/catalog?${query}` : "/catalog"
    const catalog = await this.call<Catalog>(hostId, path)
    const host = this.hosts.host(hostId)
    const qualify = (a: Catalog['accounts'][number]) => ({ ...a, id: deviceAccount(hostId, a.id), hostId, hostName: host.name })
    const qualified = { ...catalog, accounts: catalog.accounts.map(qualify), removedAccounts: catalog.removedAccounts?.map(qualify), models: catalog.models.map(m => ({ ...m, id: deviceAccount(hostId, m.id.split('/')[0]) + m.id.slice(m.id.indexOf('/')), provider: `${host.name} · ${m.provider}` })) }
    this.save({ ...this.connection(hostId), status: 'connected', error: undefined, kind: catalog.deviceKind, detection: catalog.detection, accounts: qualified.accounts, catalog: qualified })
    return qualified
  }
  accounts() { return this.connections().flatMap(d => d.accounts.map(a => ({ ...a, ...(d.status === 'unavailable' ? { error: `${this.hosts.host(d.hostId).name} unavailable` } : {}) }))) }
  async catalogs(options?: { refresh?: boolean; hostId?: string; accountId?: string }) {
    await Promise.allSettled(this.connections().filter(d => !this.connecting.has(d.hostId)).map(d => {
      const targetHost = options?.hostId ? options.hostId === d.hostId : Boolean(options?.refresh)
      return this.refresh(d.hostId, targetHost ? { refresh: true, accountId: options?.accountId } : undefined)
    }))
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
}
