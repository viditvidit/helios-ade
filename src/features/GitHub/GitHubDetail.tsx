import { useRef, useState } from "react"
import { Add01Icon, MoreHorizontalIcon, RefreshIcon } from "@hugeicons/core-free-icons"
import { DropdownMenu, Popover } from "radix-ui"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { usePreferences } from "@/shared/PreferencesProvider"
import { Button } from "@/components/ui/button"
import { openExternalWebLink, WebLink } from "@/components/WebLink"
import { gitHubItemUrl, type GitHubDetail as ItemDetail, type GitHubDiffLine, type GitHubItem, type GitHubLink, type GitHubScope, type GitHubTarget } from "@/shared/github"
import { GitHubErrorMessage, GitHubInput, GitHubMarkdown } from "./GitHubControls"
import { GitHubActivity, GitHubItemHeader, type SendGitHubWrite } from "./GitHubItemSummary"
import { GitHubPullReview } from "./GitHubPullReview"
import { GitHubWatch, type GitHubWatchControl } from "./GitHubWatch"
import { useGitHubRead, type GitHubGateway } from "./githubClient"
import { useGitHubWrite } from "./useGitHubWrite"

export type GitHubItemActions = {
  work: (link: GitHubLink, item: ItemDetail, scope: GitHubScope, options: { worktree: boolean; line?: GitHubDiffLine; ask?: boolean }) => void
  link?: (link: GitHubLink) => void
  openLinkedChat?: () => void
  watch?: GitHubWatchControl
}

type Props = {
  gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; item: GitHubItem; linkedChatTitle?: string
  actions: GitHubItemActions; select: (item: GitHubItem) => void; refreshList: () => void
}

type ItemAction = "work" | "watch"

function IssueFields({ detail, disabled, send }: { detail: ItemDetail; disabled: boolean; send: SendGitHubWrite }) {
  const [people, setPeople] = useState(detail.assignees.join(", "))
  const [labels, setLabels] = useState(detail.labels)
  const choices = [...new Set([...detail.labelsAvailable, ...detail.labels])]
  const number = detail.number
  const assignees = people.split(",").map(value => value.trim().replace(/^@/, "")).filter(Boolean)
  return <section className="space-y-3 rounded-md border border-border/30 p-3">
    <GitHubInput label="Assignees · GitHub usernames separated by commas" value={people} maxLength={1_500} onChange={event => setPeople(event.target.value)} />
    {choices.length > 0 && <fieldset className="space-y-1"><legend className="text-xs text-muted-foreground">Labels</legend>
      <div className="flex max-h-32 flex-wrap gap-x-3 gap-y-1 overflow-auto">{choices.map(label => <label key={label} className="flex items-center gap-1.5 text-xs">
        <input type="checkbox" checked={labels.includes(label)} onChange={event => setLabels(event.target.checked ? [...labels, label] : labels.filter(value => value !== label))} />{label}
      </label>)}</div></fieldset>}
    <div className="flex flex-wrap gap-2">
      <Button size="xs" variant="outline" className="border-border/30" disabled={disabled || people === detail.assignees.join(", ") && JSON.stringify(labels) === JSON.stringify(detail.labels)}
        onClick={() => void send({ kind: "issue", number, labels, assignees })}>Save assignment and labels</Button>
      <Button size="xs" variant="ghost" disabled={disabled} onClick={() => void send({ kind: "issue", number, state: detail.state === "open" ? "closed" : "open" })}>
        {detail.state === "open" ? "Close issue" : "Reopen issue"}
      </Button>
    </div>
  </section>
}

export function GitHubDetail({ gateway, target, scope, item, actions, select, refreshList, linkedChatTitle }: Props) {
  const { preferences } = usePreferences()
  const [revision, setRevision] = useState(0)
  const [inspected, setInspected] = useState(false)
  const [worktree, setWorktree] = useState(false)
  const [actionError, setActionError] = useState("")
  const [dialog, setDialog] = useState<ItemAction>()
  const [reviewer, setReviewer] = useState("")
  const [reviewersOpen, setReviewersOpen] = useState(false)
  const reviewerTrigger = useRef<HTMLButtonElement>(null)
  const reviewerAnchor = useRef<HTMLButtonElement | null>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const resource = useGitHubRead<ItemDetail>(gateway, { target, scope, action: { kind: "detail", item: item.kind, number: item.number } }, revision)
  const feedback = useGitHubWrite(gateway, target, scope, `${item.kind}:${item.number}`, () => { setRevision(value => value + 1); refreshList() })
  const detail = resource.value
  const disabled = feedback.busy || Boolean(feedback.pending || resource.issue) || resource.refreshing
  function refresh() { setRevision(value => value + 1); refreshList(); setInspected(Boolean(feedback.pending)) }
  function openReviewers(anchor: HTMLButtonElement | null) {
    reviewerAnchor.current = anchor
    setActionError("")
    setReviewersOpen(true)
  }
  function act(fn: () => void) {
    try { setActionError(""); fn() } catch (error) { setActionError(error instanceof Error ? error.message : String(error)) }
  }
  if (!detail) return <section className="space-y-3 p-5">
    <GitHubErrorMessage>{resource.issue?.message}</GitHubErrorMessage>
    {resource.loading && <p role="status" className="text-sm text-muted-foreground">Loading GitHub item…</p>}
    {resource.issue && <Button size="xs" variant="outline" className="border-border/30" onClick={refresh}>Retry</Button>}
    {actions.watch && item.kind === "pull" && <GitHubWatch control={actions.watch} target={target} repo={item.repo} number={item.number} open={false} />}
    <WebLink href={gitHubItemUrl(item)} external>Open on GitHub</WebLink>
  </section>

  const link: GitHubLink = { kind: detail.kind, repo: detail.repo, number: detail.number, title: detail.title, hostId: target.hostId, directory: target.directory }
  const workLabel = item.kind === "pull" ? "Work on PR" : "Work on issue"
  function show(next: ItemAction) {
    setActionError("")
    if (next === "work") setWorktree(preferences.gitWorktreeForPullRequests && item.kind === "pull")
    setDialog(next)
  }
  const menu = <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild><Button ref={menuTrigger} size="icon-sm" variant="ghost" aria-label="Actions" title="Actions"><Icon icon={MoreHorizontalIcon} /></Button></DropdownMenu.Trigger>
    <DropdownMenu.Portal><WorkspaceMenu align="end" sideOffset={6} onCloseAutoFocus={event => {
      if (reviewerAnchor.current && reviewerAnchor.current === menuTrigger.current) event.preventDefault()
    }}>
      <DropdownMenu.Item disabled={disabled} onSelect={() => show("work")}>{workLabel}…</DropdownMenu.Item>
      {actions.link && <DropdownMenu.Item disabled={disabled || Boolean(linkedChatTitle)} onSelect={() => act(() => actions.link!(link))}>Link to current chat</DropdownMenu.Item>}
      {detail.pull && <DropdownMenu.Item disabled={disabled || detail.state !== "open"} onSelect={() => openReviewers(menuTrigger.current)}>Request review…</DropdownMenu.Item>}
      {actions.watch && detail.pull && <DropdownMenu.Item onSelect={() => show("watch")}>Watch PR…</DropdownMenu.Item>}
      <DropdownMenu.Separator />
      <DropdownMenu.Item onSelect={() => void openExternalWebLink(gitHubItemUrl(item)).catch(() => setActionError("Couldn’t open GitHub."))}>Open on GitHub</DropdownMenu.Item>
    </WorkspaceMenu></DropdownMenu.Portal>
  </DropdownMenu.Root>
  const toolbar = <>{menu}<Button size="icon-sm" variant="ghost" disabled={resource.refreshing} aria-label="Refresh from GitHub" title="Refresh from GitHub" onClick={refresh}>
    <Icon icon={RefreshIcon} className={resource.refreshing ? "motion-safe:animate-spin" : undefined} />
  </Button></>

  const errors = <>{!dialog && !reviewersOpen && <GitHubErrorMessage>{actionError || feedback.error || resource.issue?.message}</GitHubErrorMessage>}
    {feedback.pending && !feedback.busy && <div className="space-y-2 rounded-md border border-border/30 p-3 text-xs text-muted-foreground" role="status">
      <p>Refresh and inspect the last action before clearing its receipt.</p>
      <Button size="xs" variant="outline" className="border-border/30" disabled={resource.refreshing} onClick={refresh}>Refresh</Button>{" "}
      <Button size="xs" variant="outline" className="border-border/30" disabled={!inspected || resource.loading || Boolean(resource.issue)} onClick={() => void feedback.reconcile()}>I checked the result</Button>
    </div>}</>

  const reviewerButton = detail.state === "open" && <Popover.Trigger asChild>
    <Button ref={reviewerTrigger} size="icon-xs" variant="ghost" aria-label="Add reviewers" title="Add reviewers" disabled={disabled}><Icon icon={Add01Icon} /></Button>
  </Popover.Trigger>

  return <Popover.Root open={reviewersOpen} onOpenChange={open => {
    if (open) openReviewers(reviewerTrigger.current)
    else setReviewersOpen(false)
  }}><section className="@container flex min-h-0 min-w-0 flex-1 flex-col" aria-label={`GitHub item ${detail.number}`}>
    {detail.pull ? <GitHubPullReview gateway={gateway} target={target} scope={scope} detail={detail} anchor={item.anchor} send={feedback.write} disabled={disabled}
      revision={revision} busy={feedback.busy} menu={toolbar} requestReview={reviewerButton} notice={errors} writeError={feedback.error} preferredMethod={preferences.gitMergeMethod}
      linkedChatTitle={linkedChatTitle} openLinkedChat={actions.openLinkedChat}
      ask={() => act(() => actions.work(link, detail, scope, { worktree: false, ask: true }))}
      askLine={line => act(() => actions.work(link, detail, scope, { worktree: false, line }))} /> : <>
      <div className="flex min-h-12 justify-end gap-1 border-b border-border/30 px-4 py-2">{toolbar}</div>
      <div className="min-h-0 overflow-auto">
        <div className="mx-auto max-w-3xl space-y-5 px-5 py-6">
          {errors}<GitHubItemHeader detail={detail} />
          {detail.body ? <GitHubMarkdown text={detail.body} /> : <p className="text-sm text-muted-foreground">No description.</p>}
          <IssueFields key={JSON.stringify([detail.assignees, detail.labels])} detail={detail} disabled={disabled} send={feedback.write} />
          {detail.linked.length > 0 && <div className="space-y-1 text-sm"><h3 className="font-medium">Linked pull requests</h3>
            {detail.linked.map(pr => <Button key={pr.number} className="block h-auto max-w-full wrap-anywhere whitespace-normal text-start" size="xs" variant="link" onClick={() => select(pr)}>#{pr.number} {pr.title}</Button>)}</div>}
          <GitHubActivity detail={detail} anchor={item.anchor} send={feedback.write} disabled={disabled} />
        </div>
      </div>
    </>}
    <Dialog open={Boolean(dialog)} onOpenChange={open => { if (!open) { setActionError(""); setDialog(undefined) } }}>
      <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-md" onCloseAutoFocus={event => { event.preventDefault(); menuTrigger.current?.focus() }}>
        <DialogHeader>
          <DialogTitle>{dialog === "work" ? workLabel : "Watch pull request"}</DialogTitle>
          <DialogDescription>{dialog === "work" ? "Start a chat with this GitHub item attached." : "Run a chat when GitHub reports an update."}</DialogDescription>
        </DialogHeader>
        <GitHubErrorMessage>{actionError || feedback.error}</GitHubErrorMessage>
        {dialog === "work" && <>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={worktree} onChange={event => setWorktree(event.target.checked)} />New worktree</label>
          <DialogFooter><Button size="sm" disabled={disabled} onClick={() => act(() => actions.work(link, detail, scope, { worktree }))}>Start chat</Button></DialogFooter>
        </>}
        {dialog === "watch" && actions.watch && <GitHubWatch key={actions.watch.chatId} control={actions.watch} target={target} scope={scope}
          repo={detail.repo} number={detail.number} open={detail.state === "open"} showForm link={actions.link ? () => actions.link!(link) : undefined} />}
      </DialogContent>
    </Dialog>
    <Popover.Anchor virtualRef={reviewerAnchor} />
    <Popover.Portal><Popover.Content side="bottom" align="end" sideOffset={8} collisionPadding={12} aria-label="Request review"
      onInteractOutside={() => { reviewerAnchor.current = null }}
      onCloseAutoFocus={event => {
        event.preventDefault()
        if (reviewerAnchor.current?.isConnected) reviewerAnchor.current.focus()
        reviewerAnchor.current = null
      }}
      className="z-50 max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1.5rem)] space-y-3 overflow-auto rounded-xl border border-border/30 bg-popover p-3 text-popover-foreground shadow-lg">
      <h3 className="text-sm font-semibold">Request review</h3>
      <GitHubErrorMessage>{feedback.error}</GitHubErrorMessage>
      <form className="space-y-4" onSubmit={event => {
          event.preventDefault()
          const names = reviewer.trim().split(/[\s,]+/).map(value => value.replace(/^@/, "")).filter(Boolean)
          const reviewers = names.filter(value => !value.includes("/"))
          const teams = names.filter(value => value.includes("/"))
          if (!disabled && detail.state === "open" && names.length) void feedback.write({ kind: "reviewers", number: detail.number, reviewers, teams }).then(sent => {
            if (sent) { setReviewer(""); setReviewersOpen(false) }
          })
        }}>
          <GitHubInput label="GitHub usernames or organization/team names" placeholder="@username" autoCapitalize="none" spellCheck={false} value={reviewer} maxLength={1_500} onChange={event => setReviewer(event.target.value)} />
          <p className="text-xs text-muted-foreground">Separate names with spaces or commas.</p>
          <div className="flex justify-end gap-2 border-t border-border/30 pt-3">
            <Button type="button" size="sm" variant="ghost" onClick={() => setReviewersOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm" disabled={disabled || detail.state !== "open" || !reviewer.trim()}>Request review</Button>
          </div>
        </form>
    </Popover.Content></Popover.Portal>
  </section></Popover.Root>
}
