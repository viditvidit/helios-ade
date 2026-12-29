// Installed over SSH. Only Helios code and a pairing token cross the connection.
import { mkdir, readFile, writeFile, rename, open, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
const input = JSON.parse(Buffer.concat(chunks).toString())
if (!/^[\w-]+$/.test(input.coordinatorId) || !/^[a-f0-9]{64}$/.test(input.release)) throw new Error('Invalid device package')
const root = join(homedir(), '.helios', 'devices', input.coordinatorId)
await mkdir(root, { recursive: true, mode: 0o700 })
// One service per pairing. The token stays in the private connection file.
const unit = 'helios-device-' + input.coordinatorId + '.service'
const unitFile = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'systemd', 'user', unit)
const uid = String(process.getuid())
const userCommand = (command, ...args) => execFileSync(command, args, {
  encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || '/run/user/' + uid },
}).trim()
const systemctl = (...args) => userCommand('systemctl', '--user', '--no-ask-password', ...args)
function hasUserManager() {
  try { systemctl('show', '--property=Version'); return true } catch { return false }
}
function bootAvailable() {
  try {
    const linger = () => userCommand('loginctl', 'show-user', uid, '--property=Linger', '--value') === 'yes'
    if (!linger()) userCommand('loginctl', '--no-ask-password', 'enable-linger', uid)
    return linger()
  } catch { return false }
}
async function installService(release) {
  const quote = value => JSON.stringify(value).replaceAll('%', '%%')
  const args = [process.execPath, join(release, 'hub/server.js'), '--data-dir', join(root, 'data')]
  const env = {
    PATH: process.env.PATH, HELIOS_DEVICE: '1', HELIOS_DEVICE_SYSTEMD: '1', HELIOS_DEVICE_RELEASE: input.release,
    HELIOS_DEVICE_CONNECTION: join(root, 'connection.json'), HELIOS_CODEX_BIN: input.codex || '',
  }
  // Proxy URLs can contain credentials. Keep them out of the unit and its public properties.
  const envFile = join(root, 'service.env')
  const settings = Object.entries(process.env)
    .filter(([key, value]) => /^(?:HTTPS?_PROXY|NO_PROXY|https?_proxy|no_proxy|NODE_EXTRA_CA_CERTS|LANG|LC_[A-Z_]+)$/.test(key) && !/[\r\n]/.test(value))
    .map(([key, value]) => key + '=' + JSON.stringify(value))
  await writeFile(envFile + '.next', settings.join('\n') + '\n', { mode: 0o600 })
  await rename(envFile + '.next', envFile)
  const service = [
    '[Unit]', 'Description=Helios device runtime', '[Service]', 'Type=simple', 'OOMPolicy=continue', 'EnvironmentFile=' + envFile.replaceAll('%', '%%'),
    ...Object.entries(env).map(([key, value]) => 'Environment=' + quote(key + '=' + value)),
    'UnsetEnvironment=HELIOS_SSH_PASSWORD OPENAI_API_KEY CODEX_API_KEY CODEX_ACCESS_TOKEN',
    'ExecStart=' + args.map(value => quote(value).replaceAll('$', () => '$$')).join(' '), 'Restart=on-failure', 'RestartSec=5',
    '[Install]', 'WantedBy=default.target', '',
  ].join('\n')
  await mkdir(dirname(unitFile), { recursive: true })
  await writeFile(unitFile + '.next', service, { mode: 0o600 })
  await rename(unitFile + '.next', unitFile)
  systemctl('daemon-reload')
  systemctl('enable', unit)
  systemctl('start', unit)
}
const lock = join(root, 'install.lock')
await mkdir(lock).catch(() => { throw new Error('Device setup is already running. If interrupted, inspect the retained install.lock before removing it.') })
try {
  if (createHash('sha256').update(JSON.stringify(input.files)).digest('hex') !== input.release) throw new Error('Device package hash mismatch')
  const validPath = /^(?:package\.json|(?:hub|src\/shared)\/[\w.-]+|node_modules\/diff\/(?:package\.json|LICENSE|libesm\/(?:[\w-]+\/)*[\w-]+\.js)|node_modules\/@tanstack\/markdown\/(?:package\.json|README\.md|dist\/(?:[\w-]+\/)*[\w-]+\.js)|node_modules\/@cursor\/sdk\/(?:package\.json|LICENSE\.md|dist\/esm\/[\w-]+\.js(?:\.LICENSE\.txt)?)|node_modules\/zod\/(?:[\w-]+\/)*(?:[\w-]+\.js|package\.json|LICENSE))$/
  for (const path of Object.keys(input.files)) {
    if (!validPath.test(path) || path.endsWith('/.') || path.endsWith('/..')) throw new Error('Invalid package path')
  }
  let config
  try { config = JSON.parse(await readFile(join(root, 'connection.json'), 'utf8')) } catch (e) { if (e.code !== 'ENOENT') throw e }
  const request = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${config.port}${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(path === '/stop' ? 10000 : 2000) })
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Device service is unavailable')
    return response.json()
  }
  let health
  const readHealth = async () => {
    try { return await request('/device/health') }
    catch (error) {
      if (error.cause?.code === 'ECONNREFUSED') return undefined
      throw new Error('Could not verify the existing device runtime. Check its connection before updating.', { cause: error })
    }
  }
  if (config?.port) health = await readHealth()
  if (health && (typeof health.active !== 'boolean' || !health.deviceId || health.protocol !== 1)) throw new Error('Could not verify that the device runtime is safe to update.')
  if (health && input.deviceId && health.deviceId !== input.deviceId) throw new Error('The device identity changed. Recover the original device before updating.')
  const replace = health && (health.release !== input.release || health.codex !== (input.codex || ""))
  const installed = await readFile(unitFile, 'utf8').then(() => true, error => {
    if (error.code !== 'ENOENT') throw error
    return false
  })
  const manager = (!health || !input.detectOnly) && hasUserManager()
  let managed = manager && bootAvailable()
  const migrate = health && !health.autoStart && managed && !replace && !health.active
  if (health && ((!input.detectOnly && replace) || migrate)) {
    if (health.autoStart || (installed && manager)) systemctl('show', unit, '--property=ActiveState')
    if (health.catalogVersion > input.catalogVersion) throw new Error('This computer runs a newer Helios runtime. Update the desktop build first.')
    if (health.active && input.stopProcesses === true) {
      if (health.canStopForUpdate === false) throw new Error(health.blockers?.join(' ') || 'Resolve pending device work before updating.')
      if (!input.deviceId || !/^[a-f0-9]{64}$/.test(health.release)) throw new Error('Verify the device identity and release before stopping processes.')
      const { runs } = await request('/runtime')
      if (runs.some(run => run.state === 'uncertain')) throw new Error('Reconcile uncertain agent runs before updating this device.')
      for (const run of runs.filter(run => run.state === 'running' || run.state === 'starting')) {
        await request('/stop', { threadId: run.threadId, runId: run.id })
      }
      const stopTerminals = ['hub/terminal_processes.py', 'hub/stop_device_terminals.py'].map(path => input.files[path]).join('\n')
      try {
        execFileSync('python3', ['-c', stopTerminals, join(root, 'releases', health.release), join(root, 'data')], { timeout: 15000, stdio: ['ignore', 'ignore', 'pipe'] })
      } catch (error) {
        const detail = error.stderr?.toString().trim().split('\n').at(-1) || 'Check the device connection.'
        throw new Error('Could not stop Helios terminals. ' + detail)
      }
      for (let n = 0; n < 20 && health.active; n++) {
        await new Promise(resolve => setTimeout(resolve, 250))
        health = await request('/device/health')
        if (health.deviceId !== input.deviceId || typeof health.active !== 'boolean') throw new Error('Could not verify this device after stopping work.')
      }
    }
    if (health.active) throw new Error(health.blockers?.length ? 'Update paused. ' + health.blockers.join(' ') : 'Update paused. Finish open terminals, sign-ins, or active work and reconcile uncertain operations on this computer.')
    // Clean exit suppresses Restart=on-failure and rechecks all blockers at the last moment.
    const stoppingUnit = health.autoStart
    await request('/device/shutdown', {})
    for (let n = 0; n < 100; n++) {
      await new Promise(r => setTimeout(r, 100))
      try { health = await readHealth() } catch { continue }
      if (!health && (!stoppingUnit || systemctl('show', unit, '--property=ActiveState', '--value') === 'inactive')) break
    }
    if (health) throw new Error('Previous device runtime has not stopped')
  }
  if (!health) {
    // Without a user bus, a leftover unit file cannot tell us whether a service is running.
    // The runtime still requires exclusive ownership of the device database.
    if (installed && manager) {
      // Never kill a service that came back during recovery without checking its work.
      const state = systemctl('show', unit, '--property=ActiveState', '--value')
      if (!['inactive', 'failed', 'deactivating'].includes(state)) throw new Error('The device service is starting or still active. Check the connection again.')
      systemctl('stop', unit)
      if (!managed) systemctl('disable', unit)
    }
    const release = join(root, 'releases', input.release)
    for (const [path, content] of Object.entries(input.files)) {
      const file = join(release, path)
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      await writeFile(file, content, { mode: 0o600 })
    }
    config ??= { token: randomBytes(32).toString('hex'), port: 0 }
    const temporary = join(root, 'connection.next')
    await writeFile(temporary, JSON.stringify(config), { mode: 0o600 }); await rename(temporary, join(root, 'connection.json'))
    let child
    async function startDetached() {
      const log = await open(join(root, 'runtime.log'), 'a', 0o600)
      const env = { ...process.env, HELIOS_DEVICE_SYSTEMD: '0', HELIOS_DEVICE: '1', HELIOS_DEVICE_RELEASE: input.release, HELIOS_HUB_TOKEN: config.token, HELIOS_HUB_PORT: String(config.port), HELIOS_DEVICE_CONNECTION: join(root, 'connection.json') }
      for (const key of ['HELIOS_SSH_PASSWORD', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']) delete env[key]
      if (input.codex) env.HELIOS_CODEX_BIN = input.codex
      child = spawn(process.execPath, [join(release, 'hub/server.js'), '--data-dir', join(root, 'data')], { detached: true, stdio: ['ignore', log.fd, log.fd], env })
      child.unref(); await log.close()
    }
    // An unsuccessful start can still leave a live unit. Never start a second runtime alongside it.
    async function fallback() {
      const state = systemctl('show', unit, '--property=ActiveState', '--value')
      if (state !== 'inactive' && state !== 'failed') return false
      systemctl('disable', '--now', unit)
      managed = false
      await startDetached()
      return true
    }
    if (managed) {
      try { await installService(release) }
      catch (error) { if (!await fallback()) throw error }
    } else await startDetached()
    for (let n = 0; n < 450; n++) {
      await new Promise(r => setTimeout(r, 100))
      if (managed && n > 0 && n % 50 === 0) await fallback()
      if (child && (child.exitCode !== null || child.signalCode !== null)) break
      config = JSON.parse(await readFile(join(root, 'connection.json'), 'utf8'))
      if (!config.port) continue
      try { health = await request('/device/health'); break } catch {}
    }
    if (!health) throw new Error(`Device runtime did not become ready. Inspect ${managed ? 'journalctl --user -u ' + unit : join(root, 'runtime.log')}.`)
  }
  process.stdout.write(JSON.stringify({ ...config, deviceId: health.deviceId, protocol: health.protocol, health }))
} catch (error) {
  process.stderr.write(error.message)
  process.exitCode = 1
} finally { await rm(lock, { recursive: true }) }
