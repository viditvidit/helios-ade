import type { WorkspaceAccess } from "@/shared/hosts"
import { useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { useCallback, useEffect, useRef, useState } from "react"

export type TextPreview = { text: string | null; truncated: boolean }
type ReadResult<T> = { key: string } & ({ data: T } | { error: string })
type ReadOptions = { staged?: boolean; untracked?: boolean; previousPath?: string; fullContext?: boolean }

// Only file previews survive tab and chat unmounts. The native read caps each at 128 KB.
const previews = new Map<string, { invoke: WorkspaceAccess["invoke"]; revision?: number; read: Promise<unknown>; data?: unknown }>()

export function useProjectRead<T>(command: string, directory: string | undefined, path = "", options?: ReadOptions, refreshKey?: number, access?: WorkspaceAccess) {
  const inherited = useWorkspaceAccess()
  const { invoke, id: scope } = access ?? inherited
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  const [result, setResult] = useState<ReadResult<T>>()
  const key = JSON.stringify({ directory, path, scope, ...options })
  const lastRefresh = useRef(revision)
  const preview = command === "project_file" && directory ? previews.get(key) : undefined
  const current = result?.key === key ? result : preview?.invoke === invoke && preview.data !== undefined ? { key, data: preview.data as T } : undefined

  useEffect(() => {
    if (!directory) return
    let cancelled = false
    const existing = command === "project_file" ? previews.get(key) : undefined
    let read: Promise<T>
    if (existing?.invoke === invoke && existing.revision === refreshKey && lastRefresh.current === revision) {
      read = existing.read as Promise<T>
    } else {
      read = invoke<T>(command, JSON.parse(key))
      if (command === "project_file") {
        previews.delete(key)
        if (previews.size >= 64) previews.delete(previews.keys().next().value!)
        previews.set(key, { invoke, revision: refreshKey, read })
        void read.then(data => {
          const entry = previews.get(key)
          if (entry?.read === read) entry.data = data
        }, () => { if (previews.get(key)?.read === read) previews.delete(key) })
      }
    }
    lastRefresh.current = revision
    read
      .then((data) => { if (!cancelled) setResult({ key, data }) })
      .catch((error: unknown) => { if (!cancelled) setResult({ key, error: String(error) }) })
    return () => { cancelled = true }
  }, [command, directory, key, revision, refreshKey, invoke])

  return {
    data: current && "data" in current ? current.data : undefined,
    error: current && "error" in current ? current.error : undefined,
    refresh,
    revision,
  }
}
