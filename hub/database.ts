import { createRequire } from 'node:module'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DatabaseSync as NativeDatabase, SQLInputValue } from 'node:sqlite'

const bridge = fileURLToPath(new URL('./sqlite_bridge.py', import.meta.url))
const pause = new Int32Array(new SharedArrayBuffer(4))

// Only the synchronous API used by Helios is bridged. SQLite still owns durability and locking.
class PythonDatabase {
  private directory = mkdtempSync(join(tmpdir(), 'helios-db-'))
  private child: ReturnType<typeof spawn>
  private closed = false
  private cleanup = () => { this.child.kill(); rmSync(this.directory, { recursive: true, force: true }) }
  constructor(path: string, options?: { readOnly?: boolean }) {
    this.child = spawn('python3', [bridge, 'serve', this.directory, path, String(Boolean(options?.readOnly))], { stdio: 'ignore' })
    this.child.on('error', () => {})
    this.child.unref()
    const deadline = Date.now() + 5000
    while (!existsSync(join(this.directory, 'ready'))) {
      const error = join(this.directory, 'error')
      if (existsSync(error) || Date.now() >= deadline) {
        const message = existsSync(error) ? readFileSync(error, 'utf8') : 'The device needs SQLite support: built-in Node SQLite or Python 3 with sqlite3.'
        this.cleanup(); throw new Error(message)
      }
      Atomics.wait(pause, 0, 0, 10)
    }
    process.once('exit', this.cleanup)
  }
  private call(operation: string, sql = '', args: SQLInputValue[] = []): unknown {
    if (this.closed) throw new Error('Database is closed')
    const input = JSON.stringify({ operation, sql, args: args.map(value => typeof value === 'bigint' ? { $integer: String(value) } : ArrayBuffer.isView(value) ? { $bytes: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64') } : value) })
    const result = spawnSync('python3', [bridge, 'request', join(this.directory, 'socket')], { input, encoding: 'utf8', timeout: 12_000, maxBuffer: 32 * 1024 * 1024 })
    // A transport failure can follow a committed write; never retry it automatically.
    if (result.error || result.status !== 0) throw new Error('Device database connection failed; the operation was not retried.')
    const response = JSON.parse(result.stdout, (_key, value) => value?.$integer ? BigInt(value.$integer) : value?.$bytes !== undefined ? Buffer.from(value.$bytes, 'base64') : value)
    if (response.error) throw new Error(response.error)
    return response.result
  }
  get isTransaction() { return Boolean(this.call('in_transaction')) }
  exec(sql: string) { this.call('exec', sql) }
  prepare(sql: string) {
    return {
      get: (...args: SQLInputValue[]) => this.call('get', sql, args) ?? undefined,
      all: (...args: SQLInputValue[]) => this.call('all', sql, args),
      run: (...args: SQLInputValue[]) => this.call('run', sql, args),
    }
  }
  close() {
    if (this.closed) return
    try { this.call('close') } finally { this.closed = true; process.removeListener('exit', this.cleanup); this.cleanup() }
  }
}

function implementation(): typeof NativeDatabase {
  try { return createRequire(import.meta.url)('node:sqlite').DatabaseSync }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error
    // The Python bridge needs python3, which Windows installs do not provide. Node 22.13+ has node:sqlite.
    if (process.platform === 'win32') throw new Error('Helios on Windows needs Node 22.13 or later, which includes node:sqlite.', { cause: error })
    return PythonDatabase as unknown as typeof NativeDatabase
  }
}
export const DatabaseSync = implementation()
export type DatabaseSync = NativeDatabase

export function sqliteSnapshot(source: string, destination: string) {
  if ((DatabaseSync as unknown) === PythonDatabase) {
    const result = spawnSync("python3", [bridge, "snapshot", source, destination], { timeout: 300_000, stdio: "ignore" })
    if (result.status !== 0 || result.error) throw new Error("Could not create a consistent device SQLite snapshot")
    return
  }
  const db = new DatabaseSync(source, { readOnly: true })
  try { db.prepare("VACUUM INTO ?").run(destination) }
  finally { db.close() }
}
