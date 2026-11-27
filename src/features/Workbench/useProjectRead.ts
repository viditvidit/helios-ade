import type { WorkspaceAccess } from "@/shared/hosts"
import { useWorkspaceAccess } from "@/features/Hub"
import { useCallback, useEffect, useRef, useState } from "react"

export type TextPreview = { text: string | null; truncated: boolean }
type ReadResult<T> = { key: string; revision?: number } & ({ data: T } | { error: string })
type ReadOptions = { branch?: string; commit?: string; staged?: boolean; untracked?: boolean; previousPath?: string; fullContext?: boolean }

// Only file previews survive tab and chat unmounts. The native read caps each at 128 KB.
const previews = new Map<string, { invoke: WorkspaceAccess["invoke"]; data?: unknown }>()

export function useProjectRead<T>(command: string, directory: string | undefined, path = "", options?: ReadOptions, refreshKey?: number, access?: WorkspaceAccess) {
  const inherited = useWorkspaceAccess()
  const { invoke, id: scope } = access ?? inherited
  const [revision, setRevision] = useState(0)
  const requestedRevision = useRef(0)
  const refresh = useCallback(() => {
    const next = ++requestedRevision.current
    setRevision(next)
    return next
  }, [])
  const [result, setResult] = useState<ReadResult<T>>()
  const key = JSON.stringify({ directory, path, scope, ...options })
  const preview = command === "project_file" && directory ? previews.get(key) : undefined
  const current = result?.key === key ? result : preview?.invoke === invoke && preview.data !== undefined ? { key, data: preview.data as T } : undefined

  useEffect(() => {
    if (!directory) return
    let cancelled = false
    const read = invoke<T>(command, JSON.parse(key))
    if (command === "project_file") {
      const existing = previews.get(key)
      const entry = { invoke, data: existing?.invoke === invoke ? existing.data : undefined }
      previews.delete(key)
      if (previews.size >= 64) previews.delete(previews.keys().next().value!)
      previews.set(key, entry)
      void read.then(data => { entry.data = data }, () => {
        if (previews.get(key) === entry) previews.delete(key)
      })
    }
    read
      .then((data) => { if (!cancelled) setResult({ key, data, revision }) })
      .catch((error: unknown) => { if (!cancelled) setResult({ key, error: String(error), revision }) })
    return () => { cancelled = true }
  }, [command, directory, key, revision, refreshKey, invoke])

  return {
    data: current && "data" in current ? current.data : undefined,
    error: current && "error" in current ? current.error : undefined,
    refresh,
    revision,
    readRevision: current?.revision,
  }
}
