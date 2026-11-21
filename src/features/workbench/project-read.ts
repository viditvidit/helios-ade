import type { WorkspaceAccess } from "@/shared/hosts"
import { useWorkspaceAccess } from "@/features/hub/workspace-access"
import { useCallback, useEffect, useState } from "react"

export type TextPreview = { text: string | null; truncated: boolean }
type ReadResult<T> = { key: string } & ({ data: T } | { error: string })
type ReadOptions = { staged?: boolean; untracked?: boolean; previousPath?: string; fullContext?: boolean }

export function useProjectRead<T>(command: string, directory: string | undefined, path = "", options?: ReadOptions, refreshKey?: number, access?: WorkspaceAccess) {
  const inherited = useWorkspaceAccess()
  const { invoke, id: scope } = access ?? inherited
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  const [result, setResult] = useState<ReadResult<T>>()
  const key = JSON.stringify({ directory, path, scope, ...options })
  const current = result?.key === key ? result : undefined

  useEffect(() => {
    if (!directory) return
    let cancelled = false
    invoke<T>(command, JSON.parse(key))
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
