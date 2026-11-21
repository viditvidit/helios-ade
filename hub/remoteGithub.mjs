import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const hostname = ['--hostname', 'github.com']
const env = { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' }
const signal = AbortSignal.timeout(process.argv[1] === 'start' ? 900_000 : 15_000)
const gh = (args) => run('gh', args, { env, signal, timeout: 15_000 })
const report = (state) => console.log(JSON.stringify(state))

async function account() {
  try {
    await gh(['auth', 'token', ...hostname])
  } catch (error) {
    if (error.code === 'ENOENT') return { state: 'missing' }
    if (error.code === 1) return { state: 'signedOut' }
    throw error
  }

  const { stdout } = await gh(['api', ...hostname, 'user', '--jq', '.login'])
    .catch(error => {
      if (/HTTP 401\b/.test(error.stderr ?? '')) return { stdout: '' }
      throw error
    })
  const login = stdout.trim()
  return login ? { state: 'signedIn', login } : { state: 'signedOut' }
}

async function main() {
  if (process.argv[1] !== 'start') return report(await account())

  const cancel = new AbortController()
  process.stdin.once('end', () => cancel.abort())
  process.stdin.resume()
  signal.addEventListener('abort', () => cancel.abort(), { once: true })
  const options = { env, signal: cancel.signal }

  try {
    const login = run('gh', ['auth', 'login', ...hostname, '--git-protocol', 'https', '--web'], options)
    let output = ''
    login.child.stderr.on('data', chunk => {
      output = (output + chunk).slice(-4096)
      const code = output.match(/one-time code[^\n]*?\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/i)?.[1]
      if (code && /https:\/\/github\.com\/login\/device(?:\s|$)/.test(output)) {
        report({ state: 'pending', code })
        output = ''
      }
    })
    await login
    try {
      await run('gh', ['auth', 'setup-git', ...hostname], { ...options, timeout: 15_000 })
    } catch (error) {
      if (cancel.signal.aborted) throw error
      return report({ state: 'error', message: 'Signed in, but HTTPS Git setup failed. Run gh auth setup-git on this device.' })
    }
    report(await account())
  } catch (error) {
    if (signal.aborted) report({ state: 'error', message: 'Sign-in expired. Start again for a new code.' })
    else if (cancel.signal.aborted) report({ state: 'signedOut' })
    else if (error.code === 'ENOENT') report({ state: 'missing' })
    else report({ state: 'error', message: 'GitHub sign-in failed. Try again or run gh auth login on this device.' })
  } finally {
    process.stdin.destroy()
  }
}

try {
  await main()
} catch {
  report({ state: 'error', message: 'Could not verify the GitHub account. Check this device’s access to GitHub and try again.' })
}
