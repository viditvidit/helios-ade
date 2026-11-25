import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { WebLink } from "@/components/WebLink"
import { gitHubItemUrl, sameGitHubItem, type GitHubContext, type GitHubFilter, type GitHubItem, type GitHubKind, type GitHubLink, type GitHubPage, type GitHubRow, type GitHubScope, type GitHubTarget } from "@/shared/github"
import type { GitHubLocation } from "./githubNavigation"
import { GitHubErrorMessage, GitHubInput, GitHubPages, GitHubSelect, GitHubStatus } from "./GitHubControls"
import { GitHubCreate, type PushGitHubBranch } from "./GitHubCreate"
import { GitHubDetail, type GitHubItemActions } from "./GitHubDetail"
import { GitHubWatch } from "./GitHubWatch"
import { localGitHubState, saveGitHubState, useGitHubRead, type GitHubGateway } from "./githubClient"

export type GitHubCheckoutChoice = GitHubTarget & { label: string }
const checkoutKey = ({ hostId, directory }: GitHubTarget) => JSON.stringify([hostId, directory])
const initialFilter: GitHubFilter = { query: "", state: "open", involvement: "all", sort: "updated" }
type SavedView = { id: string; name: string; checkout: string; remote: string; filter: GitHubFilter }

function Inbox({ kind, gateway, target, scope, filter, setFilter, selected, open, revision }: {
  kind: GitHubKind; gateway: GitHubGateway; target: GitHubTarget; scope: GitHubScope; filter: GitHubFilter; setFilter: (filter: GitHubFilter) => void
  selected?: GitHubItem; open: (item: GitHubItem) => void; revision: number
}) {
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState(filter.query)
  const list = useGitHubRead<GitHubPage<GitHubRow>>(gateway, { target, scope, action: { kind: "search", item: kind, filter, page } }, revision)
  function change(next: Partial<GitHubFilter>) { setPage(1); setFilter({ ...filter, ...next }) }
  return <section aria-label={kind === "issue" ? "Issues" : "Pull requests"} className="flex min-h-0 min-w-0 flex-col">
    <div className="space-y-2 border-b p-3">
      <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); change({ query }) }}>
        <GitHubInput className="flex-1" label={kind === "issue" ? "Search issues" : "Search pull requests"} value={query} maxLength={300} onChange={event => setQuery(event.target.value)} />
        <Button type="submit" size="sm" variant="outline">Search</Button>
      </form>
      <div className="grid grid-cols-2 gap-2">
        <GitHubSelect label="State" value={filter.state} onChange={event => change({ state: event.target.value as GitHubFilter["state"] })}>
          <option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option>
        </GitHubSelect>
        <GitHubSelect label="Involvement" value={filter.involvement} onChange={event => change({ involvement: event.target.value as GitHubFilter["involvement"] })}>
          <option value="all">Everyone</option><option value="mine">{kind === "issue" ? "Opened by me" : "My PRs"}</option>
          {kind === "issue" ? <option value="assigned">Assigned to me</option> : <option value="reviewing">Review requested</option>}
        </GitHubSelect>
        <GitHubSelect label="Sort" value={filter.sort} onChange={event => change({ sort: event.target.value as GitHubFilter["sort"] })}>
          <option value="updated">Recently updated</option><option value="created">Recently created</option>
        </GitHubSelect>
      </div>
    </div>
    <div className="min-h-0 flex-1 overflow-auto p-2">
      <GitHubErrorMessage>{list.issue?.message}</GitHubErrorMessage>
      {list.loading && <p role="status" className="p-2 text-sm text-muted-foreground">Loading from GitHub…</p>}
      {list.value?.rows.length === 0 && <p className="p-2 text-sm text-muted-foreground">No matches for these filters.</p>}
      <ul className="space-y-1">{list.value?.rows.map(row => <li key={`${row.repo}:${row.number}`}>
        <button type="button" data-active={selected ? sameGitHubItem(selected, row) : undefined} onClick={() => open(row)}
          className="block w-full space-y-1 rounded-md px-2 py-2 text-start hover:bg-muted data-[active=true]:bg-accent">
          <span className="flex min-w-0 items-start gap-2"><span className="min-w-0 flex-1 wrap-anywhere text-sm font-medium">{row.title}</span><GitHubStatus item={row} /></span>
          <span className="block text-xs text-muted-foreground">#{row.number} · @{row.author}</span>
        </button>
      </li>)}</ul>
    </div>
    <div className="border-t p-2"><GitHubPages page={page} more={Boolean(list.value?.more)} loading={list.loading} setPage={setPage} /></div>
  </section>
}

export default function GitHubWorkspace({ gateway, location, choices, actions, linked, push, close }: {
  gateway: GitHubGateway; location: GitHubLocation; choices: GitHubCheckoutChoice[]
  actions: GitHubItemActions; linked?: GitHubLink[]; push?: PushGitHubBranch; close: () => void
}) {
  const [kind, setKind] = useState(location.kind)
  const [item, setItem] = useState(location.item)
  const [creating, setCreating] = useState(Boolean(location.create))
  const [checkout, setCheckout] = useState(() => location.target ? checkoutKey(location.target) : choices[0] ? checkoutKey(choices[0]) : "")
  const [remote, setRemote] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [filter, setFilter] = useState(initialFilter)
  const [viewName, setViewName] = useState("")
  const [viewId, setViewId] = useState("")
  const [views, setViews] = useState<Record<GitHubKind, SavedView[]>>(() => localGitHubState(`helios.github.views.${choices[0]?.projectId}`, { issue: [], pull: [] }))
  const [viewError, setViewError] = useState("")
  const [inboxVersion, setInboxVersion] = useState(0)
  const choice = choices.find(choice => checkoutKey(choice) === checkout)
  const target = useMemo(() => choice && location.target && checkoutKey(location.target) === checkoutKey(choice) ? location.target : choice,
    [choice, location.target])
  const context = useGitHubRead<GitHubContext>(gateway, target ? { target, action: { kind: "context" } } : undefined, revision)
  const remotes = context.value?.remotes ?? []
  const selectedRemote = remotes.find(value => value.name === remote) ?? (item && remotes.find(value => value.repo === item.repo)) ?? remotes.find(value => value.name === "origin") ?? remotes[0]
  const scope = selectedRemote && context.value && { remote: selectedRemote.name, repo: selectedRemote.repo, accountId: context.value.account.id }
  const refresh = () => setRevision(value => value + 1)
  const title = kind === "issue" ? "Issues" : "Pull requests"
  function open(next: GitHubItem) { setItem(next); setKind(next.kind); setCreating(false); setRemote(remotes.find(value => value.repo === next.repo)?.name) }
  function changeKind(value: GitHubKind) {
    setKind(value); setItem(undefined); setCreating(false); setViewId(""); setViewName(""); setFilter(initialFilter)
  }
  function updateViews(next: SavedView[]) {
    const updated = { ...views, [kind]: next }
    try { saveGitHubState(`helios.github.views.${choices[0]?.projectId}`, updated); setViews(updated); setViewError("") }
    catch { setViewError("Could not save the view on this desktop.") }
  }
  function saveView() {
    if (!viewName.trim() || !scope) return
    const view = { id: viewId || crypto.randomUUID(), name: viewName.trim(), checkout, remote: scope.remote, filter }
    updateViews([...views[kind].filter(old => old.id !== view.id), view]); setViewId(view.id)
  }
  function loadView(id: string) {
    setViewId(id)
    const view = views[kind].find(value => value.id === id)
    setViewName(view?.name ?? "")
    if (!view) return
    setCheckout(view.checkout); setRemote(view.remote); setFilter(view.filter); setItem(undefined); setInboxVersion(value => value + 1)
  }
  const scoped = target && scope ? JSON.stringify([target.hostId, target.directory, scope.remote, scope.accountId]) : ""
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" aria-label="GitHub workspace">
    <header className="space-y-3 border-b bg-card/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="me-2 text-base font-semibold">{title}</h1>
        <Button size="xs" variant={kind === "issue" ? "secondary" : "ghost"} onClick={() => changeKind("issue")}>Issues</Button>
        <Button size="xs" variant={kind === "pull" ? "secondary" : "ghost"} onClick={() => changeKind("pull")}>Pull requests</Button>
        <Button className="ms-auto" size="xs" variant="outline" onClick={close}>Back to chat</Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <GitHubSelect label="Computer and checkout" className="max-w-full flex-1" value={checkout} onChange={event => { setCheckout(event.target.value); setRemote(undefined) }}>
          {!choice && <option value={checkout}>Choose a checkout</option>}
          {choices.map(choice => <option key={checkoutKey(choice)} value={checkoutKey(choice)}>{choice.label}</option>)}
        </GitHubSelect>
        {selectedRemote && <GitHubSelect label="Repository" className="max-w-full flex-1" value={selectedRemote.name} onChange={event => { setRemote(event.target.value); setItem(undefined) }}>
          {remotes.map(value => <option key={value.name} value={value.name}>{value.repo} · {value.name}</option>)}
        </GitHubSelect>}
        {context.value && <span className="shrink-0 pb-2 text-xs text-muted-foreground">GitHub · @{context.value.account.login}</span>}
        <Button size="xs" variant="ghost" disabled={context.loading || !target} onClick={refresh}>Refresh</Button>
      </div>
      {scope && !creating && <div className="flex flex-wrap items-end gap-2">
        <GitHubSelect label="Saved views" value={viewId} onChange={event => loadView(event.target.value)}>
          <option value="">Current filters</option>{views[kind].map(view => <option key={view.id} value={view.id}>{view.name}</option>)}
        </GitHubSelect>
        <GitHubInput label="View name" value={viewName} maxLength={80} onChange={event => setViewName(event.target.value)} />
        <Button size="xs" variant="outline" disabled={!viewName.trim()} onClick={saveView}>{viewId ? "Update view" : "Save view"}</Button>
        {viewId && <Button size="xs" variant="ghost" onClick={() => { updateViews(views[kind].filter(view => view.id !== viewId)); setViewId(""); setViewName("") }}>Delete view</Button>}
        <GitHubErrorMessage>{viewError}</GitHubErrorMessage>
      </div>}
    </header>
    {context.issue && <div className="space-y-2 p-4"><GitHubErrorMessage>{context.issue.message}</GitHubErrorMessage>
      {item && <WebLink href={gitHubItemUrl(item)} external>Open on GitHub</WebLink>}
      {target && item?.kind === "pull" && actions.watch && <GitHubWatch control={actions.watch} target={target} repo={item.repo} number={item.number} open={false} />}
    </div>}
    {context.loading && <p role="status" className="p-4 text-sm text-muted-foreground">Checking GitHub access…</p>}
    {!target && <p className="p-4 text-sm text-muted-foreground">Open a project with a GitHub checkout.</p>}
    {target && scope && context.value && !context.issue && (creating
      ? <div className="min-h-0 flex-1 overflow-auto"><GitHubCreate key={scoped} gateway={gateway} target={target} scope={scope} context={context.value}
        issue={linked?.find(item => item.kind === "issue" && item.repo === scope.repo)} push={push} link={actions.link} open={open} reload={refresh} /></div>
      : <div className="grid min-h-0 flex-1 grid-cols-[minmax(210px,1fr)_minmax(0,2fr)] overflow-hidden max-[700px]:grid-cols-1 max-[700px]:grid-rows-[minmax(190px,1fr)_minmax(0,2fr)]">
        <div className="flex min-h-0 min-w-0 flex-col border-e max-[700px]:border-b max-[700px]:border-e-0">
          <Inbox key={`${kind}:${scoped}:${inboxVersion}`} kind={kind} gateway={gateway} target={target} scope={scope} filter={filter} setFilter={setFilter} selected={item} open={open} revision={revision} />
        </div>
        <div className="min-h-0 min-w-0 overflow-auto">{item ? item.repo === scope.repo
          ? <GitHubDetail key={`${scoped}:${item.kind}:${item.number}:${item.anchor ?? ""}`} gateway={gateway} target={target} scope={scope} item={item} actions={{ ...actions,
            work: (link, detail, scope, options) => {
              if (detail.pull && !options.worktree && !options.line && context.value?.head !== detail.pull.head) throw new Error("Choose New worktree or check out the pull request’s displayed head first.")
              actions.work(link, detail, scope, options)
            } }} select={open} refreshList={refresh} />
          : <div className="space-y-2 p-4 text-sm text-muted-foreground"><p>Choose a checkout with the {item.repo} remote to open this item here.</p><WebLink href={gitHubItemUrl(item)} external>Open on GitHub</WebLink></div>
          : <p className="p-5 text-sm text-muted-foreground">Select {kind === "issue" ? "an issue" : "a pull request"}.</p>}</div>
      </div>)}
  </div>
}
