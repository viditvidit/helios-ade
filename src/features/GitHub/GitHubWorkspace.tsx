import { useEffect, useState } from "react"
import { ArrowLeft01Icon, FilterHorizontalIcon, Search01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Icon } from "@/components/ui/icon"
import { usePreferences } from "@/shared/PreferencesProvider"
import { WebLink } from "@/components/WebLink"
import { gitHubItemFromUrl, gitHubItemUrl, type GitHubContext, type GitHubFilter, type GitHubItem, type GitHubKind, type GitHubLink, type GitHubTarget } from "@/shared/github"
import type { GitHubLocation } from "./githubNavigation"
import { GitHubErrorMessage, GitHubPages } from "./GitHubControls"
import { GitHubCreate, type PushGitHubBranch } from "./GitHubCreate"
import { GitHubDetail, type GitHubItemActions } from "./GitHubDetail"
import { GitHubInbox } from "./GitHubInbox"
import { GitHubInboxSettings } from "./GitHubInboxSettings"
import { GitHubReferenceReader } from "./GitHubReferenceReader"
import { GitHubWatch } from "./GitHubWatch"
import { sameCheckout, useGitHubInbox, type GitHubCheckoutChoice } from "./githubInboxData"
import { useGitHubRead, type GitHubGateway } from "./githubClient"

const initialFilter: GitHubFilter = { query: "", state: "open", involvement: "all", sort: "updated" }

export default function GitHubWorkspace({ gateway, location, choices, actionsFor, push, openSettings }: {
  gateway: GitHubGateway; location: GitHubLocation; choices: GitHubCheckoutChoice[]; push?: PushGitHubBranch; openSettings: () => void
  actionsFor: (target: GitHubTarget) => { actions: GitHubItemActions; linked?: GitHubLink[]; linkedChatTitle?: string }
}) {
  const [kind, setKind] = useState(location.kind)
  const [selected, setSelected] = useState<{ item: GitHubItem; target?: GitHubTarget } | undefined>(() => location.item && { item: location.item, target: location.target })
  const [reference, setReference] = useState(location.reference)
  const [creating, setCreating] = useState(Boolean(location.create))
  const [remote, setRemote] = useState<string>()
  const [project, setProject] = useState("")
  const [revision, setRevision] = useState(0)
  const [filter, setFilter] = useState(initialFilter)
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState("")
  const [showReader, setShowReader] = useState(Boolean(location.item || location.reference || location.create))
  const { preferences } = usePreferences()
  const inbox = useGitHubInbox(gateway, project ? choices.filter(choice => choice.projectId === project) : choices, kind, filter, page, revision)
  const item = selected?.item
  const explicit = creating ? location.target : selected?.target
  const knownRoute = item && inbox.routes.find(route => route.scope.repo === item.repo && (!explicit || sameCheckout(route.target, explicit)))
  const target = explicit ?? knownRoute?.target
  const context = useGitHubRead<GitHubContext>(gateway, target && !knownRoute ? { target, action: { kind: "context" } } : undefined, revision)
  const activeContext = knownRoute?.context ?? context.value
  const selectedRemote = knownRoute ? activeContext?.remotes.find(option => option.name === knownRoute.scope.remote) :
    activeContext?.remotes.find(option => creating ? option.name === remote : option.repo === item?.repo) ??
      (creating ? activeContext?.remotes.find(option => option.name === "origin") ?? activeContext?.remotes[0] : undefined)
  const scope = selectedRemote && activeContext && { remote: selectedRemote.name, repo: selectedRemote.repo, accountId: activeContext.account.id }
  const chat = target && actionsFor(target)
  const scoped = target && scope ? JSON.stringify([target.projectId, target.hostId, target.directory, scope.remote, scope.accountId]) : ""
  const refresh = () => setRevision(value => value + 1)
  const first = inbox.rows[0]
  useEffect(() => {
    if (!reference && !selected && !creating && first) setSelected({ item: first, target: first.route.target })
  }, [reference, selected, creating, first])

  function applyFilters(next: GitHubFilter, nextProject = project) {
    setPage(1); setFilter(next); setQuery(next.query)
    if (nextProject !== project) { setProject(nextProject); setReference(undefined); setSelected(undefined); setShowReader(false) }
  }
  function changeKind(next: GitHubKind) {
    setReference(undefined); setKind(next); setSelected(undefined); setCreating(false); setShowReader(false); applyFilters(initialFilter)
  }
  function open(next: GitHubItem, route?: GitHubTarget) {
    if (next.kind !== kind) changeKind(next.kind)
    setReference(undefined); setSelected({ item: next, target: route }); setShowReader(true); setCreating(false)
  }

  return <div className="@container relative flex min-h-0 min-w-0 flex-1 overflow-hidden" aria-label="GitHub">
    <aside aria-label={kind === "issue" ? "Issues" : "Pull requests"}
      className={`relative flex min-h-0 w-71 shrink-0 flex-col border-e border-border/30 bg-sidebar @max-[680px]:w-full @max-[680px]:border-0 ${showReader ? "@max-[680px]:hidden" : ""}`}>
      <header className="space-y-2 px-3 pt-3 pb-2">
        <div className="flex min-h-8 items-center gap-1">
          <h1 className="me-auto text-base font-semibold">{kind === "issue" ? "Issues" : "Code review"}</h1>
          <Button size="xs" variant="ghost" onClick={() => changeKind(kind === "pull" ? "issue" : "pull")}>{kind === "pull" ? "Issues" : "Pull requests"}</Button>
          <GitHubInboxSettings key={kind} kind={kind} filter={filter} project={project} choices={choices} apply={applyFilters} openSettings={openSettings}
            createRemote={creating && activeContext ? { value: selectedRemote?.name, options: activeContext.remotes, set: setRemote } : undefined}>
            <Button size="icon-xs" variant="ghost" aria-label="Inbox settings" title="Inbox settings"><Icon icon={FilterHorizontalIcon} /></Button>
          </GitHubInboxSettings>
        </div>
        <form className="relative" role="search" onSubmit={event => {
          event.preventDefault()
          const link = gitHubItemFromUrl(query.trim())
          if (link) { applyFilters({ ...(link.kind === kind ? filter : initialFilter), query: "" }, ""); open(link) }
          else applyFilters({ ...filter, query })
        }}>
          <Icon icon={Search01Icon} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
          <Input type="search" className="h-9 border-border/30 bg-muted/60 ps-8 text-sm" autoCapitalize="none" spellCheck={false}
            aria-label={kind === "issue" ? "Search issues or paste a link" : "Search pull requests or paste a link"}
            placeholder={kind === "issue" ? "Search or paste an issue link" : "Search or paste a PR link"}
            value={query} maxLength={300} onChange={event => { setQuery(event.target.value); if (!event.target.value && filter.query) applyFilters({ ...filter, query: "" }) }} />
        </form>
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-3">
        {creating && <Button variant="outline" size="sm" className="border-border/30 mb-2 hidden @max-[680px]:inline-flex" onClick={() => setShowReader(true)}>Return to new pull request</Button>}
        {inbox.loading && choices.length > 0 && <p role="status" className="py-2 text-xs text-muted-foreground">Loading from GitHub…</p>}
        {!choices.length ? <p className="py-2 text-sm text-muted-foreground">Add a project with a GitHub checkout.</p> :
          !inbox.loading && !inbox.rows.length && (!inbox.failures.length || inbox.loaded > 0) &&
            <p className="py-2 text-sm text-muted-foreground">{inbox.loaded ? "No matches for these filters." : "No GitHub repositories found."}</p>}
        {!!inbox.rows.length && <GitHubInbox rows={inbox.rows} kind={kind} sort={filter.sort} view={preferences.pullRequestView}
          selected={item} open={row => open(row, row.route.target)} />}
        {!!inbox.failures.length && <details open={inbox.rows.length ? undefined : true} className="mt-2 rounded-lg border border-border/30 px-2.5 py-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer">{inbox.loaded ? "Some GitHub sources couldn’t load" : "Couldn’t load GitHub sources"}</summary>
          <ul className="mt-2 space-y-2.5">{inbox.failures.map(({ source, message }, index) => <li key={`${source}:${index}`} className="wrap-anywhere">
            <p className="font-medium text-foreground">{source}</p><p className="mt-0.5">{message}</p>
          </li>)}</ul>
          <Button variant="ghost" size="xs" className="mt-1 -ms-2" disabled={inbox.refreshing} onClick={refresh}>Retry</Button>
        </details>}
      </div>
      <footer className="space-y-2 border-t border-border/30 px-3 py-2">
        <GitHubPages page={page} more={Boolean(inbox.more)} loading={inbox.loading} setPage={setPage} />
        <p className="truncate text-xs text-muted-foreground">{project ? choices.find(choice => choice.projectId === project)?.project : "All projects"}</p>
      </footer>
    </aside>
    <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${!showReader ? "@max-[680px]:hidden" : ""}`}>
      <Button size="sm" variant="ghost" className="m-2 hidden self-start @max-[680px]:inline-flex" onClick={() => setShowReader(false)}>
        <Icon icon={ArrowLeft01Icon} />{kind === "pull" ? "Pull requests" : "Issues"}
      </Button>
      {reference ? <GitHubReferenceReader reference={reference} origin={location.target} linkedRepo={location.linkedRepo}
        routes={inbox.routes} discovering={inbox.loading} revision={revision} retry={refresh} gateway={gateway} open={open} /> :
        target && scope && activeContext && chat && creating ? <div className="min-h-0 flex-1 overflow-auto">
        <GitHubCreate key={scoped} gateway={gateway} target={target} scope={scope} context={activeContext}
          issue={chat.linked?.find(link => link.kind === "issue" && link.repo === scope.repo)} push={push}
          link={chat.actions.link} open={next => open(next, target)} reload={refresh} />
      </div> : item && target && scope && chat ? <GitHubDetail key={`${scoped}:${item.kind}:${item.number}:${item.anchor ?? ""}`}
        gateway={gateway} target={target} scope={scope} item={item}
        linkedChatTitle={chat.linked?.some(link => link.kind === item.kind && link.repo === item.repo && link.number === item.number) ? chat.linkedChatTitle : undefined}
        actions={{ ...chat.actions, work: (link, detail, scope, options) => {
          if (detail.pull && !options.worktree && !options.line && !options.ask && activeContext?.head !== detail.pull.head) throw new Error("Choose New worktree or check out the pull request’s displayed head first.")
          chat.actions.work(link, detail, scope, options)
        } }} select={next => open(next, target)} refreshList={refresh} /> :
        context.loading || (item && inbox.loading) ? <p role="status" className="p-4 text-sm text-muted-foreground">Checking GitHub access…</p> :
        item || creating ? <div className="space-y-2 p-5 text-sm text-muted-foreground">
          <GitHubErrorMessage>{context.issue?.message}</GitHubErrorMessage>
          {!context.issue && <p>{item ? `No connected checkout has the ${item.repo} remote.` : "Choose a checkout with a GitHub remote to create a pull request."}</p>}
          {context.issue && <Button variant="ghost" size="sm" onClick={refresh}>Retry</Button>}
          {item && <WebLink href={gitHubItemUrl(item)} external>Open on GitHub</WebLink>}
          {target && item?.kind === "pull" && chat?.actions.watch && <GitHubWatch control={chat.actions.watch} target={target}
            repo={item.repo} number={item.number} open={false} />}
        </div> : <p className="m-auto p-5 text-sm text-muted-foreground">Select {kind === "issue" ? "an issue" : "a pull request"}.</p>}
    </div>
  </div>
}
