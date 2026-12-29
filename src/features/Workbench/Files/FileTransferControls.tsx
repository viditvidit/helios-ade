import { useRef } from "react"
import { Download04Icon, Upload04Icon } from "@hugeicons/core-free-icons"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import type { useFileTransfers } from "./useFileTransfers"

export type FileTransferActions = NonNullable<ReturnType<typeof useFileTransfers>>

export function UploadButton({ transfers, folder, name }: { transfers: FileTransferActions; folder: string; name: string }) {
  const input = useRef<HTMLInputElement>(null)
  return <>
    <input ref={input} type="file" multiple hidden onChange={event => {
      const files = [...event.target.files ?? []].map(file => ({ path: file.name, file }))
      event.target.value = ""
      if (files.length) void transfers.upload(folder, files)
    }} />
    <IconButton label={`Upload files to ${name}`} title="Upload files. You can also drop files and folders here." size="icon-xs" disabled={transfers.busy}
      onClick={() => input.current?.click()}><Icon icon={Upload04Icon} /></IconButton>
  </>
}

export function DownloadButton({ transfers, path, name }: { transfers: FileTransferActions; path: string; name: string }) {
  return <IconButton label={`Download ${name}`} title="Save to Downloads" size="icon-xs" disabled={transfers.busy}
    onClick={() => void transfers.download(path)}><Icon icon={Download04Icon} /></IconButton>
}

export function FileTransferStatus({ transfers }: { transfers: FileTransferActions }) {
  const { view } = transfers
  if (!view) return null
  const text = "min-w-0 flex-1 wrap-anywhere text-xs"
  if (view.state === "checking") return <div role="status" className="mx-2 my-1 p-2 text-xs">Checking files…</div>
  if (view.state === "confirm") {
    const { existing, files } = view.pending
    return <div role="alertdialog" aria-label="Replace existing files" className="mx-2 my-1 flex flex-col gap-2 rounded-md border border-border/30 p-2 text-xs">
      <p className="wrap-anywhere">{existing.length === 1 ? `${existing[0]} already exists.` : `${existing.length} of ${files.length} files already exist: ${existing.slice(0, 3).join(", ")}${existing.length > 3 ? "…" : ""}`}</p>
      <div className="flex gap-2">
        <Button size="xs" variant="outline" autoFocus onClick={transfers.dismiss}>Cancel</Button>
        <Button size="xs" variant="destructive" onClick={() => transfers.replace(view.pending)}>{existing.length === 1 ? "Replace file" : `Replace ${existing.length} files`}</Button>
      </div>
    </div>
  }
  return <div role={view.state === "failed" ? "alert" : "status"} className="mx-2 my-1 flex items-center gap-2 rounded-md border border-border/30 px-2 py-1">
    {view.state === "running"
      ? <><span className={text}>{view.label}{view.percent === undefined ? "…" : ` · ${view.percent}%`}</span><Button size="xs" variant="ghost" onClick={transfers.cancel}>Cancel</Button></>
      : <><span className={view.state === "failed" ? `${text} text-destructive` : text}>{view.message}</span><Button size="xs" variant="ghost" onClick={transfers.dismiss}>Dismiss</Button></>}
  </div>
}
