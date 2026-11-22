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

export function ConnectionCard({ account, busy, active, signingIn, rename, signIn, remove, setup }: {
  account: AccountView; busy: boolean; active: boolean; signingIn: boolean
  rename: (name: string) => Promise<void>; signIn: () => void; remove: () => void; setup?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(account.name)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const id = useId()
  return <div className="min-w-0 rounded-lg border p-3">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-2">
          <AgentIcon agent={account.providerKind ?? "codex"} compact />
          <strong className="wrap-anywhere text-sm">{account.name}</strong>
          <Badge variant={account.identity && !account.error ? "success" : "neutral"}>{account.identity && !account.error ? "Connected" : "Needs attention"}</Badge>
        </div>
        <p className="mt-1 wrap-anywhere text-sm text-muted-foreground">{account.identity ?? account.error}</p>
        {account.identity && account.error && <p role="alert" className="mt-1 wrap-anywhere text-sm text-destructive">{account.error}</p>}
        <p className="mt-1 text-xs text-muted-foreground">{account.plan && <span>Plan: <span className="capitalize">{account.plan}</span> · </span>}{account.hostName ? `${account.hostName} · ` : "This computer · "}{account.providerKind === "cursor" ? "Cursor CLI" : account.providerKind === "antigravity" ? "Antigravity CLI" : account.source === "detected" ? "Uses your existing Codex login." : "Separate Codex account."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {!account.identity && <Button size="sm" variant="outline" disabled={busy || signingIn || active} onClick={signIn}>Sign in</Button>}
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
    </div>
    {setup}
    {active && <p className="mt-2 text-xs text-muted-foreground">Stop or reconcile active work before removing this connection.</p>}
    <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer focus-visible:bg-accent focus-visible:text-foreground">Account location</summary><code className="mt-2 block wrap-anywhere">{account.home}</code></details>
  </div>
}
