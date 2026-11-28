import { useEffect, useRef, useState } from "react"
import { BubbleChatAddIcon, GitCommitIcon, ReloadIcon } from "@hugeicons/core-free-icons"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { WebLink } from "@/components/WebLink"
import { SessionTime } from "@/features/Sessions"
import type { WorkbenchTab } from "@/features/Sessions"
import { gitHubItemStatus, gitHubRefUrl, type GitHubActivity as Entry, type GitHubFile, type GitHubItemStatus, type GitHubItemView, type GitHubPage, type GitHubRef, type GitHubRoute, type GitHubView } from "@/shared/github"
import { DiffCounts } from "../Git/DiffCounts"
import { prColor, prIcons } from "../Git/pullRequestStatus"
import { GitHubActivity } from "./GitHubActivity"
import { GitHubFiles } from "./GitHubFiles"
import { GitHubMarkdown } from "./GitHubMarkdown"
import { chatReference, GitHubActions, GitHubCommentForm, GitHubReactions, quoted, useGitHubWrite } from "./GitHubWrites"
import { useGitHubRead, type ReadGitHub } from "./githubCache"

type Tab = Extract<WorkbenchTab, { kind: "github" }>

const prViewTab = "h-7 bg-secondary px-3 text-xs"

/** The Helios mark in gray, centered in the tab, while GitHub has nothing to show yet. */
export function GitHubLoading() {
  return <div role="status" aria-label="Opening from GitHub" className="m-auto grid place-items-center p-6">
    <HeliosMark cubesOnly size={36} decorative loading monochrome />
  </div>
}

type Files = GitHubPage<GitHubFile>

// Each page reads through the cache, and every loaded page feeds one review list so file headers stay sticky.
function FilesPage({ route, view, read, page, revision, loaded, failed }: {
  route: GitHubRoute; view: GitHubItemView; read: ReadGitHub; page: number; revision: number; loaded: (page: Files) => void; failed: (error: string) => void
}) {
  const result = useGitHubRead<Files>(read, { ...route, read: { kind: "files", repo: view.repo, number: view.number, page } }, revision)
  useEffect(() => { if (result.value) loaded(result.value) }, [result.value]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (result.error) failed(result.error) }, [result.error]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function PullFiles(props: { route: GitHubRoute; view: GitHubItemView; read: ReadGitHub; revision: number }) {
  const [pages, setPages] = useState<(Files | undefined)[]>([undefined])
  const [error, setError] = useState<string>()
  const last = pages.at(-1)
  return <>
    {pages.map((_, index) => <FilesPage key={index} {...props} page={index + 1} failed={setError}
      loaded={value => setPages(current => current.map((page, i) => i === index ? value : page))} />)}
    {!pages[0] ? error ? <p role="alert" className="p-3 text-sm text-destructive">{error}</p> : <GitHubLoading /> :
      <GitHubFiles files={pages.flatMap(page => page?.rows ?? [])} more={last?.more} loading={!last}
        loadMore={() => { setError(undefined); setPages(current => [...current, undefined]) }} />}
    {pages[0] && error && <p role="alert" className="px-3 pb-2 text-xs text-destructive">{error}</p>}
  </>
}

export default function GitHubPane({ tab, projectId, read, open, rename, addToChat }: {
  tab: Tab; projectId: string; read: ReadGitHub; open: (ref: GitHubRef) => void; rename: (title: string, pull: boolean, status: GitHubItemStatus | undefined) => void
  addToChat?: (text: string) => void
}) {
  const [revision, setRevision] = useState(0)
  const [section, setSection] = useState("summary")
  const [comment, setComment] = useState("")
  const commentBox = useRef<HTMLDivElement>(null)
  const route: GitHubRoute = { projectId, threadId: tab.threadId, hostId: tab.root.computerId, directory: tab.root.directory }
  const result = useGitHubRead<GitHubView>(read, { ...route, read: { kind: "item", ref: tab.ref } }, revision)
  const view = result.value
  const status = view && view.kind !== "choose" && view.kind !== "commit" ? gitHubItemStatus(view) : undefined
  const title = view && view.kind !== "choose" ? `${view.kind === "commit" ? view.sha.slice(0, 7) : `#${view.number}`} ${view.title}` : undefined
  const isPull = view?.kind === "pull"
  useEffect(() => { if (title) rename(title, isPull, isPull ? status : undefined) }, [title, isPull, status]) // eslint-disable-line react-hooks/exhaustive-deps
  const reload = () => setRevision(value => value + 1)
  const send = useGitHubWrite(read, route, reload)

  const url = gitHubRefUrl(view && view.kind !== "choose" ? { ...tab.ref, repo: view.repo } : tab.ref, view?.kind === "pull" ? "pull" : undefined)
  const toolbar = <div className="flex flex-wrap items-center gap-1">
    {view && view.kind !== "choose" && view.kind !== "commit" && addToChat && (view.kind === "pull"
      ? <IconButton size="icon-xs" label="Add to chat" title="Add to chat" className="text-muted-foreground"
          onClick={() => addToChat(chatReference(view))}><Icon icon={BubbleChatAddIcon} /></IconButton>
      : <Button size="xs" variant="ghost" className="text-muted-foreground"
          onClick={() => addToChat(chatReference(view))}><Icon icon={BubbleChatAddIcon} />Add to chat</Button>)}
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

  const header = <header className={`space-y-1.5 px-4 py-3 ${view.kind === "pull" ? "" : "border-b border-border/30"}`}>
    <div className="flex flex-wrap items-start justify-end gap-x-2 gap-y-1">
      <h2 className="min-w-0 flex-1 basis-48 text-base font-semibold wrap-anywhere">
        {view.title} <span className="font-normal text-muted-foreground">{view.kind === "commit" ? view.sha.slice(0, 7) : `#${view.number}`}</span>
        {view.kind === "pull" && url && <span className="ms-2 text-xs font-medium whitespace-nowrap"><WebLink href={url}>Open on GitHub</WebLink></span>}
      </h2>
      {toolbar}
    </div>
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {view.kind === "pull" ? view.pull && <code className="wrap-anywhere">{view.pull.headRef} → {view.pull.baseRef}</code> : <>
        {view.kind === "commit" ? <Icon icon={GitCommitIcon} size={13} /> : <span className={`font-medium capitalize ${prColor(status)}`}>{view.state}</span>}
        <span className="wrap-anywhere">{view.repo}</span>
      </>}
      <span className="wrap-anywhere">{view.author}</span>
      <SessionTime timestamp={Date.parse(view.kind === "commit" ? view.at ?? "" : view.createdAt)} trailing />
    </p>
    {result.error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{result.error}</p>}
    {view.kind !== "commit" && view.labels.length > 0 && <ul className="flex flex-wrap gap-1" aria-label="Labels">
      {view.labels.map(label => <li key={label} className="rounded-full border border-border/30 px-2 py-0.5 text-xs text-muted-foreground">{label}</li>)}
    </ul>}
  </header>

  if (view.kind === "commit") return <div className="flex min-h-0 flex-1 flex-col">
    {header}
    {view.body && <div className="border-b border-border/30 px-4 py-3"><GitHubMarkdown text={view.body} open={open} /></div>}
    <GitHubFiles files={view.files} />
  </div>

  function quote(entry: Entry) {
    setComment(current => `${current.trim() ? `${current.trimEnd()}\n\n` : ""}${quoted(entry)}\n\n`)
    setSection("summary")
    requestAnimationFrame(() => {
      commentBox.current?.scrollIntoView({ block: "nearest" })
      commentBox.current?.querySelector("textarea")?.focus({ preventScroll: true })
    })
  }
  const actions = { send, quote, addToChat: addToChat && ((entry: Entry) => addToChat(chatReference(view, entry))) }
  const summary = <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-y-contain px-4 py-4 [scrollbar-gutter:stable]">
    <div className="space-y-2 rounded-lg border border-border/30 bg-card p-3">
      {view.kind === "pull" && <p className="text-xs text-muted-foreground wrap-anywhere">{view.repo}</p>}
      {view.body ? <GitHubMarkdown text={view.body} open={open} /> : <p className="text-sm text-muted-foreground">No description provided.</p>}
      {view.nodeId && view.reactions && <div className="flex flex-wrap items-center gap-1"><GitHubReactions subjectId={view.nodeId} groups={view.reactions} /></div>}
    </div>
    <section className="space-y-3" aria-label="Conversation">
      <h3 className="text-sm font-semibold">Conversation</h3>
      <GitHubActivity activity={view.activity} repo={view.repo} number={view.number} anchor={"anchor" in tab.ref ? tab.ref.anchor : undefined} open={open} />
    </section>
    <div ref={commentBox}>
      <GitHubCommentForm label={`Comment on this ${view.kind === "pull" ? "pull request" : "issue"}`} value={comment} setValue={setComment}
        submit={body => send({ kind: "comment", repo: view.repo, number: view.number, body })} />
    </div>
  </div>
  return <GitHubActions.Provider value={actions}>
    {view.kind === "issue" ? <div className="flex min-h-0 flex-1 flex-col">{header}{summary}</div> :
    <Tabs value={section} onValueChange={setSection} className="isolate min-h-0 flex-1 gap-0 overflow-hidden">
      <div className={`relative z-10 shrink-0 bg-(--settings-surface) ${section === "files" ? "" : "border-b border-border/30"}`}>
        {header}
        <TabsList className="w-full flex-wrap gap-1.5 px-4 pb-2" aria-label="Pull request views">
          <TabsTrigger className={prViewTab} value="summary">Summary</TabsTrigger>
          <TabsTrigger className={prViewTab} value="files">
            Files {view.pull && <>
              <span className="text-muted-foreground tabular-nums">{view.pull.changes}</span>
              <DiffCounts label="Pull request" additions={view.pull.additions} deletions={view.pull.deletions} compact />
            </>}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="summary" forceMount className="isolate flex min-h-0 flex-col overflow-hidden data-[state=inactive]:hidden">{summary}</TabsContent>
      <TabsContent value="files" forceMount className="isolate flex min-h-0 flex-col overflow-hidden data-[state=inactive]:hidden">
        <PullFiles route={route} view={view} read={read} revision={revision} />
      </TabsContent>
    </Tabs>}
  </GitHubActions.Provider>
}
