import { execFile, spawnSync } from 'node:child_process'

// Secrets stay in the hub computer's OS vault, never in host records or API responses.
export class SshPasswords {
  private service: string
  private namespace: string
  constructor(hubId: string, namespace = "ssh") { this.namespace = namespace; this.service = `app.helios.${namespace}.${hubId}` }
  private command() {
    if (!['darwin', 'linux'].includes(process.platform)) throw new Error('Credential storage is unavailable on this hub.')
    return process.platform === 'darwin' ? '/usr/bin/security' : 'secret-tool'
  }
  private run(args: string[], input?: string) {
    const result = spawnSync(this.command(), args, { input, encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024 })
    if (result.error) throw new Error('Could not access the OS credential store. Unlock Keychain on macOS, or enable Secret Service and secret-tool on Linux.')
    return result
  }
  private lookup(id: string) {
    return process.platform === 'darwin'
      ? ['find-generic-password', '-s', this.service, '-a', id, '-w']
      : ['lookup', 'service', this.service, 'account', id]
  }
  read(id: string) {
    return this.decode(this.run(this.lookup(id)))
  }
  readAsync(id: string): Promise<string | undefined> {
    return new Promise((resolve, reject) => {
      execFile(this.command(), this.lookup(id), { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024 }, (error, stdout, stderr) => {
        try { resolve(this.decode({ status: error ? error.code : 0, stdout, stderr })) }
        catch (failure) { reject(failure) }
      })
    })
  }
  private decode(result: { status?: number | string | null; stdout: string; stderr: string }) {
    if (result.status === 0) return result.stdout.replace(/\r?\n$/, '')
    if (process.platform === 'darwin' ? result.status === 44 : result.status === 1 && !result.stderr.trim()) return undefined
    throw new Error('Could not read the saved credential. Unlock the OS credential store and retry.')
  }
  save(id: string, password: string) {
    if (process.platform === 'darwin') {
      // Interactive stdin avoids exposing the password in the process argument list.
      // Hex input avoids the security command parser interpreting password characters.
      const word = (value: string) => '"' + value.replace(/[\\"]/g, '\\$&') + '"'
      this.run(['-i'], `add-generic-password -U -s ${word(this.service)} -a ${word(id)} -X ${Buffer.from(password).toString('hex')}\n`)
    } else {
      const result = this.run(['store', `--label=Helios ${this.namespace} credential`, 'service', this.service, 'account', id], password)
      if (result.status !== 0) throw new Error('Could not save the credential in the OS credential store.')
    }
    // security's interactive mode may exit successfully even when its command fails.
    if (this.read(id) !== password) throw new Error('The OS credential store did not save the credential. Unlock it and retry.')
  }
  remove(id: string) {
    const result = this.run(process.platform === 'darwin'
      ? ['delete-generic-password', '-s', this.service, '-a', id]
      : ['clear', 'service', this.service, 'account', id])
    if (result.status !== 0 && !(process.platform === 'darwin' ? result.status === 44 : result.status === 1 && !result.stderr.trim())) throw new Error('Could not remove the saved credential from the OS credential store.')
  }
}
