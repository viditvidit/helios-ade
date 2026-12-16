import { useEffect, useState } from "react"
import { unzipSync, type UnzipFileInfo } from "fflate"
import { useWorkspaceAccess } from "@/features/Hub"
import { readWorkspaceBytes } from "./workspaceBytes"

export function inspectOfficeArchive(bytes: Uint8Array, extract?: (name: string) => boolean) {
  let unpacked = 0
  let entries = 0
  return unzipSync(bytes, { filter({ name, originalSize }: UnzipFileInfo) {
    unpacked += originalSize
    if (++entries > 4096 || unpacked > 64 * 1024 * 1024) throw new Error("This Office file exceeds the preview expansion limit.")
    return extract?.(name) ?? false
  } })
}

export function useOfficeFile<T>(directory: string, path: string, parse: (bytes: Uint8Array<ArrayBuffer>) => Promise<T>, active: boolean) {
  const { invoke } = useWorkspaceAccess()
  const [view, setView] = useState<T>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!active || view !== undefined || error) return
    let live = true
    void readWorkspaceBytes(invoke, "project_office", directory, path).then(bytes => live ? parse(bytes) : undefined).then(result => {
      if (live && result !== undefined) setView(result)
    }).catch(reason => { if (live) setError(String(reason instanceof Error ? reason.message : reason)) })
    return () => { live = false }
  }, [active, directory, error, invoke, parse, path, view])
  return { view, error }
}
