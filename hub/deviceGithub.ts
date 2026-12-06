import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import type { DeviceGithubAuth, Host } from '../src/shared/hosts.ts'
import type { Hosts } from './hosts.ts'
import { remoteRuntime } from './remoteRuntime.ts'

const script = readFileSync(new URL('./remoteGithub.mjs', import.meta.url), 'utf8')
const disconnected: DeviceGithubAuth = { state: 'error', message: 'Could not check GitHub over SSH. Check the device connection and try again.' }

export class DeviceGithub {
  private logins = new Map<string, { state: DeviceGithubAuth; process?: ChildProcessWithoutNullStreams }>()

  private hosts: Hosts
  constructor(hosts: Hosts) { this.hosts = hosts }

  async request(id: string, action: unknown): Promise<DeviceGithubAuth> {
    const host = this.hosts.host(id)
    const login = this.logins.get(id)
    if (action === 'cancel') {
      login?.process?.stdin.end()
      return login?.state ?? { state: 'signedOut' }
    }
    if (action === 'poll') return login?.state ?? { state: 'signedOut' }
    if (login?.process) return login.state
    if (action === 'check') return new Promise(resolve => {
      this.run(host, 'check', () => {}, resolve)
    })
    if (action !== 'start') throw new Error('Unknown GitHub sign-in action')

    const session: { state: DeviceGithubAuth; process?: ChildProcessWithoutNullStreams } = { state: { state: 'pending' } }
    session.process = this.run(host, 'start', state => {
      if (state.state === 'pending') session.state = state
    }, state => {
      session.state = state
      session.process = undefined
    })
    this.logins.set(id, session)
    return session.state
  }

  private run(host: Host, action: 'check' | 'start', update: (state: DeviceGithubAuth) => void, complete: (state: DeviceGithubAuth) => void) {
    const ssh = this.hosts.ssh(host, "GitHub sign-in")
    const command = remoteRuntime(host.node, ['--input-type=module', '-e', script, action])
    const child = spawn('ssh', ['-T', ...ssh.args, command], { env: ssh.env })
    child.stderr.resume()
    child.stdin.on('error', () => {})
    if (action === 'check') child.stdin.end()
    let result = disconnected
    const lines = createInterface({ input: child.stdout })
    lines.on('line', line => {
      try {
        const state = JSON.parse(line) as DeviceGithubAuth
        if (state.state === 'pending' && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(state.code ?? '')) update(state)
        else if (state.state === 'signedIn' && /^[a-z\d-]{1,39}$/i.test(state.login)) result = state
        else if (state.state === 'signedOut' || state.state === 'missing' || state.state === 'error') result = state
      } catch { /* Remote shell banners may precede the helper response. */ }
    })
    const timer = setTimeout(() => child.kill(), action === 'check' ? 25_000 : 920_000)
    child.on('error', () => {})
    child.once('close', () => {
      clearTimeout(timer)
      lines.close()
      complete(result)
    })
    return child
  }

  remove(id: string) {
    this.logins.get(id)?.process?.stdin.end()
    this.logins.delete(id)
  }

  close() {
    for (const id of this.logins.keys()) this.remove(id)
  }
}
