import { useRef, useState, type ReactNode } from "react"
import { ArrowRight01Icon, Message01Icon } from "@hugeicons/core-free-icons"
import { Popover } from "radix-ui"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { WebLink } from "@/components/WebLink"
import { gitHubItemUrl, type GitHubCheck, type GitHubDetail as ItemDetail, type GitHubDiffLine, type GitHubMergeMethod, type GitHubScope, type GitHubTarget } from "@/shared/github"
import { GitHubErrorMessage, GitHubMarkdown, GitHubSelect } from "./GitHubControls"
import { GitHubCommits } from "./GitHubCommits"
import { GitHubFiles } from "./GitHubFiles"
import { GitHubActivity, GitHubItemHeader, type SendGitHubWrite } from "./GitHubItemSummary"
import { GitHubReview, useGitHubReview } from "./GitHubReview"
import { useGitHubPullPrefetch } from "./githubPrefetch"
import { useGitHubRead, type GitHubGateway } from "./githubClient"

type PullTab = "summary" | "files" | "commits"
const mergeLabels: Record<GitHubMergeMethod, string> = { merge: "Merge commit", squash: "Squash and merge", rebase: "Rebase and merge" }

function CheckList({ gateway, target, scope, detail, revision, expanded }: { gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; detail: ItemDetail; revision: number; expanded?: boolean }) {
  const checks = useGitHubRead<GitHubCheck[]>(gateway, { target, scope, action: { kind: "checks", number: detail.number, head: detail.pull!.head } }, revision)
  const passed = checks.value?.filter(check => check.state === "success").length ?? 0
  return <div className="space-y-2">
    <GitHubErrorMessage>{checks.issue?.message}</GitHubErrorMessage>
    {checks.loading && <p role="status" className="text-xs text-muted-foreground">Loading checks…</p>}
    {checks.value?.length ? <details open={expanded}>
      <summary className="cursor-pointer rounded-sm text-xs leading-5">
        {passed === checks.value.length ? <span className="text-(--success)">{passed} passed</span> : `${passed} of ${checks.value.length} passed`}
      </summary>
      <ul className="mt-1 divide-y divide-border/30">{checks.value.map(check => <li key={check.id} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
      {check.url && /^https?:\/\//i.test(check.url) ? <WebLink href={check.url} external>{check.name}</WebLink> : <span>{check.name}</span>}
      <span className={`text-xs capitalize ${check.state === "success" ? "text-(--success)" : check.state === "failure" ? "text-destructive" : "text-muted-foreground"}`}>{check.state.replaceAll("_", " ")}</span>
    </li>)}</ul></details> : checks.value && <p className="text-xs text-muted-foreground">No checks reported</p>}
  </div>
}

export function GitHubPullReview({ gateway, target, scope, detail, anchor, send, disabled, busy, revision, ask, askLine, menu, requestReview, notice, writeError, preferredMethod, linkedChatTitle, openLinkedChat }: {
  gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; detail: ItemDetail; anchor?: string
  send: SendGitHubWrite; disabled: boolean; busy: boolean; revision: number; ask: () => void; askLine: (line: GitHubDiffLine) => void
  menu: ReactNode; requestReview: ReactNode; notice: ReactNode; writeError: string; preferredMethod: "default" | GitHubMergeMethod
  linkedChatTitle?: string; openLinkedChat?: () => void
}) {
  const [tab, setTab] = useState<PullTab>(() => anchor?.startsWith("/files") || anchor?.startsWith("#diff-") ? "files" : anchor?.startsWith("/commits") ? "commits" : "summary")
  const [visited, setVisited] = useState<PullTab[]>([tab])
  const [reviewOpen, setReviewOpen] = useState(false)
  const [confirm, setConfirm] = useState<{ head: string; baseRef: string; method: GitHubMergeMethod }>()
  const lastChanges = useRef<PullTab>(tab === "commits" ? "commits" : "files")
  const mergeButton = useRef<HTMLButtonElement>(null)
  const pull = detail.pull!
  useGitHubPullPrefetch(gateway, target, scope, detail.number, pull.head, pull.base, revision)
  const review = useGitHubReview(JSON.stringify([target.projectId, target.hostId, scope.accountId, detail.repo, detail.number]), pull)
  const method = preferredMethod !== "default" && pull.mergeMethods.includes(preferredMethod) ? preferredMethod : pull.mergeMethods[0]
  const changed = confirm && (confirm.head !== pull.head || confirm.baseRef !== pull.baseRef)
  const mergeable = detail.state === "open" && detail.canPush && pull.mergeable === true && pull.mergeState !== "blocked" && !detail.draft && !pull.mergeQueue
  const draft = Boolean(review.draft.comments.length || review.draft.body || review.draft.event !== "COMMENT")
  const latestReviews = new Map(detail.activity.filter(entry => entry.id.startsWith("review-") && ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(entry.state ?? ""))
    .map(entry => [entry.author, entry.state]))
  const reviewers = [...new Set([...pull.reviewers, ...(pull.reviewerTeams ?? []), ...latestReviews.keys()])]

  function changeTab(next: PullTab) {
    setTab(next)
    setVisited(current => current.includes(next) ? current : [...current, next])
    if (next !== "summary") lastChanges.current = next
    if (next !== "files") review.setMoving(undefined)
  }
  return <>
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-border/30 px-4 py-2">
      <nav aria-label="Pull request sections" className="inline-flex items-center rounded-lg border border-border/30 bg-muted/50 p-0.5">
        <Button size="xs" variant={tab === "summary" ? "secondary" : "ghost"} aria-pressed={tab === "summary"} onClick={() => changeTab("summary")}>Summary</Button>
        <Button size="xs" variant={tab !== "summary" ? "secondary" : "ghost"} aria-pressed={tab !== "summary"} onClick={() => changeTab(lastChanges.current)}>
          Changes
          {pull.additions !== undefined && pull.deletions !== undefined && <span className="flex gap-1 font-mono text-[11px] tabular-nums">
            <span className="text-(--success)">+{pull.additions}</span><span className="text-destructive">−{pull.deletions}</span>
          </span>}
        </Button>
      </nav>
      <div className="flex items-center gap-1.5">
        {menu}
        {detail.state === "open" && <>
          <Popover.Root open={reviewOpen} onOpenChange={setReviewOpen}>
            <Popover.Trigger asChild>
              <Button size="sm" className="border-border/30 rounded-full" variant="outline" disabled={disabled && !draft}>{draft ? "Review draft" : "Review"}</Button>
            </Popover.Trigger>
            <Popover.Portal><Popover.Content side="bottom" align="end" sideOffset={8} collisionPadding={12}
              aria-label="Review pull request"
              className="z-50 max-h-(--radix-popover-content-available-height) w-[460px] max-w-[calc(100vw-1.5rem)] space-y-3 overflow-auto rounded-xl border border-border/30 bg-popover p-4 text-popover-foreground shadow-lg">
              <div>
                <h3 className="text-sm font-semibold">Review pull request</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">#{detail.number} · <code>{pull.head.slice(0, 8)}</code></p>
              </div>
              <GitHubErrorMessage>{writeError}</GitHubErrorMessage>
              <GitHubReview item={detail} model={review} close={() => setReviewOpen(false)} available={!disabled && detail.state === "open"}
                submit={draft => send({ kind: "review", number: detail.number, review: draft }).then(sent => { if (sent) setReviewOpen(false); return sent })}
                move={index => { changeTab("files"); review.setMoving(index); setReviewOpen(false) }} />
            </Popover.Content></Popover.Portal>
          </Popover.Root>
          <Button ref={mergeButton} size="sm" className="rounded-full" disabled={disabled || !mergeable || !method}
            title={pull.mergeQueue ? "This branch uses GitHub’s merge queue." : `GitHub merge status: ${pull.mergeState.replaceAll("_", " ")}`}
            onClick={() => { if (method) setConfirm({ head: pull.head, baseRef: pull.baseRef, method }) }}>Merge…</Button>
        </>}
      </div>
    </div>
    <div className="min-h-0 flex-1 overflow-auto px-5 py-5 @min-[650px]:px-8">
      {notice}
      {visited.includes("summary") && <div hidden={tab !== "summary"}>
        <div className="mx-auto max-w-6xl"><div className="grid gap-6 @min-[650px]:grid-cols-[minmax(0,1fr)_minmax(150px,22%)] @min-[650px]:gap-8">
          <div className="min-w-0 space-y-5">
            <GitHubItemHeader detail={detail} />
            <section className="space-y-2" aria-label="Summary">
              <h3 className="text-base font-semibold">Summary</h3>
              {detail.body ? <GitHubMarkdown text={detail.body.replace(/^\s*#{1,6}\s+Summary[ \t]*\r?\n/i, "")} /> : <p className="text-sm text-muted-foreground">No description.</p>}
            </section>
            <GitHubActivity detail={detail} anchor={anchor} send={send} disabled={disabled} />
          </div>
          <aside className="min-w-0 divide-y divide-border/30 text-sm" aria-label="Pull request details">
            <section className="space-y-2 pb-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">Reviewers</h3>
                {requestReview}
              </div>
              {reviewers.length ? <ul className="space-y-1.5">{reviewers.map(reviewer => {
                const state = pull.reviewers.includes(reviewer) || pull.reviewerTeams?.includes(reviewer) ? "Requested" :
                  latestReviews.get(reviewer) === "APPROVED" ? "Approved" : latestReviews.get(reviewer) === "CHANGES_REQUESTED" ? "Changes requested" : "Dismissed"
                return <li key={reviewer} className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="wrap-anywhere">@{reviewer}</span><span className={`text-xs ${state === "Approved" ? "text-(--success)" : "text-muted-foreground"}`}>{state}</span>
                </li>
              })}</ul> : <p className="text-xs text-muted-foreground">No reviewers</p>}
            </section>
            <section className="space-y-2 py-3">
              <h3 className="text-xs text-muted-foreground">Checks</h3>
              <CheckList gateway={gateway} target={target} scope={scope} detail={detail} revision={revision} expanded={anchor?.startsWith("/checks")} />
              {pull.mergeQueue && <p className="text-xs text-muted-foreground">This branch uses GitHub’s merge queue. <WebLink href={gitHubItemUrl(detail)} external>Open on GitHub</WebLink></p>}
            </section>
            <section className="space-y-2 pt-3">
              {linkedChatTitle && <><h3 className="text-xs text-muted-foreground">Linked chat</h3>
                <Button size="sm" className="w-full justify-start" variant="ghost" onClick={openLinkedChat} disabled={!openLinkedChat}>
                  <Icon icon={Message01Icon} /><span className="min-w-0 flex-1 truncate text-start" title={linkedChatTitle}>{linkedChatTitle}</span><Icon icon={ArrowRight01Icon} />
                </Button></>}
              <Button size="sm" className="border-border/30 w-full justify-start" variant="outline" onClick={ask}><Icon icon={Message01Icon} />Ask about this PR</Button>
            </section>
          </aside>
        </div></div></div>}
        <div hidden={tab === "summary"} className="min-w-0 space-y-3">
          <nav aria-label="Changes sections" className="flex flex-wrap items-center gap-1.5 border-b border-border/30 pb-2">
            <Button size="xs" variant={tab === "files" ? "secondary" : "ghost"} aria-pressed={tab === "files"} onClick={() => changeTab("files")}>Files · {pull.changes}</Button>
            <Button size="xs" variant={tab === "commits" ? "secondary" : "ghost"} aria-pressed={tab === "commits"} onClick={() => changeTab("commits")}>Commits · {pull.commits}</Button>
            <span title={detail.title} className="ms-auto min-w-0 truncate text-xs text-muted-foreground">{detail.repo.split("/")[1]} #{detail.number}</span>
          </nav>
          {visited.includes("commits") && <div hidden={tab !== "commits"}><GitHubCommits initialSha={anchor?.match(/^\/commits\/([a-f0-9]{7,40})(?:#|$)/i)?.[1].toLowerCase()} gateway={gateway} target={target} scope={scope} detail={detail} revision={revision} /></div>}
          {visited.includes("files") && <div hidden={tab !== "files"}><GitHubFiles gateway={gateway} target={target} scope={scope} detail={detail} revision={revision} available={!disabled && !review.stale && detail.state === "open"}
              moving={review.moving !== undefined} onComment={(line, body) => { review.comment(line, body); setReviewOpen(true) }} ask={askLine} canAsk
              markViewed={file => send({ kind: "viewed", number: detail.number, path: file.path, viewed: file.viewed !== "VIEWED", head: pull.head, base: pull.base })} /></div>}
        </div>
    </div>
    <Dialog open={Boolean(confirm)} onOpenChange={open => { if (!open && !busy) setConfirm(undefined) }}>
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={event => {
        if (mergeButton.current && !mergeButton.current.disabled) { event.preventDefault(); mergeButton.current.focus() }
      }}>
        <DialogHeader>
          <DialogTitle>Merge pull request</DialogTitle>
          <DialogDescription>Merge #{detail.number} into {confirm?.baseRef}.</DialogDescription>
        </DialogHeader>
        {confirm && <>
          <GitHubSelect label="Merge method" value={confirm.method} disabled={busy || changed}
            options={pull.mergeMethods.map(method => [method, mergeLabels[method]])}
            onChange={method => setConfirm({ ...confirm, method })} />
          <p className="wrap-anywhere text-xs text-muted-foreground">Commit <code>{confirm.head.slice(0, 8)}</code> · {detail.repo}</p>
          {changed && <p role="alert" className="text-sm text-destructive">The pull request changed. Review the latest commits and confirm again.</p>}
          <DialogFooter>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</Button>
            <Button size="sm" disabled={disabled || changed || !mergeable || !pull.mergeMethods.includes(confirm.method)}
              onClick={() => void send({ kind: "merge", number: detail.number, ...confirm }).then(() => setConfirm(undefined))}>
              {busy ? "Merging…" : "Confirm merge"}
            </Button>
          </DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  </>
}
