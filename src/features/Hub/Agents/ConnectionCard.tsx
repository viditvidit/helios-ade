import { OpenUpdates } from "@/features/Settings"
import { useId, useState } from "react"
import type { ReactNode } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import type { AccountView } from "@/shared/runtime"

export function ConnectionCard({ account, busy, active, signingIn, rename, signIn, deviceSignIn, remove, setup, changeHome }: {
  account: AccountView; busy: boolean; active: boolean; signingIn: boolean
  rename: (name: string) => Promise<void>; signIn: () => void; deviceSignIn?: () => void; remove: () => void; setup?: ReactNode
  changeHome?: (home: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(account.name)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [editingHome, setEditingHome] = useState(false)
  const [home, setHome] = useState(account.home)
  const [homeError, setHomeError] = useState("")
  const id = useId()
  return <details className="min-w-0 p-3">
    <summary className="cursor-pointer">
      <div className="inline-block w-[calc(100%-1.5rem)] align-middle">
        <div className="flex flex-wrap items-center gap-2">
          <AgentIcon agent={account.providerKind ?? "codex"} compact />
          <strong className="wrap-anywhere text-sm">{account.name}</strong>
          <Badge className="ml-auto" variant={account.error ? "error" : account.identity ? "success" : "neutral"}>{account.identity && !account.error ? "Connected" : "Needs attention"}</Badge>
        </div>
        <p className={`mt-1 wrap-anywhere text-sm ${!account.identity && account.error ? "text-destructive" : "text-muted-foreground"}`}>{account.identity ?? account.error ?? (account.authRequired ? "Sign in to this account" : "Checking account") }</p>
        {account.identity && account.error && <p role="alert" className="mt-1 wrap-anywhere text-sm text-destructive">{account.error}</p>}
        <p className="mt-1 text-xs text-muted-foreground">{account.plan && <span>Plan: <span className="capitalize">{account.plan}</span> · </span>}{account.hostName ? `${account.hostName} · ` : "This computer · "}{account.providerKind === "cursor" ? "Cursor CLI" : account.providerKind === "antigravity" ? "Antigravity CLI" : account.providerKind === "claude" ? "Uses your existing Claude Code login." : account.source === "detected" ? "Uses your existing Codex login." : "Separate Codex account."}</p>
      </div>
    </summary>
      <div className="mt-3 flex flex-wrap gap-2">
        {account.authRequired && account.providerKind === "claude" && <p className="w-full text-sm text-muted-foreground">Run <code>claude</code> in a terminal on this computer and sign in. Helios picks up the login on the next check.</p>}
        {account.providerKind === "claude" && account.error && <OpenUpdates />}
        {account.authRequired && !account.error && account.providerKind !== "claude" && !(account.providerKind === "antigravity" && account.source === "detected") && <>
          <Button size="sm" variant="outline" disabled={busy || signingIn || active} onClick={signIn}>Sign in</Button>
          {deviceSignIn && <Button size="sm" variant="ghost" disabled={busy || signingIn || active} onClick={deviceSignIn}>Use device code</Button>}
        </>}
        <Dialog open={open} onOpenChange={next => { if (saving) return; setOpen(next); setName(account.name); setError("") }}>
          <DialogTrigger asChild><Button size="sm" variant="outline" disabled={busy} aria-label={`Rename ${account.name}`}>Rename</Button></DialogTrigger>
          <DialogContent showCloseButton={!saving} className="motion-reduce:animate-none" overlayClassName="motion-reduce:animate-none">
            <DialogHeader><DialogTitle>Rename connection</DialogTitle><DialogDescription>Choose a name you’ll recognize in Settings and the model picker.</DialogDescription></DialogHeader>
            <form className="flex min-w-0 flex-col gap-3" onSubmit={async event => {
              event.preventDefault()
              if (!name.trim()) { setError("Enter a connection name."); return }
              setSaving(true); setError("")
              try { await rename(name.trim()); setOpen(false) }
              catch (error) { setError(`${error instanceof Error ? error.message : String(error)} Try saving again.`) }
              finally { setSaving(false) }
            }}>
              <Label htmlFor={id}>Connection name</Label>
              <Input id={id} value={name} required maxLength={80} disabled={saving} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} onChange={event => setName(event.target.value)} />
              {error && <p id={`${id}-error`} role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={saving}>{saving && <Spinner className="motion-reduce:animate-none" />}Save name</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
        <Button size="sm" variant="ghost" disabled={busy || active} aria-label={`Remove ${account.name}`} onClick={remove}>Remove</Button>
      </div>
    {setup}
    {active && <p className="mt-2 text-xs text-muted-foreground">Stop or reconcile active work before removing this connection.</p>}
    <details className="mt-3 text-xs text-muted-foreground">
      <summary className="cursor-pointer focus-visible:bg-accent focus-visible:text-foreground">Account location</summary>
      <code className="mt-2 block wrap-anywhere">{account.home}</code>
      {changeHome && (editingHome ? <form className="mt-3 flex flex-col gap-2" onSubmit={async event => {
        event.preventDefault()
        setSaving(true); setHomeError("")
        try { await changeHome(home.trim()); setEditingHome(false) }
        catch (error) { setHomeError(error instanceof Error ? error.message : String(error)) }
        finally { setSaving(false) }
      }}>
        <Label htmlFor={`${id}-home`}>Codex home folder</Label>
        <Input id={`${id}-home`} value={home} required disabled={saving} onChange={event => setHome(event.currentTarget.value)} />
        {homeError && <p role="alert" className="text-destructive">{homeError}</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="xs" disabled={saving || active || signingIn || !home.trim() || home.trim() === account.home}>Save location</Button>
          <Button type="button" size="xs" variant="ghost" disabled={saving} onClick={() => setEditingHome(false)}>Cancel</Button>
        </div>
      </form> : <Button type="button" variant="outline" size="xs" className="mt-2" disabled={busy || active || signingIn} onClick={() => {
        setHome(account.home); setHomeError(""); setEditingHome(true)
      }}>Change location</Button>)}
    </details>
  </details>
}
