import { localWeb } from "@/shared/localWeb"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { usePreference, type Preferences } from "@/shared/PreferencesProvider"

const key = "helios.web.session"
const launchCode = localWeb && new URLSearchParams(location.hash.slice(1)).get("code")
if (launchCode) history.replaceState(null, "", location.pathname)

type Session = { token: string; expires: number; directory?: string; projectId?: string; chatId?: string }
export type BrowserSession = Session & { disconnect: () => void }

function savedSession(): Session | undefined {
  if (launchCode) return
  try {
    const session = JSON.parse(sessionStorage.getItem(key) ?? "null")
    if (Number.isSafeInteger(session?.expires) && session.expires > Date.now() && typeof session.token === "string") {
      return { token: session.token, expires: session.expires }
    }
  } catch { /* Offer manual connection if the saved session is unreadable. */ }
  try { sessionStorage.removeItem(key) } catch { /* Storage may be disabled. */ }
}

function disconnect() {
  try { sessionStorage.removeItem(key) } finally { location.replace(location.pathname) }
}

export function WebSession({ children }: { children: (session: BrowserSession) => ReactNode }) {
  const [session, setSession] = useState(savedSession)
  const browser = useMemo(() => session && { ...session, disconnect }, [session])
  const update = usePreference(state => state.update)
  const [busy, setBusy] = useState(Boolean(launchCode))
  const [error, setError] = useState("")
  const [code, setCode] = useState("")

  async function exchange(value: string) {
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/web/exchange", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: value }),
        redirect: "error", signal: AbortSignal.timeout(15_000),
      })
      if (!response.ok) throw new Error("This code is invalid or expired. Get a new code and try again.")
      const { token, expires, directory, projectId, chatId, preferences } = await response.json() as Session & { preferences?: Partial<Preferences> }
      if (preferences) update({
        lightColorTheme: undefined, darkColorTheme: undefined, defaultModel: undefined, askModelId: undefined, ...preferences,
      })
      try { sessionStorage.setItem(key, JSON.stringify({ token, expires })) }
      catch { /* The current tab can still connect without refresh persistence. */ }
      setSession({ token, expires, directory, projectId, chatId })
      setCode("")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not connect to the local hub.")
    } finally { setBusy(false) }
  }

  useEffect(() => { if (launchCode) void exchange(launchCode) }, [])
  useEffect(() => {
    if (!session) return
    const timer = window.setTimeout(disconnect, session.expires - Date.now())
    return () => window.clearTimeout(timer)
  }, [session])

  if (browser) return children(browser)
  if (busy && launchCode && !code) return <main role="status" aria-label="Opening Helios" className="flex min-h-dvh items-center justify-center">
    <HeliosMark cubesOnly size={64} decorative loading />
  </main>
  return <main className="flex min-h-dvh items-center justify-center p-6">
    <form className="flex w-full max-w-sm flex-col gap-4" onSubmit={event => {
      event.preventDefault()
      if (!busy && code.length === 8) void exchange(code)
    }}>
      <HeliosMark cubesOnly size={44} decorative loading={busy} />
      <h1 className="text-xl font-semibold">Connect to Helios</h1>
      <p className="text-sm text-muted-foreground">Get an eight-digit code in Helios under Settings → General → Local Web, or run <code>helios web --code</code> on this computer.</p>
      <Label htmlFor="launch-code">Launch code</Label>
      <Input id="launch-code" name="code" type="text" inputMode="numeric" pattern="[0-9]{8}" autoComplete="one-time-code" className="font-mono tracking-widest" required disabled={busy} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button disabled={busy || code.length !== 8}>{busy ? "Connecting…" : "Connect"}</Button>
    </form>
  </main>
}
