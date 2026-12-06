import { invoke, isTauri } from '@tauri-apps/api/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { DeviceGithubAuth, Host } from '@/shared/hosts'
import type { HubClient } from '../client'

const verificationUrl = 'https://github.com/login/device'
type GithubAction = 'check' | 'start' | 'poll' | 'cancel'

function openVerification() {
  if (isTauri()) return invoke('open_external_url', { url: verificationUrl })
  window.open(verificationUrl, '_blank', 'noopener,noreferrer')
  return Promise.resolve()
}

export function useDeviceGithub(client: HubClient, host: Host) {
  // GitHub sign-in runs over SSH, so LAN computers never query it.
  const available = host.status === 'connected' && host.transport !== 'lan'
  const [state, setState] = useState<DeviceGithubAuth>()
  const [busy, setBusy] = useState(false)
  const [browserError, setBrowserError] = useState(false)
  const openWhenReady = useRef(false)

  const request = useCallback(async (action: GithubAction, signal?: AbortSignal) => {
    try {
      return await client.api<DeviceGithubAuth>('/hosts/github', { id: host.id, action }, signal)
    } catch {
      return { state: 'error', message: 'Could not check GitHub on this device. Check the connection and try again.' } as const
    }
  }, [client, host.id])

  useEffect(() => {
    if (!available) return
    const controller = new AbortController()
    void request('check', controller.signal).then(result => {
      if (!controller.signal.aborted) setState(result)
    })
    return () => controller.abort()
  }, [available, request])

  useEffect(() => {
    if (!available || state?.state !== 'pending') return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      const result = await request('poll', controller.signal)
      if (controller.signal.aborted) return
      setState(result)
      if (result.state === 'pending') timer = setTimeout(poll, 1000)
    }
    timer = setTimeout(poll, 1000)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [available, request, state?.state])

  const code = state?.state === 'pending' ? state.code : undefined
  useEffect(() => {
    if (!available || !code || !openWhenReady.current) return
    openWhenReady.current = false
    void openVerification().catch(() => setBrowserError(true))
  }, [available, code])

  async function act(action: GithubAction) {
    openWhenReady.current = action === 'start'
    setBrowserError(false)
    setBusy(true)
    try {
      setState(await request(action))
    } finally {
      setBusy(false)
    }
  }

  let status = 'Check device connection'
  if (available) {
    switch (state?.state) {
      case 'signedIn': status = `@${state.login}`; break
      case 'signedOut': status = 'Signed out'; break
      case 'missing': status = 'CLI required'; break
      case 'pending': status = 'Signing in…'; break
      case 'error': status = 'Needs attention'; break
      default: status = 'Checking…'
    }
  }
  const statusColor = available && state?.state === 'error' ? 'text-(--attention)' : 'text-muted-foreground'
  return { available, state, status, statusColor, busy, code, browserError, act }
}

export function DeviceGithubSettings({ github, computerName }: { github: ReturnType<typeof useDeviceGithub>; computerName: string }) {
  const { available, state, status, busy, code, browserError, act } = github
  const [copyStatus, setCopyStatus] = useState<{ code: string; label: string }>()
  const pending = state?.state === 'pending'
  return <section className="min-w-0 space-y-2 border-t pt-3" aria-label={`GitHub on ${computerName}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h4 className="text-sm font-medium">GitHub</h4>
        <p role="status" className={`wrap-anywhere text-xs ${github.statusColor}`}>{status}</p>
      </div>
      {available && state && <div className="flex flex-wrap gap-2">
        {pending ? <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act('cancel')}>Cancel sign-in</Button> : <>
          {state.state !== 'signedOut' && <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act('check')}>Check GitHub</Button>}
          {(state.state === 'signedOut' || state.state === 'error') && <Button size="xs" variant="outline" disabled={busy} onClick={() => void act('start')}>Sign in to GitHub</Button>}
        </>}
      </div>}
    </div>
    {available && state?.state === 'missing' && <p className="text-xs text-muted-foreground">Install GitHub CLI (`gh`) on {computerName}, then check GitHub again.</p>}
    {available && state?.state === 'error' && <p role="alert" className="wrap-anywhere text-xs text-destructive">{state.message}</p>}
    {available && pending && <div className="space-y-2 text-xs text-muted-foreground">
      <p>{code ? 'Enter this one-time code on GitHub to authorize this device.' : 'Requesting a one-time code…'}</p>
      {code && <div className="flex flex-wrap items-center gap-2">
        <code className="select-all rounded bg-muted px-2 py-1 font-mono text-sm text-foreground">{code}</code>
        <Button size="xs" variant="outline" onClick={() => {
          void Promise.resolve().then(() => navigator.clipboard.writeText(code)).then(
            () => setCopyStatus({ code, label: 'Code copied' }),
            () => setCopyStatus({ code, label: 'Select the code to copy it manually' }),
          )
        }}>Copy code</Button>
        <Button size="xs" variant="ghost" asChild><a href={verificationUrl} target="_blank" rel="noopener noreferrer" onClick={event => {
          if (!isTauri()) return
          event.preventDefault()
          void openVerification().catch(() => setCopyStatus({ code, label: `Open ${verificationUrl} in your browser.` }))
        }}>Open GitHub</a></Button>
      </div>}
      <p role="status">{copyStatus?.code === code ? copyStatus?.label : browserError ? 'Open GitHub using the link above.' : ''}</p>
    </div>}
  </section>
}
