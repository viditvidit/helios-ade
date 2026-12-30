import { useEffect, useState } from "react"
import { AlertCircleIcon, CheckmarkCircle02Icon, Clock01Icon, GitMergeIcon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { usePreferences } from "@/shared/PreferencesProvider"
import { PullChecks } from "./PullChecks"
import { gitHubMergeMethods, type GitHubItemView, type GitHubMergeMethod, type GitHubPullStatus, type GitHubWrite } from "@/shared/github"

type Tone = "success" | "warning" | "error" | "neutral"
const toneClass: Record<Tone, string> = { success: "text-(--success)", warning: "text-(--attention)", error: "text-destructive", neutral: "text-muted-foreground" }
const toneIcon = { success: CheckmarkCircle02Icon, warning: AlertCircleIcon, error: AlertCircleIcon, neutral: Clock01Icon }

/** GitHub's merge state as one line. Unknown means GitHub is still working it out. */
function mergeSummary(status: GitHubPullStatus, draft: boolean): { text: string; tone: Tone } {
  if (draft) return { text: "This pull request is still a draft.", tone: "neutral" }
  if (status.mergeable === "CONFLICTING" || status.mergeState === "DIRTY") return { text: "This branch has conflicts to resolve.", tone: "error" }
  switch (status.mergeState) {
    case "BEHIND": return { text: "This branch is behind its base branch.", tone: "warning" }
    case "BLOCKED": return { text: "Branch protection is blocking the merge.", tone: "warning" }
    case "UNSTABLE": return { text: "Some checks didn’t pass. The branch can still merge.", tone: "warning" }
    case "CLEAN": case "HAS_HOOKS": return { text: "Ready to merge.", tone: "success" }
  }
  return { text: "GitHub is checking whether this branch can merge.", tone: "neutral" }
}

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

/**
 * The merge box for an open pull request: GitHub's merge state, its checks, Merge with a method choice, auto-merge,
 * Update branch when the base moved ahead, and the draft toggle.
 * Merging asks for confirmation and merges at the head commit that was read, so a branch that moved is refused.
 */
export function PullStatusCard({ visible, view, status, send, reload }: {
  visible: boolean; view: GitHubItemView; status: GitHubPullStatus; send: (write: GitHubWrite) => Promise<unknown>; reload: () => void
}) {
  const { preferences } = usePreferences()
  const draft = Boolean(view.pull?.draft)
  const [chosen, setChosen] = useState<GitHubMergeMethod>()
  const method = chosen && status.methods.includes(chosen) ? chosen
    : status.methods.includes(preferences.mergeMethod) ? preferences.mergeMethod : status.methods[0]
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean }>()
  // GitHub works out mergeability after the first read, so ask once more shortly after an unknown answer.
  useEffect(() => {
    if (!visible || status.mergeable !== "UNKNOWN") return
    const timer = window.setTimeout(reload, 5_000)
    return () => window.clearTimeout(timer)
  }, [status.mergeable, status.headSha, visible]) // eslint-disable-line react-hooks/exhaustive-deps

  async function run(write: GitHubWrite, done?: string) {
    setBusy(true); setMessage(undefined)
    try {
      const result = await send(write) as { note?: string } | undefined
      setConfirming(false)
      setMessage(result?.note ? { text: result.note } : done ? { text: done } : undefined)
    } catch (error) { setMessage({ text: errorText(error), error: true }) }
    finally { setBusy(false) }
  }

  const summary = mergeSummary(status, draft)
  const conflicted = status.mergeable === "CONFLICTING"
  const behind = status.mergeState === "BEHIND" && status.canUpdateBranch
  const canMerge = status.canMerge && !!method && !draft && !conflicted
  const merge = () => run({ kind: "merge", repo: view.repo, number: view.number, method: method!, sha: status.headSha,
    deleteBranch: preferences.deleteMergedBranch && status.canDeleteHead && !status.deletesBranch })
  return <section aria-label="Merge" className="space-y-2.5 rounded-lg border border-border/30 bg-card p-3 text-sm">
    <p className={`flex items-start gap-2 ${toneClass[summary.tone]}`} role="status">
      <Icon icon={toneIcon[summary.tone]} size={15} className="mt-0.5 shrink-0" />
      <span className="min-w-0 wrap-anywhere">{summary.text}</span>
    </p>
    <PullChecks repo={view.repo} checks={status.checks} canRerun={status.canMerge} send={send} />
    {status.autoMerge && <p className="text-xs text-muted-foreground">Auto-merge is on and will {gitHubMergeMethods[status.autoMerge].toLowerCase()} when requirements are met.</p>}
    {status.canMerge && status.methods.length > 0 && (confirming
      ? <div className="flex flex-wrap items-center gap-1.5">
        <p className="basis-full text-xs">{gitHubMergeMethods[method!]} into <code>{view.pull?.baseRef}</code>?</p>
        <Button size="xs" disabled={busy} onClick={() => void merge()}><Icon icon={GitMergeIcon} />{busy ? "Merging…" : "Confirm merge"}</Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
      </div>
      : <div className="flex flex-wrap items-center gap-1.5">
        <Select value={method} onValueChange={value => setChosen(value as GitHubMergeMethod)} disabled={busy}>
          <SelectTrigger size="sm" aria-label="Merge method" className="h-7 border-border/30 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent position="popper">{status.methods.map(value => <SelectItem key={value} value={value}>{gitHubMergeMethods[value]}</SelectItem>)}</SelectContent>
        </Select>
        <Button size="xs" disabled={busy || !canMerge} onClick={() => { setMessage(undefined); setConfirming(true) }}><Icon icon={GitMergeIcon} />Merge</Button>
        {status.autoMerge ? status.canDisableAutoMerge && <Button size="xs" variant="ghost" disabled={busy}
          onClick={() => void run({ kind: "autoMerge", pullId: status.id, enabled: false }, "Auto-merge is off.")}>Turn off auto-merge</Button>
          : status.canEnableAutoMerge && <Button size="xs" variant="ghost" disabled={busy || !method}
          onClick={() => void run({ kind: "autoMerge", pullId: status.id, method, enabled: true })}>Merge when ready</Button>}
      </div>)}
    {(view.canEdit || behind) && <div className="flex flex-wrap items-center gap-1.5 border-t border-border/30 pt-2">
      {behind && <Button size="xs" variant="ghost" className="text-muted-foreground" disabled={busy}
        onClick={() => void run({ kind: "updateBranch", repo: view.repo, number: view.number, sha: status.headSha }, "GitHub is merging the base branch into this branch.")}>Update branch</Button>}
      {view.canEdit && <Button size="xs" variant={draft ? "secondary" : "ghost"} className={draft ? undefined : "text-muted-foreground"} disabled={busy}
        onClick={() => void run({ kind: "draft", pullId: status.id, draft: !draft })}>{draft ? "Ready for review" : "Convert to draft"}</Button>}
    </div>}
    {message && <p role={message.error ? "alert" : "status"} className={`wrap-anywhere text-xs ${message.error ? "text-destructive" : "text-muted-foreground"}`}>{message.text}</p>}
  </section>
}
