import { useId, useState } from "react"
import { AlertCircleIcon, ArrowRight01Icon, CheckmarkCircle02Icon, MinusSignCircleIcon, ReloadIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { WebLink } from "@/components/WebLink"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import type { GitHubCheck, GitHubWrite } from "@/shared/github"

const order: GitHubCheck["state"][] = ["failure", "pending", "success", "neutral"]
const words: Record<GitHubCheck["state"], string> = { failure: "failed", pending: "running", success: "passed", neutral: "skipped" }

/** "2 failed, 5 passed" with the worst state first, and that worst state. */
export function summarizeChecks(checks: GitHubCheck[]) {
  const counts = order.flatMap(state => {
    const count = checks.filter(check => check.state === state).length
    return count ? [`${count} ${words[state]}`] : []
  })
  return { text: `${checks.length === 1 ? "1 check" : `${checks.length} checks`}: ${counts.join(", ")}`, worst: order.find(state => checks.some(check => check.state === state))! }
}

/** The worst check state as one icon for the PR header, naming the counts for pointer and screen reader. */
export function ChecksIndicator({ checks }: { checks: GitHubCheck[] }) {
  if (!checks.length) return null
  const { text, worst } = summarizeChecks(checks)
  return <span role="img" aria-label={text} title={text} className="inline-flex items-center"><CheckIcon state={worst} /></span>
}

function CheckIcon({ state }: { state: GitHubCheck["state"] }) {
  if (state === "pending") return <HeliosMark cubesOnly size={13} decorative loading monochrome />
  return <Icon size={14} icon={state === "success" ? CheckmarkCircle02Icon : state === "failure" ? AlertCircleIcon : MinusSignCircleIcon}
    className={`shrink-0 ${state === "success" ? "text-(--success)" : state === "failure" ? "text-destructive" : "text-muted-foreground"}`} />
}

/**
 * The head commit's checks as one summary line that opens the full list, failures first.
 * **Re-run failed jobs** re-runs each failed Actions workflow run once; other check providers keep their Details link.
 */
export function PullChecks({ repo, checks, canRerun, send }: { repo: string; checks: GitHubCheck[]; canRerun: boolean; send: (write: GitHubWrite) => Promise<unknown> }) {
  const [open, setOpen] = useState(() => checks.some(check => check.state === "failure"))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  const list = useId()
  if (!checks.length) return null
  const { text, worst } = summarizeChecks(checks)
  const sorted = [...checks].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))
  const failedRuns = [...new Set(checks.flatMap(check => check.state === "failure" && check.runId ? [check.runId] : []))]

  async function rerun() {
    setBusy(true); setMessage(undefined)
    try {
      for (const runId of failedRuns) await send({ kind: "rerun", repo, runId })
      setMessage({ text: "Failed jobs are running again." })
    } catch (error) { setMessage({ text: error instanceof Error ? error.message : String(error), error: true }) }
    finally { setBusy(false) }
  }

  return <div className="space-y-1.5">
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="xs" variant="ghost" aria-expanded={open} aria-controls={list} className="-ms-1.5 min-w-0 text-muted-foreground" onClick={() => setOpen(value => !value)}>
        <Icon icon={ArrowRight01Icon} size={12} className={open ? "rotate-90" : "rtl:rotate-180"} />
        <CheckIcon state={worst} /><span className="truncate">{text}</span>
      </Button>
      {canRerun && failedRuns.length > 0 && <Button size="xs" variant="ghost" className="ms-auto text-muted-foreground" disabled={busy} onClick={() => void rerun()}>
        <Icon icon={ReloadIcon} size={13} className={busy ? "motion-safe:animate-spin" : undefined} />Re-run failed jobs</Button>}
    </div>
    {open && <ul id={list} aria-label="Checks" className="max-h-56 space-y-0.5 overflow-y-auto overscroll-contain ps-1">
      {sorted.map((check, index) => <li key={`${check.name}-${index}`} className="flex min-w-0 items-center gap-2 py-0.5 text-xs">
        <CheckIcon state={check.state} /><span className="sr-only">{words[check.state]}</span>
        <span className="min-w-0 flex-1 truncate" title={check.name}>{check.name}</span>
        {check.url && <WebLink href={check.url}>Details</WebLink>}
      </li>)}
    </ul>}
    {message && <p role={message.error ? "alert" : "status"} className={`wrap-anywhere text-xs ${message.error ? "text-destructive" : "text-muted-foreground"}`}>{message.text}</p>}
  </div>
}
