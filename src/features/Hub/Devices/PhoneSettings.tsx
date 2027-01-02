import { useCallback, useEffect, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { Tick02Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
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
  const [notice, setNotice] = useState("")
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
      return result
    } catch (error) { if (request === latest.current) setError(String(error)) }
    finally { if (request === latest.current) setBusy(false) }
  }, [client])
  useEffect(() => { void refresh() }, [refresh])
  const pairing = settings?.pairing
  const match = pairing?.match
  useEffect(() => {
    if (!pairing || busy) return
    const timer = window.setTimeout(() => void refresh(), Math.max(0, Math.min(1000, pairing.expiresAt - Date.now())))
    return () => clearTimeout(timer)
  }, [pairing, busy, refresh])

  const address = settings?.address ?? settings?.addresses.find(item => item.address === selection)?.address ?? settings?.addresses[0]?.address
  const chosen = settings?.addresses.find(item => item.address === address)
  const configure = (address: string | null) => void refresh({ action: "configure", address })
  const connect = async () => {
    setNotice("")
    if (!settings?.listening && !(await refresh({ action: "configure", address: address! }))?.listening) return
    await refresh({ action: "pair" })
  }
  const pick = async (number: number) => {
    const result = await refresh({ action: "match", number })
    if (result && !result.pairing) setNotice("That number didn’t match, so the phone wasn’t connected. Try again with a new code.")
  }
  return <section aria-labelledby="phone-heading" className="min-w-0">
    <h3 id="phone-heading" className="mb-3 font-medium">Phones</h3>
    <div className="rounded-lg border bg-(--settings-surface)">
      <SettingRow id="phone-connect" title="Connect a phone" description={notice || "Scan the QR code or enter eight digits on your phone."}>
        {pairing && !match
          ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh({ action: "cancel" })}>Cancel</Button>
          : <Button id="phone-connect" size="sm" variant="outline" disabled={busy || !address || (!!match && match.state !== "paired")} onClick={() => void connect()}>{match?.state === "paired" ? "Connect another" : "Connect phone"}</Button>}
      </SettingRow>
      {pairing && <div className="border-y p-4" aria-live="polite">
        {match ? <MatchNumber {...match} busy={busy} onPick={pick} onCancel={() => void refresh({ action: "cancel" })} />
          : <ScanCode pairing={pairing} nearby={!!chosen && !chosen.tailscale} address={`${address}:${settings.port}`} copied={copied === pairing.link} onCopy={() => void navigator.clipboard.writeText(pairing.link).then(
            () => setCopied(pairing.link), () => setError("Couldn’t copy the link. Enter the code on your phone."))} />}
      </div>}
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
      {settings?.phones.map(phone => <SettingRow key={phone.id} title={<span className="break-all">{phone.name}</span>} description={`Paired ${new Date(phone.pairedAt).toLocaleString()}`}>
        <Button disabled={busy} size="sm" variant="outline" aria-label={`Remove ${phone.name}`} onClick={() => void refresh({ action: "remove", id: phone.id })}>Remove</Button>
      </SettingRow>)}
    </div>
  </section>
}

type Pairing = NonNullable<Settings["pairing"]>

function ScanCode({ pairing, nearby, address, copied, onCopy }: { pairing: Pairing; nearby: boolean; address: string; copied: boolean; onCopy: () => void }) {
  return <div className="flex flex-wrap items-center gap-5">
    <QRCodeSVG value={pairing.link} size={172} marginSize={4} title="Scan to connect a phone to Helios" />
    <div className="min-w-0 flex-1 basis-44 space-y-3">
      <p>Scan the QR code or choose <strong>Enter code</strong> on your phone.</p>
      <p className="select-all font-mono text-3xl tracking-wider tabular-nums" aria-label="Pairing code">{pairing.manualCode.slice(0, 4)} {pairing.manualCode.slice(4)}</p>
      <p className="break-words text-sm text-muted-foreground">
        {nearby ? `Select ${new URL(pairing.link).searchParams.get("name")} on the same Wi-Fi, then enter the code.` : "Choose Enter address on your phone, then enter the address and code."}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="select-all font-mono text-sm">{address}</span>
        <Button size="sm" variant="outline" onClick={onCopy}>{copied ? "Copied" : "Copy link"}</Button>
      </div>
    </div>
  </div>
}

/** Only someone holding the phone knows which number is right, so picking it confirms which phone scanned the code. */
function MatchNumber({ name, choices, state, busy, onPick, onCancel }: NonNullable<Pairing["match"]> & { busy: boolean; onPick: (number: number) => void; onCancel: () => void }) {
  if (state !== "waiting") return <p className="flex items-center gap-2">
    {state === "paired" && <Icon icon={Tick02Icon} className="size-4 text-(--success)" />}
    <span className="min-w-0 break-words">{state === "paired" ? `${name} is connected.` : `Connecting ${name}…`}</span>
  </p>
  return <div className="space-y-3 text-center">
    <p className="break-words">Which number does the {name} show?</p>
    <div className="flex justify-center gap-3">
      {choices.map(number => <Button key={number} variant="outline" disabled={busy} aria-label={`Number ${number}`} onClick={() => onPick(number)}
        className="h-16 w-20 rounded-xl text-2xl tabular-nums focus-visible:ring-2 focus-visible:ring-ring">{number}</Button>)}
    </div>
    <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>None of these</Button>
  </div>
}
