// Installed over SSH. Only Helios code and a pairing token cross the connection.
import { mkdir, readFile, writeFile, rename, open, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
const input = JSON.parse(Buffer.concat(chunks).toString())
if (!/^[\w-]+$/.test(input.coordinatorId) || !/^[a-f0-9]{64}$/.test(input.release)) throw new Error('Invalid device package')
const root = join(homedir(), '.helios', 'devices', input.coordinatorId)
await mkdir(root, { recursive: true, mode: 0o700 })
const lock = join(root, 'install.lock')
await mkdir(lock).catch(() => { throw new Error('Device setup is already running. If interrupted, inspect the retained install.lock before removing it.') })
try {
  let config
  try { config = JSON.parse(await readFile(join(root, 'connection.json'), 'utf8')) } catch (e) { if (e.code !== 'ENOENT') throw e }
  const request = async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${config.port}${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(2000) })
    if (!response.ok) throw new Error('Device service is unavailable')
    return response.json()
  }
  let health
  if (config) { try { health = await request('/device/health') } catch {} }
  if (health && (health.release !== input.release || health.codex !== (input.codex || ""))) {
    if (health.active) throw new Error('Device has active or uncertain work. Reconcile it before updating its Helios runtime.')
    await request('/device/shutdown', {})
    for (let n = 0; n < 100; n++) {
      await new Promise(r => setTimeout(r, 100))
      try { await request('/device/health') } catch { health = undefined; break }
    }
    if (health) throw new Error('Previous device runtime has not stopped')
  }
  if (!health) {
    const release = join(root, 'releases', input.release)
    for (const [path, content] of Object.entries(input.files)) {
      if (!/^(hub|src\/shared)\/[\w.-]+$/.test(path) && path !== 'package.json') throw new Error('Invalid package path')
      const file = join(release, path)
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      await writeFile(file, content, { mode: 0o600 })
    }
    if (createHash('sha256').update(JSON.stringify(input.files)).digest('hex') !== input.release) throw new Error('Device package hash mismatch')
    config ??= { token: randomBytes(32).toString('hex'), port: 0 }
    const temporary = join(root, 'connection.next')
    await writeFile(temporary, JSON.stringify(config), { mode: 0o600 }); await rename(temporary, join(root, 'connection.json'))
    const log = await open(join(root, 'runtime.log'), 'a', 0o600)
    const env = { ...process.env, HELIOS_DEVICE: '1', HELIOS_DEVICE_RELEASE: input.release, HELIOS_HUB_TOKEN: config.token, HELIOS_HUB_PORT: String(config.port), HELIOS_DEVICE_CONNECTION: join(root, 'connection.json') }
    for (const key of ['HELIOS_SSH_PASSWORD', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']) delete env[key]
    if (input.codex) env.HELIOS_CODEX_BIN = input.codex
    const child = spawn(process.execPath, [join(release, 'hub/server.js'), '--data-dir', join(root, 'data')], { detached: true, stdio: ['ignore', log.fd, log.fd], env })
    child.unref(); await log.close()
    for (let n = 0; n < 100; n++) {
      await new Promise(r => setTimeout(r, 100))
      config = JSON.parse(await readFile(join(root, 'connection.json'), 'utf8'))
      if (!config.port) continue
      try { health = await request('/device/health'); break } catch {}
    }
    if (!health) throw new Error(`Device runtime did not become ready. Inspect ${join(root, 'runtime.log')}.`)
  }
  process.stdout.write(JSON.stringify({ ...config, deviceId: health.deviceId, protocol: health.protocol }))
} finally { await rm(lock, { recursive: true }) }
