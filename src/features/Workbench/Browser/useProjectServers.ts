import { invoke, isTauri } from "@tauri-apps/api/core"
import { useEffect, useState } from "react"
import type { FileRoot } from "@/features/Sessions"

/** A dev server listening on this computer from inside a project folder, such as `npm run dev`. */
type ProjectServer = { name: string; url: string; root: FileRoot }

/** How often New tab rechecks, so a server started after the tab opened still appears. */
const refreshMs = 3000

/**
 * Lists local servers started from the project's folders on this computer while `watching` (New tab is showing).
 * Remote checkouts reach the browser through the hub's automatic forwards instead.
 */
export function useProjectServers(roots: readonly FileRoot[] | undefined, watching: boolean) {
  const directories = [...new Set((roots ?? []).filter(root => root.computerId === "local").map(root => root.directory))].sort().join("\n")
  const [servers, setServers] = useState<ProjectServer[]>([])
  useEffect(() => {
    if (!isTauri() || !directories || !watching) return
    let current = true
    let timer: ReturnType<typeof setInterval> | undefined
    const check = () => void invoke<{ directory: string; port: number }[]>("project_listeners", { directories: directories.split("\n") })
      .then(found => {
        if (!current) return
        const next = found.map(({ directory, port }) => ({
          name: directory.split(/[\\/]/).filter(Boolean).at(-1) ?? directory,
          url: `http://localhost:${port}`,
          root: { computerId: "local", directory },
        }))
        setServers(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
      })
      .catch(error => console.warn("Couldn’t list running servers", error))
    const sync = () => {
      clearInterval(timer)
      timer = undefined
      if (document.hidden) return
      check()
      timer = setInterval(check, refreshMs)
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => { current = false; clearInterval(timer); document.removeEventListener("visibilitychange", sync) }
  }, [directories, watching])
  return servers
}
