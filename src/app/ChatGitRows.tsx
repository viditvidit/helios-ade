import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { WebLink } from "@/components/WebLink"
import { prColor, prIcons } from "@/features/Workbench/pullRequestStatus"
import { createPortal } from "react-dom"
import { useChatGitStatus, type GitQuery } from "./useChatGitStatus"

export function ChatGitRows({ query, mentioned, container }: { query: GitQuery; mentioned: Set<string>; container: HTMLDivElement | null }) {
  const status = useChatGitStatus(query)
  if (!container || (status && status.data === undefined && status.nextRead === 0)) return null
  const { path } = query
  const data = status?.data
  const explicit = path.startsWith("https://github.com/")
  const matches = (data?.split("\n") ?? []).flatMap(line => {
    const [branch, state, url] = line.split("\t")
    if (!(explicit ? url === path : branch === path) || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url)) return []
    if (state !== "open" && state !== "closed" && state !== "merged" && state !== "draft") return []
    return [{ state: state as keyof typeof prIcons, url }]
  })
  const branchState = (matches.find(pr => pr.state === "open" || pr.state === "draft") ?? matches[0])?.state
  const links = explicit ? [{ url: path, state: matches[0]?.state }] : matches.filter(pr => !mentioned.has(pr.url))
  return createPortal(<>
    {!explicit && <div title={branchState ? `${path} · ${branchState} PR` : path}>
      {branchState ? <Icon icon={prIcons[branchState]} className={prColor(branchState)} /> : <WorkspaceBranch branch="" />}
      <span className="truncate">{path}</span>
      {branchState && <span className="sr-only">{branchState} pull request</span>}
    </div>}
    {links.map(({ url, state }) => <div key={url} title={state ? `${state} pull request` : "Pull request status unavailable"}>
      <Icon icon={prIcons[state ?? "open"]} className={prColor(state)} />
      <span className="sr-only">{state ?? "Unknown status"} pull request</span>
      <WebLink href={url}>{url.slice("https://github.com/".length).replace("/pull/", "#")}</WebLink>
    </div>)}
  </>, container)
}
