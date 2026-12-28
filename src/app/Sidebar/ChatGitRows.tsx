import { invoke, isTauri } from "@tauri-apps/api/core"
import type { MouseEvent } from "react"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { WebLink } from "@/components/WebLink"
import { prColor, prIcons } from "@/features/Workbench"
import { pullRequestsForQuery, pullRequestState, useChatGitStatus, type GitQuery } from "./useChatGitStatus"

export type OpenPullRequest = (url: string, root: { computerId: string; directory: string }) => void

/** A modified or middle click opens GitHub in the system browser, as WebLink does; the desktop webview cannot open it. */
function openExternally(event: MouseEvent<HTMLAnchorElement>, url: string) {
  if (!isTauri()) return
  event.preventDefault()
  void invoke("open_external_url", { url }).catch(() => {})
}

function PullRequestRow({ query, url, state, openPullRequest }: { query: GitQuery; url: string; state?: keyof typeof prIcons; openPullRequest?: OpenPullRequest }) {
  const label = url.slice("https://github.com/".length).replace("/pull/", "#")
  return <div className="flex min-w-0 items-center gap-2" title={state ? `${state} pull request` : "Pull request status unavailable"}>
    <Icon icon={prIcons[state ?? "open"]} className={`shrink-0 ${prColor(state)}`} />
    <span className="sr-only">{state ?? "Unknown status"} pull request</span>
    {openPullRequest && query.computerId
      ? <a href={url} className="truncate text-(--file-mention) underline-offset-2 hover:underline" onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) { openExternally(event, url); return }
        event.preventDefault()
        openPullRequest(url, { computerId: query.computerId!, directory: query.directory })
      }} onAuxClick={event => { if (event.button === 1) openExternally(event, url) }}>{label}</a>
      : <WebLink href={url} truncate>{label}</WebLink>}
  </div>
}

export function PullRequestIcon({ path, state }: { path: string; state: keyof typeof prIcons }) {
  const label = `${path} · ${state} pull request`
  return <span role="img" title={label} aria-label={label} className="inline-flex shrink-0">
    <Icon icon={prIcons[state]} size={14} className={`size-3.5 ${prColor(state)}`} />
  </span>
}

/**
 * `known` lists pull request links shown elsewhere, so a branch's own pull requests do not repeat them.
 * `showBranch` names a branch without a pull request.
 */
export function ChatGitRows({ query, visible, openPullRequest, known, showBranch }: { query: GitQuery; visible: boolean; openPullRequest?: OpenPullRequest; known: ReadonlySet<string>; showBranch: boolean }) {
  const status = useChatGitStatus(query)
  if (!visible || (status && status.data === undefined && status.nextRead === 0)) return null
  const { path } = query
  const data = status?.data
  const explicit = path.startsWith("https://github.com/")
  const state = pullRequestState(path, data)
  if (explicit) return <PullRequestRow query={query} url={path} state={state} openPullRequest={openPullRequest} />
  // A branch's own pull requests, which the chat may not have mentioned, replace the plain branch row when this card lists links.
  const own = pullRequestsForQuery(path, data).filter(row => !known.has(row.url))
  if (own.length) return <>{own.map(row => <PullRequestRow key={row.url} query={query} url={row.url} state={row.state} openPullRequest={openPullRequest} />)}</>
  if (!showBranch) return null
  return <div className="flex min-w-0 items-center gap-2" title={state ? `${path} · ${state} PR` : path}>
    {state ? <Icon icon={prIcons[state]} className={`shrink-0 ${prColor(state)}`} /> : <WorkspaceBranch branch="" />}
    <span className="truncate">{path}</span>
    {state && <span className="sr-only">{state} pull request</span>}
  </div>
}
