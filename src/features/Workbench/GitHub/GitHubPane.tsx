import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowRight01Icon, BubbleChatAddIcon, GitCommitIcon, PencilEdit01Icon, ReloadIcon, ViewIcon } from "@hugeicons/core-free-icons"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { WebLink } from "@/components/WebLink"
import { SessionTime } from "@/features/Sessions"
import type { WorkbenchTab } from "@/features/Sessions"
import { gitHubItemStatus, gitHubRefUrl, type GitHubActivity as Entry, type GitHubFile, type GitHubItemStatus, type GitHubItemView, type GitHubPage, type GitHubRef, type GitHubRoute, type GitHubView, type GitHubWatch } from "@/shared/github"
import { DiffCounts } from "../Git/DiffCounts"
import { prColor, prIcons } from "../Git/pullRequestStatus"
import { GitHubActivity } from "./GitHubActivity"
import { GitHubFiles } from "./GitHubFiles"
import { GitHubLabels } from "./GitHubLabels"
import { CopyButton } from "@/components/CopyButton"
import { ChecksIndicator } from "./PullChecks"
import { PullReviewForm } from "./PullReviewForm"
import { PullStatusCard } from "./PullStatusCard"
import { GitHubMarkdown, LoadGitHubImage } from "./GitHubMarkdown"
import { chatReference, useGitHubDraft, GitHubActions, GitHubCommentForm, GitHubEditForm, GitHubReactions, GitHubStateButton, GitHubTitle, quoted, useGitHubEdit, useGitHubWrite } from "./GitHubWrites"
import { readGitHubImage, useGitHubRead, type ReadGitHub } from "./githubCache"

type Tab = Extract<WorkbenchTab, { kind: "github" }>

const prViewTab = "h-7 bg-secondary px-3 text-xs"
/** An open pull request is re-read this often; unchanged reads leave the pane untouched. */
const pollMs = 60_000

/** Turns the chat's watch on this pull request on or off. While it is on, Helios wakes the chat's agent when CI fails, the branch conflicts, or someone else comments. */
function PullWatch({ route, repo, number, read, revision, reload }: { route: GitHubRoute; repo: string; number: number; read: ReadGitHub; revision: number; reload: () => void }) {
  const watch = useGitHubRead<GitHubWatch | null>(read, { ...route, read: { kind: "watch", repo, number } }, revision)
  const send = useGitHubWrite(read, route, reload)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const on = watch.value?.state === "watching"
  async function toggle() {
    setBusy(true); setError(undefined)
    try { await send({ kind: "watch", repo, number, enabled: !on }) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setBusy(false) }
  }
  const note = error ?? watch.value?.note
  const hint = "Wake this chat’s agent when CI fails, the branch conflicts, or someone comments. Polls GitHub every 30 s and can start up to 8 unattended turns using this chat’s account allowance or incurring API charges."
  const hintId = `watch-hint-${repo}-${number}`
  return <>
    <Button size="xs" variant="ghost" aria-pressed={on} aria-describedby={hintId} disabled={busy || (!watch.value && watch.loading)} onClick={() => void toggle()}
      title={on ? "Stop watching this pull request" : hint}
      className={on ? "text-foreground" : "text-muted-foreground"}><Icon icon={ViewIcon} size={14} />{on ? "Watching" : "Watch"}</Button>
    <span id={hintId} className="sr-only">{hint}</span>
    {note && <span role={error ? "alert" : "status"} className={`max-w-64 truncate text-xs ${error ? "text-destructive" : "text-muted-foreground"}`} title={note}>{note}</span>}
  </>
}

/** The Helios mark in gray, centered in the tab, while GitHub has nothing to show yet. */
export function GitHubLoading() {
  return <div role="status" aria-label="Opening from GitHub" className="m-auto grid place-items-center p-6">
    <HeliosMark cubesOnly size={36} decorative loading monochrome />
  </div>
}

type Files = GitHubPage<GitHubFile>

// Each page reads through the cache, and every loaded page feeds one review list so file headers stay sticky.
function FilesPage({ visible, route, view, read, page, revision, loaded, failed }: {
  visible: boolean; route: GitHubRoute; view: GitHubItemView; read: ReadGitHub; page: number; revision: number; loaded: (page: Files) => void; failed: (error: string) => void
}) {
  const result = useGitHubRead<Files>(read, { ...route, read: { kind: "files", repo: view.repo, number: view.number, page } }, revision, visible && view.state === "open" ? pollMs : undefined)
  useEffect(() => { if (result.value) loaded(result.value) }, [result.value]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (result.error) failed(result.error) }, [result.error]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

const PullFiles = memo(function PullFiles(props: { visible: boolean; route: GitHubRoute; view: GitHubItemView; read: ReadGitHub; revision: number }) {
  const [pages, setPages] = useState<(Files | undefined)[]>([undefined])
  const [error, setError] = useState<string>()
  const last = pages.at(-1)
  const files = useMemo(() => pages.flatMap(page => page?.rows ?? []), [pages])
  const loadMore = useCallback(() => {
    setError(undefined)
    setPages(current => [...current, undefined])
  }, [])
  return <>
    {pages.map((_, index) => <FilesPage key={index} {...props} page={index + 1} failed={setError}
      loaded={value => setPages(current => current[index] === value ? current : current.map((page, i) => i === index ? value : page))} />)}
    {!pages[0] ? error ? <p role="alert" className="p-3 text-sm text-destructive">{error}</p> : <GitHubLoading /> :
      <GitHubFiles files={files} more={last?.more} loading={!last} loadMore={loadMore} />}
    {pages[0] && error && <p role="alert" className="px-3 pb-2 text-xs text-destructive">{error}</p>}
  </>
})

/** One commit's description and files, read through the cache and shown with the same review controls as Files. */
function CommitFiles({ route, repo, sha, read, revision }: { route: GitHubRoute; repo: string; sha: string; read: ReadGitHub; revision: number }) {
  const result = useGitHubRead<GitHubView>(read, { ...route, read: { kind: "item", ref: { repo, sha } } }, revision)
  const commit = result.value?.kind === "commit" ? result.value : undefined
  if (!commit) return result.error ? <p role="alert" className="p-3 text-sm text-destructive wrap-anywhere">{result.error}</p> : <GitHubLoading />
  return <>
    {commit.body && <p className="px-4 pt-2 pb-3 text-xs whitespace-pre-wrap text-muted-foreground wrap-anywhere">{commit.body}</p>}
    <GitHubFiles files={commit.files} />
  </>
}

/**
 * The PR's latest 100 commits, newest first, as accordions. A row shows its title, then author, hash, age, and line totals.
 * Opening a row loads that commit's files with their find, wrap, and fold controls.
 */
function PullCommits({ route, view, read, revision }: { route: GitHubRoute; view: GitHubItemView; read: ReadGitHub; revision: number }) {
  const commits = useMemo(() => view.activity.filter(entry => entry.kind === "commit" && entry.sha).reverse(), [view.activity])
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const panel = useId()
  if (!commits.length) return <p className="p-4 text-sm text-muted-foreground">No commits to show.</p>
  const toggle = (sha: string) => setExpanded(current => {
    const next = new Set(current)
    if (!next.delete(sha)) next.add(sha)
    return next
  })
  return <ul aria-label="Commits" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
    {commits.map(commit => {
      const sha = commit.sha!
      const open = expanded.has(sha)
      return <li key={commit.id} className="border-b border-border/30">
        <button type="button" aria-expanded={open} aria-controls={open ? `${panel}-${sha}` : undefined} onClick={() => toggle(sha)}
          className="sticky top-0 z-30 flex w-full min-w-0 items-center gap-2 bg-(--settings-surface) px-3 py-2 text-start text-xs text-muted-foreground select-none hover:bg-muted focus-visible:bg-muted">
          <Icon icon={ArrowRight01Icon} size={12} className={`shrink-0 ${open ? "rotate-90" : "rtl:rotate-180"}`} />
          <span className="min-w-0 flex-1 text-sm text-foreground wrap-anywhere">{commit.body || "Commit"}</span>
          <span className="max-w-32 shrink-0 truncate" title={commit.author}>{commit.author}</span>
          <code className="shrink-0" title={sha}>{sha.slice(0, 7)}</code>
          <SessionTime timestamp={Date.parse(commit.at)} />
          {commit.additions !== undefined && commit.deletions !== undefined &&
            <DiffCounts label="Commit" additions={commit.additions} deletions={commit.deletions} compact />}
        </button>
        {open && <div id={`${panel}-${sha}`} className="border-t border-border/30 [&_section:last-of-type]:border-b-0">
          <CommitFiles route={route} repo={view.repo} sha={sha} read={read} revision={revision} />
        </div>}
      </li>
    })}
  </ul>
}

type Props = {
  visible: boolean
  tab: Tab; projectId: string; read: ReadGitHub; open: (ref: GitHubRef) => void; rename: (title: string, pull: boolean, status: GitHubItemStatus | undefined) => void
  addToChat?: (text: string) => void
}

/**
 * The workbench passes fresh callbacks on every render, and it renders on every composer keystroke and streamed token.
 * Stable wrappers let the memoized pane skip those renders, so scrolling is not interrupted by re-rendering every diff.
 */
export default function GitHubPane(props: Props) {
  const latest = useRef(props)
  useLayoutEffect(() => { latest.current = props })
  const open = useCallback((ref: GitHubRef) => latest.current.open(ref), [])
  const rename = useCallback<Props["rename"]>((title, pull, status) => latest.current.rename(title, pull, status), [])
  const addToChat = useCallback((text: string) => latest.current.addToChat?.(text), [])
  return <GitHubPaneView visible={props.visible} tab={props.tab} projectId={props.projectId} read={props.read} open={open} rename={rename} addToChat={props.addToChat ? addToChat : undefined} />
}

const GitHubPaneView = memo(function GitHubPaneView({ visible, tab, projectId, read, open, rename, addToChat }: Props) {
  const [revision, setRevision] = useState(0)
  const [section, setSection] = useState("summary")
  // Commits load on first visit, then stay mounted so switching back keeps the selection and scroll.
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set(["summary", "files"]))
  const [comment, setComment] = useGitHubDraft(`${tab.id}:comment`)
  const description = useGitHubEdit(`${tab.id}:edit:item`)
  const taskEdits = useRef<{ source: string; body: string; queue: Promise<unknown> }>(undefined)
  const commentBox = useRef<HTMLDivElement>(null)
  const route: GitHubRoute = useMemo(() => ({ projectId, threadId: tab.threadId, hostId: tab.root.computerId, directory: tab.root.directory }), [projectId, tab.threadId, tab.root.computerId, tab.root.directory])
  const { hostId, directory } = route
  const loadImage = useCallback((url: string) => readGitHubImage(read, { projectId, threadId: tab.threadId, hostId, directory }, url), [read, projectId, tab.threadId, hostId, directory])
  // Open items re-read every minute so new comments appear; a merged or closed one stops polling.
  const [polling, setPolling] = useState(true)
  const result = useGitHubRead<GitHubView>(read, { ...route, read: { kind: "item", ref: tab.ref } }, revision, visible && polling ? pollMs : undefined)
  const view = result.value
  const settled = view !== undefined && view.kind !== "choose" && (view.kind === "commit" || view.state !== "open")
  useEffect(() => setPolling(!settled), [settled])
  const status = view && view.kind !== "choose" && view.kind !== "commit" ? gitHubItemStatus(view) : undefined
  const title = view && view.kind !== "choose" ? `${view.kind === "commit" ? view.sha.slice(0, 7) : `#${view.number}`} ${view.title}` : undefined
  const isPull = view?.kind === "pull"
  useEffect(() => { if (title) rename(title, isPull, isPull ? status : undefined) }, [title, isPull, status]) // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(() => setRevision(value => value + 1), [])
  const send = useGitHubWrite(read, route, reload)
  const itemView = view && view.kind !== "choose" && view.kind !== "commit" ? view : undefined
  const liveItem = useRef({ itemView, send, addToChat })
  useLayoutEffect(() => { liveItem.current = { itemView, send, addToChat } })
  const toggleTask = useCallback((offset: number, checked: boolean) => {
    const { itemView: item, send: write } = liveItem.current
    if (!item) return Promise.reject(new Error("Item is unavailable."))
    const pending = taskEdits.current?.source === item.body ? taskEdits.current : { source: item.body, body: item.body, queue: Promise.resolve() as Promise<unknown> }
    const marker = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)[ xX]\]/.exec(pending.body.slice(offset))
    if (!marker) return Promise.reject(new Error("This task changed on GitHub. Refresh and try again."))
    const at = offset + marker[1].length
    const body = `${pending.body.slice(0, at)}${checked ? "x" : " "}${pending.body.slice(at + 1)}`
    const queue = pending.queue.catch(() => {}).then(() => write({ kind: "edit", repo: item.repo, number: item.number, target: "item", body }))
    taskEdits.current = { source: item.body, body, queue }
    queue.catch(() => { if (taskEdits.current?.queue === queue) taskEdits.current = undefined })
    return queue
  }, [])
  const actions = useMemo(() => ({
    send: (write: Parameters<typeof send>[0]) => liveItem.current.send(write),
    edit: (entry: Entry, body: string) => {
      const { itemView: item, send: write } = liveItem.current
      return item && (entry.kind === "comment" || entry.kind === "inline" || entry.kind === "review")
        ? write({ kind: "edit", repo: item.repo, number: item.number, target: entry.kind, commentId: entry.commentId, body })
        : Promise.reject(new Error("This message can’t be edited."))
    },
    remove: (entry: Entry) => {
      const { itemView: item, send: write } = liveItem.current
      return item && (entry.kind === "comment" || entry.kind === "inline")
        ? write({ kind: "delete", repo: item.repo, target: entry.kind, commentId: entry.commentId! })
        : Promise.reject(new Error("This message can’t be deleted."))
    },
    quote: (entry: Entry) => {
      setComment(current => `${current.trim() ? `${current.trimEnd()}\n\n` : ""}${quoted(entry)}\n\n`)
      setSection("summary")
      requestAnimationFrame(() => {
        commentBox.current?.scrollIntoView({ block: "nearest" })
        commentBox.current?.querySelector("textarea")?.focus({ preventScroll: true })
      })
    },
    draftKey: tab.id,
    addToChat: addToChat ? (commentUrl: string) => {
      const { itemView: item, addToChat: append } = liveItem.current
      if (item) append?.(chatReference(item, commentUrl))
    } : undefined,
  }), [tab.id, addToChat, setComment])

  const url = gitHubRefUrl(view && view.kind !== "choose" ? { ...tab.ref, repo: view.repo } : tab.ref, view?.kind === "pull" ? "pull" : undefined)
  const toolbar = <div className="flex flex-wrap items-center gap-1">
    {view && view.kind !== "choose" && view.kind !== "commit" && addToChat && (view.kind === "pull"
      ? <IconButton size="icon-xs" label="Add to chat" title="Add to chat" className="text-muted-foreground"
          onClick={() => addToChat(chatReference(view))}><Icon icon={BubbleChatAddIcon} /></IconButton>
      : <Button size="xs" variant="ghost" className="text-muted-foreground"
          onClick={() => addToChat(chatReference(view))}><Icon icon={BubbleChatAddIcon} />Add to chat</Button>)}
    {view?.kind === "pull" && view.state === "open" && <PullWatch route={route} repo={view.repo} number={view.number} read={read} revision={revision} reload={reload} />}
    <IconButton size="icon-xs" label="Refresh" title="Refresh" disabled={result.loading} onClick={reload}>
      <Icon icon={ReloadIcon} size={13} className={result.loading && view ? "motion-safe:animate-spin" : undefined} /></IconButton>
    {url && view?.kind !== "pull" && <span className="text-xs"><WebLink href={url}>Open on GitHub</WebLink></span>}
    {view?.kind === "pull" && <span className={`ms-1 inline-flex items-center gap-1 text-sm font-semibold capitalize ${prColor(status)}`}>
      {status && <Icon icon={prIcons[status]} size={15} />}{status ?? view.state}
    </span>}
  </div>

  if (!view && !result.error) return <GitHubLoading />
  if (!view) return <div className="space-y-2 p-4 text-sm">
    <p role="alert" className="wrap-anywhere text-destructive">{result.error}</p>
    {toolbar}
  </div>
  if (view.kind === "choose") return <div className="space-y-2 p-4 text-sm" role="group" aria-label="Choose the repository for this reference">
    <p className="text-muted-foreground">This checkout has several GitHub remotes. Choose the repository for {"sha" in tab.ref ? "this commit" : `#${tab.ref.number}`}.</p>
    {view.repos.map(repo => <Button key={repo} size="sm" variant="outline" className="me-2 border-border/30" onClick={() => open({ ...tab.ref, repo })}>{repo}</Button>)}
  </div>

  const header = <header className={`shrink-0 space-y-1.5 bg-(--settings-surface) px-4 py-3 select-none ${view.kind === "pull" ? "" : "border-b border-border/30"}`}>
    <div className="flex flex-wrap items-start justify-end gap-x-2 gap-y-1">
      <GitHubTitle item={view.kind === "commit" ? { repo: view.repo, number: 0, title: view.title } : view}>
        {view.title} <span className="font-normal text-muted-foreground">{view.kind === "commit" ? view.sha.slice(0, 7) : `#${view.number}`}</span>
        {view.kind === "pull" && url && <span className="ms-2 text-xs font-medium whitespace-nowrap"><WebLink href={url}>Open on GitHub</WebLink></span>}
      </GitHubTitle>
      {toolbar}
    </div>
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {view.kind === "pull" ? view.pull && <span className="inline-flex min-w-0 items-center gap-1">
        <code className="wrap-anywhere">{view.pull.headRef} → {view.pull.baseRef}</code>
        <CopyButton text={view.pull.headRef} content="branch name" />
        {view.pull.status && <ChecksIndicator checks={view.pull.status.checks} />}
      </span> : <>
        {view.kind === "commit" ? <Icon icon={GitCommitIcon} size={13} /> : <span className={`font-medium capitalize ${prColor(status)}`}>{view.state}</span>}
        <span className="wrap-anywhere">{view.repo}</span>
      </>}
      <span className="wrap-anywhere">{view.author}</span>
      <SessionTime timestamp={Date.parse(view.kind === "commit" ? view.at ?? "" : view.createdAt)} trailing />
    </p>
    {result.error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{result.error}</p>}
    {view.kind !== "commit" && <GitHubLabels labels={view.labels} />}
  </header>

  if (view.kind === "commit") return <LoadGitHubImage.Provider value={loadImage}><div className="flex min-h-0 flex-1 flex-col">
    {header}
    {view.body && <div className="border-b border-border/30 px-4 py-3"><GitHubMarkdown text={view.body} open={open} /></div>}
    <GitHubFiles files={view.files} />
  </div></LoadGitHubImage.Provider>

  const summary = <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-y-contain px-4 py-4 [overflow-anchor:none] [scrollbar-gutter:stable]">
    {view.kind === "pull" && view.state === "open" && view.pull?.status && <PullStatusCard visible={visible} view={view} status={view.pull.status} send={send} reload={reload} />}
    <div className="space-y-2 rounded-lg border border-border/30 bg-card p-3">
      {view.kind === "pull" && <p className="text-xs text-muted-foreground wrap-anywhere">{view.repo}</p>}
      {view.canEdit && description.editing
        ? <GitHubEditForm label="Edit description" edit={description} save={body => send({ kind: "edit", repo: view.repo, number: view.number, target: "item", body })} />
        : view.body ? <GitHubMarkdown text={view.body} open={open} toggleTask={view.canEdit ? toggleTask : undefined} /> : <p className="text-sm text-muted-foreground">No description provided.</p>}
      {((view.nodeId && view.reactions) || (view.canEdit && !description.editing)) && <div className="flex flex-wrap items-center gap-1">
        {view.nodeId && view.reactions && <GitHubReactions subjectId={view.nodeId} groups={view.reactions} />}
        {view.canEdit && !description.editing && <Button size="xs" variant="ghost" className="ms-auto text-muted-foreground"
          onClick={() => description.start(view.body)}><Icon icon={PencilEdit01Icon} />Edit</Button>}
        {view.canEdit && !description.editing && view.state !== "merged" && <GitHubStateButton item={view} />}
      </div>}
    </div>
    <section className="space-y-3" aria-label="Conversation">
      <h3 className="text-sm font-semibold">Conversation</h3>
      <GitHubActivity activity={view.activity} repo={view.repo} number={view.number} anchor={"anchor" in tab.ref ? tab.ref.anchor : undefined} open={open} />
    </section>
    <div ref={commentBox}>
      <GitHubCommentForm label={`Comment on this ${view.kind === "pull" ? "pull request" : "issue"}`} value={comment} setValue={setComment}
        submit={body => send({ kind: "comment", repo: view.repo, number: view.number, body })} />
      {view.kind === "pull" && view.state === "open" && <div className="mt-3"><PullReviewForm repo={view.repo} number={view.number} draftKey={tab.id} send={send} /></div>}
    </div>
  </div>
  return <LoadGitHubImage.Provider value={loadImage}><GitHubActions.Provider value={actions}>
    {view.kind === "issue" ? <div className="flex min-h-0 flex-1 flex-col">{header}{summary}</div> :
    <Tabs value={section} onValueChange={next => { setSection(next); setVisited(current => current.has(next) ? current : new Set([...current, next])) }} className="isolate min-h-0 flex-1 gap-0 overflow-hidden">
      <div className="relative z-10 shrink-0 border-b border-border/30 bg-(--settings-surface)">
        {header}
        <TabsList className="w-full flex-wrap gap-1.5 px-4 pb-2" aria-label="Pull request views">
          <TabsTrigger className={prViewTab} value="summary">Summary</TabsTrigger>
          <TabsTrigger className={prViewTab} value="files">
            Files {view.pull && <>
              <span className="text-muted-foreground tabular-nums">{view.pull.changes}</span>
              <DiffCounts label="Pull request" additions={view.pull.additions} deletions={view.pull.deletions} compact />
            </>}
          </TabsTrigger>
          <TabsTrigger className={prViewTab} value="commits">
            Commits {view.pull ? <span className="text-muted-foreground tabular-nums">{view.pull.commits}</span> : null}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="summary" forceMount className="isolate flex min-h-0 flex-col overflow-hidden data-[state=inactive]:hidden">{summary}</TabsContent>
      <TabsContent value="files" forceMount className="isolate flex min-h-0 flex-col overflow-hidden data-[state=inactive]:hidden">
        <PullFiles visible={visible} route={route} view={view} read={read} revision={revision} />
      </TabsContent>
      {visited.has("commits") && <TabsContent value="commits" forceMount className="isolate flex min-h-0 flex-col overflow-hidden data-[state=inactive]:hidden">
        <PullCommits route={route} view={view} read={read} revision={revision} />
      </TabsContent>}
    </Tabs>}
  </GitHubActions.Provider></LoadGitHubImage.Provider>
})
