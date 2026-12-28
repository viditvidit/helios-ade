import { useEffect, useState } from "react"
import type { FileTransfers, UploadFile } from "@/shared/hosts"

type Pending = { folder: string; files: UploadFile[]; existing: string[] }
export type TransferView =
  | { state: "running"; id: string; label: string; total?: number; percent?: number }
  | { state: "confirm"; pending: Pending }
  | { state: "done" | "failed"; message: string }

const count = (files: number) => files === 1 ? "1 file" : `${files.toLocaleString()} files`
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

/** Reads dropped files and folders. Entries must be taken before the drop event ends. */
export function droppedFiles(data: DataTransfer): Promise<UploadFile[]> {
  const entries = [...data.items].flatMap(item => item.kind === "file" ? item.webkitGetAsEntry() ?? [] : [])
  async function read(entry: FileSystemEntry): Promise<UploadFile[]> {
    if (entry.name === ".git" || entry.name === ".DS_Store") return []
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
      return [{ path: entry.fullPath.replace(/^\//, ""), file }]
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    const found: UploadFile[] = []
    // Each read returns at most 100 entries.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
      if (!batch.length) return found
      for (const child of batch) found.push(...await read(child))
    }
  }
  return Promise.all(entries.map(read)).then(files => files.flat())
}

export function useFileTransfers(transfers: FileTransfers | undefined, directory: string, changed: () => void) {
  const [view, setView] = useState<TransferView>()
  const running = view?.state === "running" ? view.id : undefined
  useEffect(() => {
    if (!running || !transfers) return
    const timer = setInterval(() => void transfers.progress(running).then(({ done, total }) => {
      setView(current => {
        if (current?.state !== "running" || current.id !== running || done === undefined) return current
        const size = current.total ?? total
        return { ...current, percent: size ? Math.min(99, Math.floor(done / size * 100)) : undefined }
      })
    }, () => { /* The transfer itself reports a lost connection. */ }), 500)
    return () => clearInterval(timer)
  }, [running, transfers])
  if (!transfers) return

  async function send({ folder, files }: Pending, replace: boolean) {
    const id = crypto.randomUUID()
    setView({ state: "running", id, label: `Uploading ${count(files.length)}`, total: files.reduce((sum, { file }) => sum + file.size, 0) })
    try {
      await transfers!.upload(id, directory, folder, files, replace)
      setView({ state: "done", message: `Uploaded ${count(files.length)}` })
    } catch (error) { setView({ state: "failed", message: message(error) }) }
    changed()
  }
  return {
    view,
    busy: view?.state === "running" || view?.state === "confirm",
    dismiss: () => setView(undefined),
    cancel: () => { if (running) void transfers.cancel(running) },
    replace: (pending: Pending) => void send(pending, true),
    async upload(folder: string, reading: Promise<UploadFile[]> | UploadFile[]) {
      try {
        const files = await reading
        if (!files.length) { setView({ state: "failed", message: "There are no files to upload." }); return }
        const pending = { folder, files, existing: await transfers.existing(directory, folder, files) }
        if (pending.existing.length) setView({ state: "confirm", pending })
        else await send(pending, false)
      } catch (error) { setView({ state: "failed", message: message(error) }) }
    },
    async download(path: string) {
      const id = crypto.randomUUID()
      setView({ state: "running", id, label: `Downloading ${path.split("/").at(-1) ?? path}` })
      try {
        const { name, skipped } = await transfers.download(id, directory, path)
        setView({ state: "done", message: `Saved ${name} to Downloads${skipped ? `. Skipped ${skipped === 1 ? "1 link or special file" : `${skipped} links or special files`}` : ""}` })
      } catch (error) { setView({ state: "failed", message: message(error) }) }
    },
  }
}
