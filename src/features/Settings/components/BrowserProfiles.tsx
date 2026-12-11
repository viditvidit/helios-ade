import { invoke } from "@tauri-apps/api/core"
import { useEffect, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { clearBrowserHistory, useBrowserProfilesSupported } from "@/features/Workbench"
import { usePreferences, type BrowserProfile } from "@/shared/PreferencesProvider"

type SitePermission = { origin: string; decisions: Record<string, boolean> }

const decisionLabel = (decisions: Record<string, boolean>) => Object.entries(decisions)
  .map(([capability, allowed]) => `${capability === "camera" ? "Camera" : "Microphone"} ${allowed ? "allowed" : "blocked"}`).join(" · ")

function ProfileRow({ profile, removable, supported, remove }: {
  profile: BrowserProfile; removable: boolean; supported: boolean; remove: () => Promise<void>
}) {
  const [sites, setSites] = useState<SitePermission[]>([])
  const [status, setStatus] = useState("")
  const [error, setError] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let current = true
    void invoke<SitePermission[]>("browser_permissions", { profile: profile.id })
      .then(list => { if (current) setSites(list) }).catch(() => {})
    return () => { current = false }
  }, [profile.id])

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    setError("")
    setStatus("")
    try {
      await action()
      setStatus(done)
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      return false
    } finally { setBusy(false) }
  }

  async function forget(origin: string) {
    if (await run(() => invoke("browser_permission_forget", { profile: profile.id, origin }), `Forgot ${new URL(origin).host}.`)) {
      setSites(list => list.filter(site => site.origin !== origin))
    }
  }

  return <div data-setting-row className="flex flex-col gap-2 px-4 py-3 [&+[data-setting-row]]:border-t">
    <div className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 flex-1 truncate font-medium">{profile.name}</span>
      {supported && <Button type="button" size="sm" variant="outline" disabled={busy}
        onClick={() => void run(() => invoke("browser_profile_clear", { profile: profile.id }), "Cookies and site data cleared.")}>Clear site data</Button>}
      <Button type="button" size="sm" variant="outline" disabled={busy}
        onClick={() => void run(async () => clearBrowserHistory(profile.id), "History cleared.")}>Clear history</Button>
      {removable && (confirming ? <>
        <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void run(remove, "")}>Delete profile</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
      </> : <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>Delete…</Button>)}
    </div>
    {confirming && <p className="text-xs text-muted-foreground">Closes pages using this profile and deletes its cookies, site data, history, and site permissions. Its tabs reopen in the project’s profile.</p>}
    {sites.length > 0 && <ul className="flex flex-col gap-1 text-xs" aria-label={`${profile.name} site permissions`}>
      {sites.map(site => <li key={site.origin} className="flex items-center gap-2">
        <span className="min-w-0 truncate">{new URL(site.origin).host}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{decisionLabel(site.decisions)}</span>
        <Button type="button" size="xs" variant="ghost" disabled={busy} onClick={() => void forget(site.origin)}>Forget</Button>
      </li>)}
    </ul>}
    {(status || error) && <p role={error ? "alert" : "status"} className={`text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>{error || status}</p>}
  </div>
}

/** Browser profiles on this desktop: their saved logins and data, history, and site permissions. */
export function BrowserProfiles() {
  const { preferences, update } = usePreferences()
  const profiles = preferences.browserProfiles
  const supported = useBrowserProfilesSupported() ?? true
  const [name, setName] = useState("")
  const [error, setError] = useState("")

  function add(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    if (profiles.some(profile => profile.name.toLowerCase() === trimmed.toLowerCase())) {
      setError("A profile with this name already exists.")
      return
    }
    update(current => ({ browserProfiles: [...current.browserProfiles, { id: crypto.randomUUID(), name: trimmed }] }))
    setName("")
    setError("")
  }

  async function remove(id: string) {
    // Closes the profile's pages and removes its data store and site permissions first.
    await invoke("browser_profile_delete", { profile: id })
    clearBrowserHistory(id)
    update(current => ({
      browserProfiles: current.browserProfiles.filter(profile => profile.id !== id),
      browserProjectProfiles: Object.fromEntries(Object.entries(current.browserProjectProfiles).filter(([, profile]) => profile !== id)),
    }))
  }

  return <section className="flex flex-col gap-3" aria-labelledby="settings-browser-profiles" id="browser-profiles">
    <div className="flex flex-col gap-1">
      <h3 id="settings-browser-profiles" className="font-medium">Profiles</h3>
      <p className="text-sm text-muted-foreground">
        {supported ? "Each profile keeps its own logins, site data, history, and site permissions. Pick a profile from a browser tab’s toolbar; the project remembers it for new tabs. Temporary chats browse privately."
          : "Saved profiles need macOS 14 or later. Browser tabs stay private on this computer."}
      </p>
    </div>
    <div className="rounded-lg border bg-(--settings-surface)">
      {profiles.map((profile, index) => <ProfileRow key={profile.id} profile={profile} removable={index > 0} supported={supported} remove={() => remove(profile.id)} />)}
      <form className="flex flex-col gap-1 border-t px-4 py-3" onSubmit={add}>
        <div className="flex items-center gap-2">
          <Input aria-label="New profile name" aria-invalid={Boolean(error)} placeholder="New profile name" value={name} maxLength={40}
            onChange={event => { setName(event.currentTarget.value); setError("") }} />
          <Button type="submit" variant="outline" disabled={!name.trim()}>Add profile</Button>
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </form>
    </div>
  </section>
}
