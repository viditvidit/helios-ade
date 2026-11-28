import { invoke, isTauri } from "@tauri-apps/api/core"
import type { MouseEvent } from "react"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { WebLink } from "@/components/WebLink"
import { prColor, prIcons } from "@/features/Workbench"
import { useChatGitStatus, type GitQuery } from "./useChatGitStatus"

export type OpenPullRequest = (url: string, root: { computerId: string; directory: string }) => void

/** A modified or middle click opens GitHub in the system browser, as WebLink does; the desktop webview cannot open it. */
function openExternally(event: MouseEvent<HTMLAnchorElement>, url: string) {
  if (!isTauri()) return
  event.preventDefault()
  void invoke("open_external_url", { url }).catch(() => {})
}

export function ChatGitRows({ query, visible, iconOnly, openPullRequest }: { query: GitQuery; visible: boolean; iconOnly?: boolean; openPullRequest?: OpenPullRequest }) {
  const status = useChatGitStatus(query)
  if (!visible || (status && status.data === undefined && status.nextRead === 0)) return null
  const { path } = query
  const data = status?.data
  const explicit = path.startsWith("https://github.com/")
  const states = (data?.split("\n") ?? []).flatMap<keyof typeof prIcons>(line => {
    const [branch, state, url] = line.split("\t")
    if (!(explicit ? url === path : branch === path) || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url)) return []
    if (state !== "open" && state !== "closed" && state !== "merged" && state !== "draft") return []
    return [state]
  })
  const state = states.find(state => state === "open" || state === "draft") ?? states[0]
  if (iconOnly) {
    if (!state) return null
    const label = `${path} · ${state} pull request`
    return <span role="img" title={label} aria-label={label} className="inline-flex shrink-0">
      <Icon icon={prIcons[state]} size={14} className={`size-3.5 ${prColor(state)}`} />
    </span>
  }
  const label = path.slice("https://github.com/".length).replace("/pull/", "#")
  if (explicit) return <div className="flex min-w-0 items-center gap-2" title={state ? `${state} pull request` : "Pull request status unavailable"}>
    <Icon icon={prIcons[state ?? "open"]} className={`shrink-0 ${prColor(state)}`} />
    <span className="sr-only">{state ?? "Unknown status"} pull request</span>
    {openPullRequest && query.computerId
      ? <a href={path} className="truncate text-(--file-mention) underline-offset-2 hover:underline" onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) { openExternally(event, path); return }
        event.preventDefault()
        openPullRequest(path, { computerId: query.computerId!, directory: query.directory })
      }} onAuxClick={event => { if (event.button === 1) openExternally(event, path) }}>{label}</a>
      : <WebLink href={path} truncate>{label}</WebLink>}
  </div>
  return <div className="flex min-w-0 items-center gap-2" title={state ? `${path} · ${state} PR` : path}>
    {state ? <Icon icon={prIcons[state]} className={`shrink-0 ${prColor(state)}`} /> : <WorkspaceBranch branch="" />}
    <span className="truncate">{path}</span>
    {state && <span className="sr-only">{state} pull request</span>}
  </div>
}
