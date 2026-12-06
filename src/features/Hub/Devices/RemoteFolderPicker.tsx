import { useEffect, useState } from "react"
import { Folder01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ProjectFolderListing } from "@/shared/hub"
import { devicePlatform, isAbsoluteDevicePath, isDeviceRoot, isHomeRelativeDevicePath, looksAbsoluteDevicePath, parentDevicePath } from "@/shared/devicePaths"
import type { HubClient } from "../client"

export function RemoteFolderPicker({ client, hostId, name, platform, initialPath = "~/", busy, onFolderChange }: {
  client: Pick<HubClient, "listProjectFolders">
  hostId: string
  // The computer's platform from the device catalog. Unknown means either form is accepted, and the device validates it.
  platform?: string
  name: string
  initialPath?: string
  busy: boolean
  onFolderChange: (path: string | undefined) => void
}) {
  const [path, setPath] = useState(initialPath)
  const [browse, setBrowse] = useState({ path: initialPath })
  const [listing, setListing] = useState<ProjectFolderListing>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const valid = (platform ? isAbsoluteDevicePath(path, devicePlatform(platform)) : looksAbsoluteDevicePath(path)) || isHomeRelativeDevicePath(path)

  useEffect(() => {
    let live = true
    void client.listProjectFolders(hostId, browse.path).then(result => {
      if (live) { setListing(result); setPath(current => current === browse.path ? result.directory : current); onFolderChange(result.directory) }
    }).catch(error => {
      if (live) setError(error instanceof Error ? error.message : String(error))
    }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [browse, client, hostId, onFolderChange])

  function navigate(path: string) {
    onFolderChange(undefined)
    setPath(path)
    setError("")
    setListing(undefined)
    setLoading(true)
    setBrowse({ path })
  }

  const directory = listing?.directory
  return <div className="space-y-2">
    <Label htmlFor="remote-folder-path">Folder on {name}</Label>
    <div className="flex gap-2">
      <Input id="remote-folder-path" className="border-border/50" value={path} disabled={busy} placeholder="~/projects/my-app"
        onChange={event => setPath(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); if (valid && !busy) navigate(path) } }} />
      <Button type="button" variant="outline" onClick={() => navigate(path)} disabled={!valid || busy}>Browse</Button>
    </div>
    {directory && <div className="rounded-md border">
      <div className="flex min-w-0 items-center gap-2 border-b px-2 py-1">
        <Button type="button" size="sm" variant="ghost" disabled={busy || isDeviceRoot(directory, platform ? devicePlatform(platform) : undefined)}
          onClick={() => navigate(parentDevicePath(directory))}>Parent folder</Button>
        <span className="truncate text-xs text-muted-foreground" title={directory}>{directory}</span>
      </div>
      <ul className="max-h-40 overflow-auto p-1" aria-label={`Folders on ${name}`}>
        {listing.folders.map(folder => <li key={folder}>
          <Button type="button" size="sm" variant="ghost" className="rounded-md data-[hidden]:[&:not(:hover,:focus-visible)]:text-[color-mix(in_srgb,var(--muted-foreground)_84%,var(--sidebar))] data-[hidden]:[&:not(:hover,:focus-visible)>span]:text-inherit w-full min-w-0 justify-start" data-hidden={folder.startsWith(".") || undefined} disabled={busy}
            onClick={() => navigate(`${directory === "/" ? "" : directory}/${folder}`)}><Icon icon={Folder01Icon} /><span className="truncate">{folder}</span></Button>
        </li>)}
        {!listing.folders.length && <li className="px-2 py-1 text-sm text-muted-foreground">No subfolders</li>}
      </ul>
      {listing.truncated && <p className="px-2 pb-2 text-xs text-muted-foreground">Showing 200 folders. Enter a path to reach other folders.</p>}
    </div>}
    {loading && <p role="status" className="text-sm text-muted-foreground">Loading folders…</p>}
    {error && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error} You can still enter a folder path.</p>}
  </div>
}
