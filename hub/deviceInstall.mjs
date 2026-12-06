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
const lock = join(root, 'install.lock')
await mkdir(lock).catch(() => { throw new Error('Device setup is already running. If interrupted, inspect the retained install.lock before removing it.') })
try {
  if (createHash('sha256').update(JSON.stringify(input.files)).digest('hex') !== input.release) throw new Error('Device package hash mismatch')
  const validPath = /^(?:package\.json|(?:hub|src\/shared)\/[\w.-]+|node_modules\/diff\/(?:package\.json|LICENSE|libesm\/(?:[\w-]+\/)*[\w-]+\.js)|node_modules\/@tanstack\/markdown\/(?:package\.json|README\.md|dist\/(?:[\w-]+\/)*[\w-]+\.js)|node_modules\/@cursor\/sdk\/(?:package\.json|LICENSE\.md|dist\/esm\/[\w-]+\.js(?:\.LICENSE\.txt)?)|node_modules\/zod\/(?:[\w-]+\/)*(?:[\w-]+\.js|package\.json|LICENSE)|node_modules\/(?:@[\w-]+\/)?[\w-]+\/(?:[\w.@-]+\/)*(?:[\w.@-]+\.(?:c|m)?js|[\w.@-]+\.json|LICENSE[\w.-]*|README\.md))$/
  for (const path of Object.keys(input.files)) {
    if (!validPath.test(path) || path.endsWith('/.') || path.endsWith('/..') || path.split('/').includes('..')) throw new Error('Invalid package path')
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
  if (health && !input.detectOnly && (health.release !== input.release || health.codex !== (input.codex || ""))) {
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
    await request('/device/shutdown', {})
    for (let n = 0; n < 100; n++) {
      await new Promise(r => setTimeout(r, 100))
      try { health = await readHealth() } catch { continue }
      if (!health) break
    }
    if (health) throw new Error('Previous device runtime has not stopped')
  }
  if (!health) {
    const release = join(root, 'releases', input.release)
    for (const [path, content] of Object.entries(input.files)) {
      const file = join(release, path)
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      await writeFile(file, content, { mode: 0o600 })
    }
    config ??= { token: randomBytes(32).toString('hex'), port: 0 }
    const temporary = join(root, 'connection.next')
    await writeFile(temporary, JSON.stringify(config), { mode: 0o600 }); await rename(temporary, join(root, 'connection.json'))
    const log = await open(join(root, 'runtime.log'), 'a', 0o600)
    const env = { ...process.env, HELIOS_DEVICE: '1', HELIOS_DEVICE_RELEASE: input.release, HELIOS_HUB_TOKEN: config.token, HELIOS_HUB_PORT: String(config.port), HELIOS_DEVICE_CONNECTION: join(root, 'connection.json') }
    for (const key of ['HELIOS_SSH_PASSWORD', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']) delete env[key]
    if (input.codex) env.HELIOS_CODEX_BIN = input.codex
    const child = spawn(process.execPath, [join(release, 'hub/server.js'), '--data-dir', join(root, 'data')], { detached: true, stdio: ['ignore', log.fd, log.fd], env })
    child.unref(); await log.close()
    for (let n = 0; n < 450; n++) {
      await new Promise(r => setTimeout(r, 100))
      if (child.exitCode !== null || child.signalCode !== null) break
      config = JSON.parse(await readFile(join(root, 'connection.json'), 'utf8'))
      if (!config.port) continue
      try { health = await request('/device/health'); break } catch {}
    }
    if (!health) throw new Error(`Device runtime did not become ready. Inspect ${join(root, 'runtime.log')}.`)
  }
  process.stdout.write(JSON.stringify({ ...config, deviceId: health.deviceId, protocol: health.protocol, health }))
} catch (error) {
  process.stderr.write(error.message)
  process.exitCode = 1
} finally { await rm(lock, { recursive: true }) }
