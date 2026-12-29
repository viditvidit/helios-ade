import { useState } from "react"
import { Add01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { HubClient } from "../client"
import { AcpSetup } from "./AcpSetup"

export function AddAgentDialog({ client, hostId, disabled, allowAcp, onAdded }: {
  client: HubClient; hostId: string; disabled: boolean; allowAcp: boolean; onAdded: () => void
}) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState("codex")
  const [name, setName] = useState("")
  const [working, setWorking] = useState("")
  const [error, setError] = useState("")
  const local = hostId === "local"

  function added() {
    setOpen(false)
    onAdded()
  }

  async function addAccount(data: FormData) {
    setWorking("account")
    setError("")
    try {
      await client.api("/accounts", { name: name.trim(), kind, hostId,
        key: data.get("key") || undefined, home: data.get("home")?.toString().trim() || undefined })
      added()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setWorking("") }
  }

  return <Dialog open={open} onOpenChange={next => {
    if (working) return
    if (next) { setKind("codex"); setName(""); setError("") }
    setOpen(next)
  }}>
    <DialogTrigger asChild>
      <Button id="add-agent" size="sm" className="ms-auto bg-foreground text-background hover:bg-foreground/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" disabled={disabled}>
        <Icon icon={Add01Icon} />Add agent
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[85dvh] grid-cols-1 overflow-y-auto sm:max-w-lg" showCloseButton={!working}>
      <DialogHeader>
        <DialogTitle>Add agent</DialogTitle>
        <DialogDescription>{local ? "This computer" : client.computerName(hostId) ?? hostId}</DialogDescription>
      </DialogHeader>
      <Label htmlFor="agent-kind">Coding agent</Label>
      <Select value={kind} disabled={!!working} onValueChange={value => { setKind(value); setError("") }}>
        <SelectTrigger id="agent-kind" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="codex">Codex</SelectItem>
          <SelectItem value="cursor">Cursor</SelectItem>
          <SelectItem value="antigravity">Antigravity</SelectItem>
          {allowAcp && <SelectItem value="claude">Claude Code (API key)</SelectItem>}
          {allowAcp && <SelectItem value="acp">Other ACP agents</SelectItem>}
        </SelectContent>
      </Select>
      {kind === "acp" ? <AcpSetup client={client} hostId={hostId} busy={disabled || !allowAcp} working={working} setWorking={setWorking} onAdded={added} />
        : <form className="flex min-w-0 flex-col gap-3" onSubmit={event => {
          event.preventDefault()
          void addAccount(new FormData(event.currentTarget))
        }}>
          {kind === "cursor" && <Input key="cursor-key" name="key" aria-label="Cursor API key" type="password" autoComplete="off" placeholder="API key (optional with CLI sign-in)" />}
          {kind === "claude" && <>
            <Input key="claude-key" name="key" aria-label="Anthropic API key" type="password" autoComplete="off" required placeholder="sk-ant-..." />
            <p className="text-xs text-muted-foreground">Billed to your Anthropic API account, not your Claude plan. Uses a separate profile, so ~/.claude settings, skills, and sessions are not loaded.</p>
          </>}
          {local && kind === "codex" && <>
            <Label htmlFor="new-codex-home">Existing Codex home folder (optional)</Label>
            <Input name="home" id="new-codex-home" autoComplete="off" placeholder="/Users/name/.codex" />
          </>}
          <Label htmlFor="agent-account-name">Account name</Label>
          <Input id="agent-account-name" required maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Personal or work" />
          {error && <p role="alert" className="wrap-anywhere text-destructive">{error}</p>}
          <Button className="self-end" disabled={disabled || !!working || !name.trim()}>{working ? "Adding…" : "Add account"}</Button>
        </form>}
    </DialogContent>
  </Dialog>
}
