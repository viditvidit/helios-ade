import { useEffect, useRef, useState } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import type { SshSignInState } from '@/shared/hosts'
import type { HubClient } from '../client'

/** Relays one ssh sign-in's questions. The caller starts the sign-in; closing it early cancels it. */
export function SshSignIn({ client, hostId, name, onClose }: { client: HubClient; hostId: string; name: string; onClose: (outcome: 'connected' | 'cancelled' | 'failed') => void }) {
  const [state, setState] = useState<SshSignInState>({ state: 'connecting' })
  const [value, setValue] = useState('')
  const panel = useRef<HTMLElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  const failed = (error: unknown) => setState({ state: 'failed', message: error instanceof Error ? error.message : String(error) })

  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  useEffect(() => {
    if (state.state === 'connected') { close.current('connected'); return }
    if (state.state !== 'connecting') return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const next = await client.api<SshSignInState>('/hosts/sign-in', { id: hostId, action: 'poll' }, controller.signal)
        if (controller.signal.aborted) return
        if (next.state === 'connecting') timer = setTimeout(poll, 400)
        else setState(next)
      } catch (error) { if (!controller.signal.aborted) failed(error) }
    }
    void poll()
    return () => { clearTimeout(timer); controller.abort() }
  }, [client, hostId, state])

  async function answer(prompt: string, reply: string) {
    setValue('')
    try { setState(await client.api<SshSignInState>('/hosts/sign-in', { id: hostId, action: 'answer', prompt, value: reply })) }
    catch (error) { failed(error) }
  }
  async function cancel() {
    if (state.state !== 'failed') await client.api('/hosts/sign-in', { id: hostId, action: 'cancel' }).catch(() => {})
    onClose(state.state === 'failed' ? 'failed' : 'cancelled')
  }

  return <section ref={panel} aria-label={`Sign in to ${name}`} aria-live="polite" className="flex min-w-0 flex-col gap-3 rounded-lg border bg-(--settings-surface) p-4 text-sm">
    <h4 className="font-medium">Sign in to {name}</h4>
    {state.state === 'connecting' && <p className="flex items-center gap-2 text-muted-foreground"><Spinner />Connecting…</p>}
    {state.state === 'prompt' && state.kind === 'hostKey' && <>
      <p className="text-muted-foreground">Compare this fingerprint with the one shown on the computer itself. Trust it only if they match.</p>
      <pre className="whitespace-pre-wrap wrap-anywhere rounded-md bg-muted p-3 font-mono text-xs select-text">{state.text}</pre>
      <div className="flex gap-2"><Button size="sm" onClick={() => void answer(state.id, 'yes')}>Trust and connect</Button><Button size="sm" variant="ghost" onClick={() => void cancel()}>Cancel</Button></div>
    </>}
    {state.state === 'prompt' && state.kind === 'secret' && <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void answer(state.id, value) }}>
      <Field><FieldLabel htmlFor="ssh-sign-in" className="wrap-anywhere">{state.text || 'Response'}</FieldLabel>
        <Input key={state.id} id="ssh-sign-in" type="password" autoComplete="off" autoFocus value={value} onChange={event => setValue(event.target.value)} /></Field>
      <p className="text-xs text-muted-foreground">Sent to {name} only. Helios does not save it.</p>
      <div className="flex gap-2"><Button size="sm" disabled={!value}>Continue</Button><Button type="button" size="sm" variant="ghost" onClick={() => void cancel()}>Cancel</Button></div>
    </form>}
    {state.state === 'failed' && <>
      <Alert variant="destructive"><AlertDescription className="wrap-anywhere select-text">{state.message}</AlertDescription></Alert>
      <Button size="sm" variant="outline" className="self-start" onClick={() => void cancel()}>Close</Button>
    </>}
  </section>
}
