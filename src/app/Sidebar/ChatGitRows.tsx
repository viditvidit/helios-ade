import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { WebLink } from "@/components/WebLink"
import { prColor, prIcons } from "@/features/Workbench"
import { useChatGitStatus, type GitQuery } from "./useChatGitStatus"

export function ChatGitRows({ query, visible }: { query: GitQuery; visible: boolean }) {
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
  if (explicit) return <div className="flex min-w-0 items-center gap-2" title={state ? `${state} pull request` : "Pull request status unavailable"}>
    <Icon icon={prIcons[state ?? "open"]} className={`shrink-0 ${prColor(state)}`} />
    <span className="sr-only">{state ?? "Unknown status"} pull request</span>
    <WebLink href={path} truncate checkout={query.checkout}>{path.slice("https://github.com/".length).replace("/pull/", "#")}</WebLink>
  </div>
  return <div className="flex min-w-0 items-center gap-2" title={state ? `${path} · ${state} PR` : path}>
    {state ? <Icon icon={prIcons[state]} className={`shrink-0 ${prColor(state)}`} /> : <WorkspaceBranch branch="" />}
    <span className="truncate">{path}</span>
    {state && <span className="sr-only">{state} pull request</span>}
  </div>
}
