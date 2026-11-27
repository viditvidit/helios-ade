import { useEffect, useState } from "react"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { Button } from "@/components/ui/button"
import { WebLink } from "@/components/WebLink"
import type { CursorUsageLogin, UsageSource } from "@/shared/usage"

export function CursorUsageSignIn({ id, usage }: { id: string; usage: UsageSource }) {
  const [pending, setPending] = useState<CursorUsageLogin>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    if (!pending?.attemptId) return
    const attemptId = pending.attemptId
    let closed = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const result = await usage.cursorLogin(id, "status", attemptId)
        if (closed) return
        if (result.state === "pending") { timer = setTimeout(poll, 2500); return }
        setPending(undefined)
        if (result.state === "connected") usage.refreshAccount(id)
        else setError(result.error || "Cursor sign-in ended. Start again to connect usage.")
      } catch {
        if (!closed) { setPending(undefined); setError("Couldn’t check Cursor sign-in on this computer.") }
      }
    }
    timer = setTimeout(poll, 2500)
    return () => { closed = true; clearTimeout(timer) }
  }, [id, pending, usage])

  async function start() {
    setBusy(true)
    setError("")
    try {
      const result = await usage.cursorLogin(id, "start")
      if (result.state === "connected") { usage.refreshAccount(id); return }
      if (!result.url || !result.attemptId || new URL(result.url).origin !== "https://cursor.com") throw new Error("Cursor returned an invalid sign-in link.")
      setPending(result)
      if (isTauri()) await invoke("open_external_url", { url: result.url })
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Couldn’t open Cursor sign-in.") }
    finally { setBusy(false) }
  }

  async function cancel() {
    setBusy(true)
    try { await usage.cursorLogin(id, "cancel", pending?.attemptId); setPending(undefined); setError("") }
    catch { setError("Couldn’t cancel Cursor sign-in.") }
    finally { setBusy(false) }
  }
  return <div className="grid justify-items-start gap-2 text-xs">
    {pending?.url ? <div className="flex items-center gap-3">
      <WebLink href={pending.url}>Continue in Cursor</WebLink>
      <Button size="sm" variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
    </div> : <Button size="sm" variant="outline" disabled={busy} onClick={start}>Sign in with Cursor</Button>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>
}
