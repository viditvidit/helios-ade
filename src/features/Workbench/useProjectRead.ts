import type { WorkspaceAccess } from "@/shared/hosts"
import { useWorkspaceAccess } from "@/features/Hub"
import { useCallback, useEffect, useRef, useState } from "react"

export type TextPreview = { text: string | null; truncated: boolean }
type ReadResult<T> = { key: string; revision?: number } & ({ data: T } | { error: string })
type ReadOptions = { exact?: boolean; branch?: string; commit?: string; staged?: boolean; untracked?: boolean; previousPath?: string; fullContext?: boolean; notebook?: boolean }

// File previews, diffs, directory listings, and branch lists survive tab and chat unmounts, so reopening shows the last result while the read refreshes.
// The native file read caps each preview at 128 KB, or 16 MiB for notebooks.
// Larger previews stay out of the cache so a few notebooks can't hold hundreds of megabytes.
const keptTextLimit = 1024 * 1024
const kept = new Set(["project_file", "project_files", "project_diff", "project_branches", "project_branch_prs"])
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
  const keptKey = `${command}\0${key}`
  const preview = kept.has(command) && directory ? previews.get(keptKey) : undefined
  const current = result?.key === key ? result : preview?.invoke === invoke && preview.data !== undefined ? { key, data: preview.data as T } : undefined

  useEffect(() => {
    if (!directory) return
    let cancelled = false
    const read = invoke<T>(command, JSON.parse(key))
    if (kept.has(command)) {
      const existing = previews.get(keptKey)
      const entry = { invoke, data: existing?.invoke === invoke ? existing.data : undefined }
      previews.delete(keptKey)
      if (previews.size >= 64) previews.delete(previews.keys().next().value!)
      previews.set(keptKey, entry)
      void read.then(data => {
        const text = (data as Partial<TextPreview> | undefined)?.text
        if (typeof text === "string" && text.length > keptTextLimit) previews.delete(keptKey)
        else entry.data = data
      }, () => {
        if (previews.get(keptKey) === entry) previews.delete(keptKey)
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
