import { invoke, isTauri } from "@tauri-apps/api/core"
import { useCallback, useEffect, useState } from "react"
import type { FileRoot } from "@/features/Sessions"

/** A dev server listening on this computer from inside a project folder, such as `npm run dev`. */
export type ProjectServer = { name: string; url: string }

/**
 * Lists local servers started from the project's folders on this computer, for the browser's address suggestions.
 * Remote checkouts reach the browser through the hub's automatic forwards instead.
 */
export function useProjectServers(roots: readonly FileRoot[] | undefined) {
  const directories = [...new Set((roots ?? []).filter(root => root.computerId === "local").map(root => root.directory))].sort().join("\n")
  const [servers, setServers] = useState<ProjectServer[]>([])
  const refresh = useCallback(() => {
    if (!isTauri() || !directories) return
    void invoke<{ directory: string; port: number }[]>("project_listeners", { directories: directories.split("\n") })
      .then(found => setServers(found.map(({ directory, port }) => ({
        name: directory.split(/[\\/]/).filter(Boolean).at(-1) ?? directory,
        url: `http://localhost:${port}`,
      }))))
      .catch(() => setServers([]))
  }, [directories])
  useEffect(refresh, [refresh])
  return { servers, refresh }
}
