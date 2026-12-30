import type { z } from "zod"
import { cn } from "cn"
import { Icon } from "@/components/ui/icon"
import { gitHubItemStatus, gitHubRefFromUrl, gitHubRefValid, type GitHubRef, type GitHubView } from "@/shared/github"
import { prColor, prIcons, summarizeChecks, useGitHubRead } from "@/features/Workbench"
import { GitHubLink } from "../Transcript/GitHubLink"
import { surface } from "./parts"
import type { generativeUiSchemas as schemas } from "./schemas"
import { useReplyTarget, useVisibleReply } from "./replyTargets"

export function gitHubRef(value: string): GitHubRef | undefined {
  const short = /^([\w.-]+\/[\w.-]+)#([1-9]\d{0,9})$/.exec(value.trim())
  const ref = short ? { repo: short[1].toLowerCase(), number: Number(short[2]) } : gitHubRefFromUrl(value.trim())
  return gitHubRefValid(ref) ? ref : undefined
}

type Item = z.infer<typeof schemas.gitHubItem.props>
type GitHub = NonNullable<ReturnType<typeof useReplyTarget>["github"]>

export function GitHubItemView({ props }: { props: Item }) {
  const { github } = useReplyTarget()
  const { ref, visible, seen } = useVisibleReply()
  const reference = typeof props.ref === "string" ? gitHubRef(props.ref) : undefined
  return <div ref={ref} className={cn(surface, "min-w-0 px-3 py-2.5 [&_a:focus-visible]:ring-2 [&_a:focus-visible]:ring-ring")}>
    {seen && github && reference && "number" in reference
      ? <LiveItem item={props} reference={reference} github={github} visible={visible} />
      : <ItemBody item={props} reference={reference} />}
  </div>
}

function LiveItem({ item, reference, github, visible }: { item: Item; reference: GitHubRef; github: GitHub; visible: boolean }) {
  const { value, error } = useGitHubRead<GitHubView>(github.read, { ...github.route, read: { kind: "item", ref: reference } }, 0,
    view => visible && view?.kind === "pull" && view.state === "open" ? 60_000 : undefined)
  if (error || value?.kind !== "pull") return <ItemBody item={item} reference={reference} />
  const checks = value.pull?.status?.checks
  const detail = !checks ? "Checks unavailable" : checks.length ? summarizeChecks(checks).text : "No checks"
  return <ItemBody item={{ ref: item.ref, title: value.title, detail }} reference={reference} state={gitHubItemStatus(value)} />
}

function ItemBody({ item, reference, state }: { item: Item; reference?: GitHubRef; state?: keyof typeof prIcons }) {
  const label = typeof item.ref === "string" ? item.ref.replace(/^https:\/\/github\.com\//, "").replace(/\/(?:pull|issues)\//, "#") : ""
  return <div className="flex min-w-0 items-start gap-2.5">
    <Icon icon={prIcons[state ?? "open"]} size={16} className={`mt-0.5 shrink-0 ${prColor(state)}`} />
    <div className="min-w-0 wrap-anywhere">
      <p className="text-pretty">{reference ? <GitHubLink reference={reference}>{label}</GitHubLink> : label}{item.title && <span className="font-medium"> · {item.title}</span>}</p>
      {(state || item.detail) && <p className="mt-0.5 text-xs text-muted-foreground text-pretty">
        {state && <><span className={`capitalize ${prColor(state)}`}>{state}</span> · </>}{item.detail}
      </p>}
    </div>
  </div>
}
