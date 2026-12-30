import { useCallback, useEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { SettingRow } from "@/features/Settings"
import type { PhoneAction, PhoneSettings as Settings } from "@/shared/phoneSettings"
import type { HubClient } from "../client"

export function PhoneSettings({ client }: { client: HubClient }) {
  const [settings, setSettings] = useState<Settings>()
  const [selection, select] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [copied, setCopied] = useState("")
  const latest = useRef(0)
  const refresh = useCallback(async (action?: PhoneAction) => {
    const request = ++latest.current
    if (action) setBusy(true)
    try {
      const result = await client.api<Settings>("/phones", action)
      if (request !== latest.current) return
      setSettings(result)
      setError("")
    } catch (error) { if (request === latest.current) setError(String(error)) }
    finally { if (request === latest.current) setBusy(false) }
  }, [client])
  useEffect(() => { void refresh() }, [refresh])
  const pairing = settings?.pairing
  useEffect(() => {
    if (!pairing || busy) return
    const timer = window.setTimeout(() => void refresh(), Math.max(0, Math.min(2000, pairing.expiresAt - Date.now())))
    return () => clearTimeout(timer)
  }, [pairing, busy, refresh])

  const address = settings?.address ?? settings?.addresses.find(item => item.address === selection)?.address ?? settings?.addresses[0]?.address
  const chosen = settings?.addresses.find(item => item.address === address)
  const configure = (address: string | null) => void refresh({ action: "configure", address })
  return <section aria-labelledby="phone-heading" className="min-w-0">
    <h3 id="phone-heading" className="mb-3 font-medium">Phones</h3>
    <div className="rounded-lg border bg-(--settings-surface)">
      <SettingRow id="phone-access" title="Allow phone access" description="Paired phones can read chats, send prompts and answer approvals while Helios is running.">
        <Switch id="phone-access" checked={!!settings?.address} disabled={busy || !address} onCheckedChange={on => configure(on ? address! : null)} />
      </SettingRow>
      {settings && <SettingRow title="Network address" description={!address ? "Connect to a private network first." :
        chosen?.tailscale ? "Connect your phone to the same private network." : "LAN traffic is unencrypted, including chats and the phone token. Use a trusted network."}>
        <Select disabled={busy || !settings.addresses.length} value={address ?? ""} onValueChange={value => {
          select(value)
          if (settings.address) configure(value)
        }}>
          <SelectTrigger aria-label="Phone network address"><SelectValue placeholder="No network" /></SelectTrigger>
          <SelectContent>
            {address && !chosen && <SelectItem value={address} disabled>{address}</SelectItem>}
            {settings.addresses.map(item => <SelectItem key={item.address} value={item.address}>{item.tailscale ? "Tailscale" : "LAN"} · {item.address}</SelectItem>)}
          </SelectContent>
        </Select>
      </SettingRow>}
      {(settings?.error || error || (settings && !chosen)) && <SettingRow title="Connection" description={error || settings?.error || "No private address selected."}>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => settings?.address && chosen ? configure(chosen.address) : void refresh()}>Retry</Button>
      </SettingRow>}
      {settings?.listening && <SettingRow title="Pair a phone" description={`Listening on ${address}:${settings.port}. Pair once within two minutes.`}>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh({ action: "pair" })}>{pairing ? "New codes" : "Show codes"}</Button>
      </SettingRow>}
      {pairing && <div className="flex flex-wrap items-center gap-4 border-y p-4">
        <QRCodeSVG value={pairing.link} size={172} marginSize={4} title="Scan to pair with Helios" />
        <div className="min-w-0 flex-1 basis-44 space-y-2">
          <p className="select-all font-mono text-sm">{address}:{settings.port}</p>
          {pairing.manualCode && <p className="select-all font-mono text-2xl tracking-wider" aria-label="Pairing code">
            {pairing.manualCode.slice(0, 4)} {pairing.manualCode.slice(4)}
          </p>}
          <p className="text-xs text-muted-foreground">Expires at {new Date(pairing.expiresAt).toLocaleTimeString()}</p>
          <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(pairing.link).then(
            () => setCopied(pairing.link), () => setError("Couldn’t copy the link. Enter the code on your phone."))}>{copied === pairing.link ? "Copied" : "Copy link"}</Button>
        </div>
      </div>}
      {settings?.phones.map(phone => <SettingRow key={phone.id} title={<span className="break-all">{phone.name}</span>} description={`Paired ${new Date(phone.pairedAt).toLocaleString()}`}>
        <Button disabled={busy} size="sm" variant="outline" aria-label={`Remove ${phone.name}`} onClick={() => void refresh({ action: "remove", id: phone.id })}>Remove</Button>
      </SettingRow>)}
    </div>
  </section>
}
