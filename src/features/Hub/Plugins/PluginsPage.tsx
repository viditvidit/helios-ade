import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react"
import { Alert02Icon, Cancel01Icon, CubeIcon, DashboardSquare01Icon, Link01Icon, PlusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { NavigationSearch, NavigationSidebar, navigationPillClass } from "@/components/NavigationSidebar"
import { ScrollEdges } from "@/components/ScrollEdges"
import { WebLink } from "@/components/WebLink"
import { projectName, type Project } from "@/features/Sessions"
import type { AppCatalog, AppCatalogEntry, AppConnectionView, AppKeyStatus, PluginSourceView, ProjectPlugins } from "@/shared/apps"
import type { HubClient } from "../client"
import { AppLogo, rememberAppNames } from "@/components/AppLogo"

type Plugin = PluginSourceView["plugins"][number] & { source: PluginSourceView }

const FEATURED = ["gmail", "googledrive", "googlecalendar", "outlook", "github", "slack", "notion", "linear", "figma", "supabase", "vercel", "discord", "jira", "todoist", "spotify"]
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const titleCase = (value: string) => value.replace(/\b\w/g, letter => letter.toUpperCase())
const categoriesOf = (item: AppCatalogEntry) => item.categories.length ? item.categories : ["Other"]
const categoryAnchor = (name: string) => `catalog-category-${encodeURIComponent(name)}`
const detailClass = "flex h-full min-h-0 w-[min(420px,44vw)] shrink-0 flex-col border-s border-border/30 bg-sidebar @max-[650px]/apps:absolute @max-[650px]/apps:inset-y-0 @max-[650px]/apps:end-0 @max-[650px]/apps:z-10 @max-[650px]/apps:w-[min(420px,100%)]"
const accountLabel = (connection: AppConnectionView) => connection.label ?? connection.identity?.email ?? connection.identity?.name
const identityLabel = (connection: AppConnectionView) => connection.identity?.email ?? connection.identity?.name

/** Renames an account in place. Enter saves, Escape cancels, and an empty name restores the default label. */
function AccountName({ value, placeholder, save, cancel }: { value: string; placeholder: string; save: (label: string) => Promise<void>; cancel: () => void }) {
  const [draft, setDraft] = useState(value)
  const [busy, setBusy] = useState(false)
  return <form className="flex min-w-0 flex-1 gap-1.5" onSubmit={event => { event.preventDefault(); setBusy(true); void save(draft).finally(() => setBusy(false)) }}>
    <Input autoFocus aria-label="Account name" maxLength={60} value={draft} placeholder={placeholder} disabled={busy} className="h-8 min-w-0 flex-1"
      onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); cancel() } }} />
    <Button size="sm" type="submit" disabled={busy}>Save</Button>
  </form>
}
const rowClass = "group flex w-full items-center gap-4 rounded-xl p-3 text-start hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:bg-muted"
// Off-screen rows skip layout and paint until they scroll into view, so long lists stay smooth.
const rowItemClass = "[content-visibility:auto] [contain-intrinsic-size:auto_68px]"

type RowState = "available" | "connected" | "reconnect"
/** Memoized so hovering, selecting, or a status poll re-renders only the rows that changed. */
const AppRow = memo(function AppRow({ slug, name, description, tag, state, selected, select }: {
  slug: string; name: string; description?: string; tag?: string; state: RowState; selected: boolean; select: (slug: string) => void
}) {
  return <li className={rowItemClass}>
    <button type="button" aria-pressed={selected} className={rowClass} onClick={() => select(slug)}>
      <AppLogo slug={slug} name={name} />
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{name}</span>
        {description && <span className="mt-0.5 block truncate text-sm text-muted-foreground">{description}</span>}
        {tag && <span title={tag} className="mt-1 inline-block max-w-full truncate rounded-full bg-muted px-2 py-0.5 align-top text-xs text-muted-foreground">{tag}</span>}
      </span>
      <span className="shrink-0 text-muted-foreground">
        {state === "reconnect" ? <Icon icon={Alert02Icon} className="size-4 text-destructive" /> : state === "connected" ? <Icon icon={Tick02Icon} className="size-4" /> : <Icon icon={PlusSignIcon} className="size-5 opacity-60 group-hover:opacity-100" />}
        <span className="sr-only">{state === "reconnect" ? "Reconnect required" : state === "connected" ? "Connected" : "Connect"}</span>
      </span>
    </button>
  </li>
})
const rowState = (rows: AppConnectionView[] = []): RowState => rows.some(row => row.status === "reconnect" || row.status === "failed") ? "reconnect" : rows.length ? "connected" : "available"

function openSignIn(url: string) {
  if (isTauri()) return invoke("open_external_url", { url })
  window.open(url, "_blank", "noopener,noreferrer")
  return Promise.resolve()
}

function matches(text: string, query: string) {
  return text.toLowerCase().includes(query.trim().toLowerCase())
}

function Group({ title, anchor, children }: { title: string; anchor?: string; children: ReactNode }) {
  return <section className="mt-9">
    <h2 id={anchor} tabIndex={anchor ? -1 : undefined} className="mb-4 scroll-mt-4 text-base leading-tight font-semibold tracking-tight">{title}</h2>
    <ul className="grid gap-x-8 gap-y-1 @min-[620px]/app-list:grid-cols-2">{children}</ul>
  </section>
}

// Keep the category headings and scroll range stable. WebKit spends hundreds of
// milliseconds switching destinations if every catalog button stays in the DOM.
const catalogBatchSize = 40
const CatalogBatch = memo(function CatalogBatch({ entries, offset, title, accounts, selected, select }: {
  entries: AppCatalogEntry[]; offset: number; title: string; accounts: Map<string, AppConnectionView[]>
  selected?: string; select: (slug: string) => void
}) {
  const holder = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [focused, setFocused] = useState(false)
  const reveal = useRef(false)
  useEffect(() => {
    const node = holder.current
    if (!node) return
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: node.closest('[role="region"]'), rootMargin: "600px 0px",
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!reveal.current) return
    reveal.current = false
    holder.current?.querySelector<HTMLButtonElement>("li button")?.focus()
  }, [focused])
  const count = Math.min(catalogBatchSize, entries.length - offset)
  return <div ref={holder} onFocusCapture={() => setFocused(true)}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}>
    {near || focused ? <ul className="grid gap-x-8 gap-y-1 @min-[620px]/app-list:grid-cols-2">
      {entries.slice(offset, offset + count).map(item => <AppRow key={item.slug} slug={item.slug} name={item.name} description={item.description}
        state={rowState(accounts.get(item.slug))} selected={selected === item.slug} select={select} />)}
    </ul> : <div style={{ "--one-column": `${count * 4.5 - 0.25}rem`, "--two-columns": `${Math.ceil(count / 2) * 4.5 - 0.25}rem` } as CSSProperties}
      className="relative h-(--one-column) @min-[620px]/app-list:h-(--two-columns)">
      <button type="button" className="sr-only" onFocus={() => { reveal.current = true }} onClick={() => { reveal.current = true; setFocused(true) }}>
        Show {title} apps {offset + 1}–{offset + count}
      </button>
    </div>}
  </div>
})

function ConfirmRemove({ title, description, action, run, close }: { title: string; description: string; action: string; run: () => Promise<void>; close: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError("")
    try { await run(); close() } catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent>
      <form className="space-y-4" onSubmit={submit}>
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" variant="destructive" disabled={busy}>{action}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function KeyPrompt({ client, saved }: { client: HubClient; saved: (status: AppKeyStatus) => void }) {
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError("")
    try { saved(await client.api<AppKeyStatus>("/apps/key", { key })) } catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="mx-auto mt-16 flex max-w-md flex-col items-center gap-3 text-center">
    <h2 className="text-base font-medium">Add your Composio key</h2>
    <p className="text-sm text-muted-foreground">Helios uses a Composio Platform project API key to connect apps for every agent. It stays on this computer, and agents never receive it.</p>
    <div className="mt-2 flex w-full gap-2">
      <Input type="password" aria-label="Composio Platform API key" autoComplete="off" spellCheck={false} required disabled={busy} value={key}
        placeholder="Platform API key" className="h-10 rounded-full" aria-invalid={Boolean(error)} onChange={event => { setKey(event.target.value); setError("") }} />
      <Button type="submit" className="h-10 rounded-full px-5" disabled={busy || !key.trim()}>{busy ? "Checking…" : "Save"}</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive wrap-anywhere">{error}</p>}
  </form>
}

function AppDetails({ client, app, accounts, configured, changed, close }: {
  client: HubClient; app: { slug: string; name: string; description?: string; categories?: string[]; authNote?: string }
  accounts: AppConnectionView[]; configured: boolean; changed: (rows: AppConnectionView[]) => void; close: () => void
}) {
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [removing, setRemoving] = useState<AppConnectionView>()
  const [renaming, setRenaming] = useState<string>()
  async function perform(id: string, action: () => Promise<void>) {
    setBusy(id); setError("")
    try { await action() } catch (cause) { setError(message(cause)) } finally { setBusy("") }
  }
  const connect = (body: object, id: string) => perform(id, async () => {
    const pending = await client.api<AppConnectionView>("/apps/connect", body)
    changed(await client.api<AppConnectionView[]>("/apps/connections"))
    if (pending.authorizationUrl) await openSignIn(pending.authorizationUrl)
  })
  return <aside aria-label={`${app.name} details`} className={detailClass}>
    <div className="flex justify-end p-2"><IconButton label="Close details" onClick={close}><Icon icon={Cancel01Icon} /></IconButton></div>
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
      <AppLogo slug={app.slug} name={app.name} className="size-14 bg-background p-2.5 shadow-xs ring-1 ring-border/30" />
      <h2 className="mt-4 text-lg font-semibold tracking-tight">{app.name}</h2>
      {app.description && <p className="mt-1 text-sm text-muted-foreground">{app.description}</p>}
      {!!app.categories?.length && <p className="mt-3 flex flex-wrap gap-1.5">{app.categories.map(category =>
        <span key={category} className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">{titleCase(category)}</span>)}</p>}
      <Button className="mt-6 w-full rounded-full" disabled={!configured || busy === "new"} onClick={() => void connect({ toolkitSlug: app.slug }, "new")}>
        <Icon icon={PlusSignIcon} />{busy === "new" ? "Opening sign-in…" : accounts.length ? "Add another account" : "Connect"}</Button>
      {app.authNote && <p className="mt-3 text-xs leading-5 text-muted-foreground">{app.authNote}</p>}
      {accounts.length > 0 && <section className="mt-8">
        <h3 className="mb-2 text-sm font-medium">Accounts</h3>
        <ul className="divide-y divide-border/30 rounded-xl border border-border/30 bg-background">
          {accounts.map((account, index) => {
            const fallback = identityLabel(account) ?? `Account ${index + 1}`
            const label = account.label ?? fallback
            if (renaming === account.id) return <li key={account.id} className="flex items-center px-4 py-3">
              <AccountName value={account.label ?? ""} placeholder={fallback} cancel={() => setRenaming(undefined)}
                save={label => perform(account.id, async () => { changed(await client.api<AppConnectionView[]>("/apps/rename", { id: account.id, label })); setRenaming(undefined) })} />
            </li>
            return <li key={account.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm" title={label}>{label}</p>
                <p className={cn("truncate text-xs", account.status === "connected" ? "text-muted-foreground" : account.status === "pending" ? "text-(--waiting)" : "text-destructive")}>
                  {account.status === "connected" ? (account.label && identityLabel(account) ? identityLabel(account) : "Connected")
                    : account.status === "pending" ? "Waiting for sign-in" : account.error ?? "Reconnect required"}</p>
              </div>
              {account.status === "pending" ? <>
                {account.authorizationUrl && <WebLink href={account.authorizationUrl}>Continue</WebLink>}
                <Button size="sm" variant="ghost" disabled={busy === account.id}
                  onClick={() => void perform(account.id, async () => changed(await client.api<AppConnectionView[]>("/apps/connect/cancel", { id: account.id })))}>Cancel</Button>
              </> : <>
                {account.status !== "connected" && <Button size="sm" variant="outline" disabled={!configured || busy === account.id} onClick={() => void connect({ reconnectId: account.id }, account.id)}>Reconnect</Button>}
                <Button size="sm" variant="ghost" disabled={busy === account.id} aria-label={`Rename ${label}`} onClick={() => setRenaming(account.id)}>Rename</Button>
                <Button size="sm" variant="ghost" disabled={busy === account.id} aria-label={`Remove ${label}`} onClick={() => setRemoving(account)}>Remove</Button>
              </>}
            </li>
          })}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">Name accounts to tell them apart. Turn an account on for a project in its settings under Apps, and pick the project's default when it has several.</p>
      </section>}
      {error && <p role="alert" className="mt-4 text-sm text-destructive wrap-anywhere">{error}</p>}
    </div>
    {removing && <ConfirmRemove title={`Remove ${accountLabel(removing) ?? app.name}?`} action="Remove account" close={() => setRemoving(undefined)}
      description="This deletes the account from Composio and turns it off in every project."
      run={async () => changed(await client.api<AppConnectionView[]>("/apps/disconnect", { id: removing.id }))} />}
  </aside>
}

function PluginDetails({ plugin, close, busy, update, remove }: { plugin: Plugin; close: () => void; busy: string; update: () => void; remove: () => void }) {
  return <aside aria-label={`${plugin.name} details`} className={detailClass}>
    <div className="flex justify-end p-2"><IconButton label="Close details" onClick={close}><Icon icon={Cancel01Icon} /></IconButton></div>
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
      <span aria-hidden className="grid size-14 place-items-center rounded-xl bg-background text-muted-foreground ring-1 ring-border/30"><Icon icon={CubeIcon} className="size-6" /></span>
      <h2 className="mt-4 text-lg font-semibold tracking-tight">{plugin.name}</h2>
      {plugin.description && <p className="mt-1 text-sm text-muted-foreground">{plugin.description}</p>}
      <p className="mt-3 text-xs text-muted-foreground wrap-anywhere">From {plugin.source.name} · {plugin.source.url}</p>
      <div className="mt-6 flex gap-2">
        <Button size="sm" variant="outline" className="rounded-full" disabled={!!busy || plugin.source.updating} onClick={update}>{busy === plugin.source.id ? "Updating…" : "Update marketplace"}</Button>
        <Button size="sm" variant="ghost" className="rounded-full" disabled={!!busy} onClick={remove}>Remove marketplace</Button>
      </div>
      <section className="mt-8">
        <h3 className="mb-2 text-sm font-medium">Skills</h3>
        <ul className="divide-y divide-border/30 rounded-xl border border-border/30 bg-background">
          {plugin.skills.map(skill => <li key={skill.name} className="px-4 py-3">
            <p className="font-mono text-[length:13px]">/{skill.name}</p>
            {skill.description && <p className="mt-0.5 text-xs text-muted-foreground">{skill.description}</p>}
          </li>)}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">You can also turn this plugin on or off in each project's settings under Apps.</p>
      </section>
    </div>
  </aside>
}

export function PluginsPage({ client, sidebarHeader, header, active, project }: { client: HubClient; sidebarHeader: ReactNode; header: ReactNode; active: boolean; project?: Project }) {
  const [section, setSection] = useState("browse")
  const [jump, setJump] = useState<string>()
  const [search, setSearch] = useState("")
  const [key, setKey] = useState<AppKeyStatus>()
  const [connections, setConnections] = useState<AppConnectionView[]>([])
  const [catalog, setCatalog] = useState<AppCatalog>()
  const [sources, setSources] = useState<PluginSourceView[]>()
  const [enableOnAdd, setEnableOnAdd] = useState(true)
  const [access, setAccess] = useState<{ projectId: string; keys: string[] }>()
  const projectId = project?.id
  const enabled = access?.projectId === projectId ? access?.keys : undefined
  const [selected, setSelected] = useState<string>()
  const [error, setError] = useState("")
  const [sourceUrl, setSourceUrl] = useState("")
  const [busy, setBusy] = useState("")
  const [removing, setRemoving] = useState<"key" | PluginSourceView>()
  const catalogMembership = useRef<string | undefined>(undefined)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void Promise.all([client.api<AppKeyStatus>("/apps/key", undefined, signal), client.api<AppConnectionView[]>("/apps/connections", undefined, signal)])
      .then(([key, rows]) => { setKey(key); setConnections(rows) }, cause => { if (!signal.aborted) setError(message(cause)) })
    void client.api<PluginSourceView[]>("/plugins/sources", undefined, signal).then(setSources, cause => { if (!signal.aborted) setError(message(cause)) })
    return () => controller.abort()
  }, [client])
  useEffect(() => {
    setAccess(undefined)
    if (!active || section !== "skills" || !projectId || !sources) return
    const controller = new AbortController()
    void client.api<ProjectPlugins>(`/apps/project?projectId=${encodeURIComponent(projectId)}`, undefined, controller.signal)
      .then(result => setAccess({ projectId, keys: result.pluginKeys }), cause => { if (!controller.signal.aborted) setError(message(cause)) })
    return () => controller.abort()
  }, [active, section, client, projectId, sources])
  const loadCatalog = useCallback((refresh = false, signal?: AbortSignal) =>
    client.api<AppCatalog>(`/apps/catalog${refresh ? "?refresh=1" : ""}`, undefined, signal ?? AbortSignal.timeout(70_000))
      .then(result => { setCatalog(result); rememberAppNames(result.items); setError("") }, cause => { if (!signal?.aborted) setError(message(cause)) }), [client])
  const previousSlugs = new Set(catalogMembership.current?.split(","))
  const connectedSlugs = [...new Set(connections
    .filter(row => row.status === "connected" || row.status === "reconnect" || previousSlugs.has(row.toolkitSlug))
    .map(row => row.toolkitSlug))].sort().join(",")
  useEffect(() => {
    if (!key?.configured) return
    const controller = new AbortController()
    const refresh = catalogMembership.current !== undefined && catalogMembership.current !== connectedSlugs
    catalogMembership.current = connectedSlugs
    void loadCatalog(refresh, controller.signal)
    return () => controller.abort()
  }, [key?.configured, connectedSlugs, loadCatalog])
  const signingIn = connections.some(connection => connection.status === "pending")
  useEffect(() => {
    if (!signingIn) return
    const controller = new AbortController()
    const timer = setInterval(() => void client.api<AppConnectionView[]>("/apps/connections", undefined, controller.signal).then(setConnections, () => {}), 2000)
    return () => { clearInterval(timer); controller.abort() }
  }, [client, signingIn])
  useEffect(() => {
    if (!active) {
      setSelected(undefined)
      setRemoving(undefined)
    }
  }, [active])
  useEffect(() => {
    if (!active || !selected) return
    const close = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) setSelected(undefined) }
    window.addEventListener("keydown", close)
    return () => window.removeEventListener("keydown", close)
  }, [active, selected])

  const accounts = useMemo(() => {
    const groups = new Map<string, AppConnectionView[]>()
    for (const connection of connections) groups.set(connection.toolkitSlug, [...groups.get(connection.toolkitSlug) ?? [], connection])
    return groups
  }, [connections])
  // Typing stays responsive while the list filters in the background.
  const query = useDeferredValue(search.trim().toLowerCase())
  const searchable = useMemo(() => (catalog?.items ?? []).map(item => ({ item, text: `${item.name} ${item.slug} ${item.description} ${item.categories.join(" ")}`.toLowerCase() })), [catalog])
  const byCategory = useMemo(() => {
    const categories = new Map<string, AppCatalogEntry[]>()
    for (const item of (catalog?.items ?? []).slice().sort((a, b) => a.name.localeCompare(b.name))) {
      for (const category of new Set(categoriesOf(item))) {
        const entries = categories.get(category)
        if (entries) entries.push(item)
        else categories.set(category, [item])
      }
    }
    return [...categories].sort(([a], [b]) => a.localeCompare(b))
  }, [catalog])
  const items = useMemo(() => searchable.filter(entry => !query || entry.text.includes(query)).map(entry => entry.item), [query, searchable])
  const groups = useMemo<{ title: string; anchor?: string; entries: AppCatalogEntry[] }[]>(() => {
    if (query) return [{ title: "Results", entries: items }]
    const featured = FEATURED.flatMap(slug => items.filter(item => item.slug === slug))
    return [{ title: "Popular", entries: featured }, ...byCategory.map(([name, entries]) =>
      ({ title: titleCase(name), anchor: categoryAnchor(name), entries }))]
  }, [byCategory, items, query])
  const browseRows = useMemo(() => groups.filter(group => group.entries.length).map(group => (
    <section key={group.anchor ?? group.title} className="mt-9">
      <h2 id={group.anchor} tabIndex={group.anchor ? -1 : undefined} className="mb-4 scroll-mt-4 text-base leading-tight font-semibold tracking-tight">{group.title}</h2>
      <div className="flex flex-col gap-1">
        {Array.from({ length: Math.ceil(group.entries.length / catalogBatchSize) }, (_, index) =>
          <CatalogBatch key={index} entries={group.entries} offset={index * catalogBatchSize} title={group.title}
            accounts={accounts} selected={selected} select={setSelected} />)}
      </div>
    </section>
  )), [groups, accounts, selected])
  useLayoutEffect(() => {
    if (!active || !jump || section !== "browse" || query) return
    const heading = document.getElementById(jump)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: "start" })
    setJump(undefined)
  }, [active, jump, query, section])
  const connectedApps = [...accounts].filter(([slug, rows]) => !query || matches(`${slug} ${rows.map(row => `${row.name} ${accountLabel(row) ?? ""}`).join(" ")}`, query))
  const plugins: Plugin[] = (sources ?? []).flatMap(source => source.plugins.filter(plugin => plugin.skills.length && !plugin.unavailableReason).map(plugin => ({ ...plugin, source })))
    .filter(plugin => !query || matches(`${plugin.name} ${plugin.description} ${plugin.skills.map(skill => skill.name).join(" ")}`, query))
  const selectedPlugin = section === "skills" ? plugins.find(plugin => plugin.key === selected) : undefined
  const selectedApp = section !== "skills" && selected ? catalog?.items.find(item => item.slug === selected)
    ?? (accounts.get(selected) && { slug: selected, name: accounts.get(selected)![0].name }) : undefined

  async function sourceAction(id: string, body: object) {
    setBusy(id); setError("")
    try { setSources(await client.api<PluginSourceView[]>("/plugins/sources", body, AbortSignal.timeout(180_000))); return true }
    catch (cause) { setError(message(cause)); return false } finally { setBusy("") }
  }

  async function togglePlugin(key: string, on: boolean) {
    if (!projectId || !enabled) return
    setBusy(key); setError("")
    try {
      const result = await client.api<ProjectPlugins>("/apps/project", { projectId, pluginKey: key, enabled: on })
      setAccess(current => current?.projectId === projectId ? { projectId, keys: result.pluginKeys } : current)
    } catch (cause) { setError(message(cause)) } finally { setBusy("") }
  }

  return <Tabs orientation="vertical" value={section} onValueChange={value => { setSection(value); setJump(undefined); setSelected(undefined) }}
    className="min-h-0 min-w-0 flex-1 gap-0 bg-background">
    <NavigationSidebar title="Apps" header={sidebarHeader}>
      <NavigationSearch label={section === "skills" ? "Search skills" : "Search apps"} value={search} onChange={setSearch} />
      <div className="min-h-0 overflow-y-auto px-2.5 pb-3">
        <TabsList aria-label="Apps sections" variant="navigation" className="w-full">
          <TabsTrigger className={navigationPillClass} value="browse"><Icon icon={DashboardSquare01Icon} />Browse</TabsTrigger>
          <TabsTrigger className={navigationPillClass} value="connected"><Icon icon={Link01Icon} />Connected</TabsTrigger>
          <TabsTrigger className={navigationPillClass} value="skills"><Icon icon={CubeIcon} />Skills</TabsTrigger>
        </TabsList>
        {key?.configured && byCategory.length > 0 && <nav aria-label="App categories" className="mt-4">
          <h2 className="mb-1 px-2.5 text-xs leading-snug font-semibold tracking-[0.05em] text-muted-foreground uppercase">Categories</h2>
          {byCategory.map(([name]) => <button type="button" key={name} title={titleCase(name)}
            className="block w-full truncate rounded-md py-1.5 ps-4 pe-2.5 text-start text-[13px] leading-snug font-normal hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            onClick={() => { setSection("browse"); setSearch(""); setSelected(undefined); setJump(categoryAnchor(name)) }}>
            {titleCase(name)}
          </button>)}
        </nav>}
      </div>
    </NavigationSidebar>
    <TabsContent key={section} value={section} className="@container/apps relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {header}
    <ScrollEdges label="Apps and skills" className="@container/app-list" viewportClassName="px-[clamp(12px,4vw,40px)] pb-12" bottom={false}>
      <div className="mx-auto max-w-6xl">
        {section === "skills" && <h2 className="pt-5 text-lg font-semibold tracking-tight">Skills</h2>}
        {error && <p role="alert" className="mt-6 flex items-center gap-2 text-sm text-destructive wrap-anywhere"><Icon icon={Alert02Icon} className="size-4 shrink-0" />{error}</p>}

        {section === "browse" && (key && !key.configured ? <KeyPrompt client={client} saved={setKey} /> : <>
          {catalog?.stale && <p role="status" className="mt-6 text-sm text-muted-foreground">Showing the saved catalog. {catalog.error}</p>}
          {!catalog && !error && <div role="status" className="mt-10 grid gap-x-8 gap-y-1 @min-[620px]/app-list:grid-cols-2"><span className="sr-only">Loading apps</span>
            {Array.from({ length: 8 }, (_, index) => <div key={index} className="flex items-center gap-4 p-3 motion-safe:animate-pulse"><div className="size-11 rounded-xl bg-muted" /><div className="flex-1 space-y-2"><div className="h-3 w-24 rounded bg-muted" /><div className="h-3 w-3/4 rounded bg-muted" /></div></div>)}</div>}
          {catalog && !items.length && <p className="py-20 text-center text-sm text-muted-foreground">No apps match. Try another name.</p>}
          {browseRows}
        </>)}

        {section === "connected" && <>
          {!connectedApps.length ? <p className="py-20 text-center text-sm text-muted-foreground">{connections.length ? "No connected apps match." : "No apps connected yet. Browse apps to connect one."}</p>
            : <Group title="Connected apps">{connectedApps.map(([slug, rows]) => {
              const label = rows.map((row, index) => accountLabel(row) ?? `Account ${index + 1}`).join(", ")
              const name = catalog?.items.find(item => item.slug === slug)?.name ?? rows[0].name
              return <AppRow key={slug} slug={slug} name={name} tag={label} state={rowState(rows)} selected={selected === slug} select={setSelected} />
            })}</Group>}
          {key?.configured && <p className="mt-12 text-xs text-muted-foreground">
            {key.source === "environment" ? "The Composio key is set by COMPOSIO_API_KEY in the hub environment." : <>The Composio key is saved in this computer’s credential store. <button type="button" className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:underline" onClick={() => setRemoving("key")}>Remove key</button></>}
            {" "}<button type="button" className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:underline" disabled={busy === "check"}
              onClick={() => { setBusy("check"); void client.api<AppConnectionView[]>("/apps/check", {}).then(setConnections, cause => setError(message(cause))).finally(() => setBusy("")) }}>{busy === "check" ? "Checking…" : "Check accounts"}</button>
          </p>}
        </>}

        {section === "skills" && <>
          <form className="mt-8 flex max-w-xl gap-2" onSubmit={event => {
            event.preventDefault()
            void sourceAction("add", { action: "add", url: sourceUrl, projectId: enableOnAdd ? projectId : undefined })
              .then(added => { if (added) { setSourceUrl(""); setSearch("") } })
          }}>
            <Input aria-label="Marketplace repository" spellCheck={false} autoCapitalize="none" placeholder="Add a marketplace: owner/repo or https://…" value={sourceUrl}
              disabled={!!busy} className="h-10 rounded-full" onChange={event => { setSourceUrl(event.target.value); setError("") }} />
            <Button type="submit" className="h-10 rounded-full px-5" disabled={!!busy || !sourceUrl.trim()}>{busy === "add" ? "Adding…" : projectId && enableOnAdd ? "Add & enable" : "Add"}</Button>
          </form>
          {project?.id && <label className="mt-3 flex w-fit items-center gap-2 text-sm wrap-anywhere">
            <Switch size="sm" disabled={!!busy} checked={enableOnAdd} onCheckedChange={setEnableOnAdd} />
            Enable all skills from this repository in {projectName(project)}
          </label>}
          <p className="mt-2 text-xs text-muted-foreground">Public Git repositories in the Claude Code plugin format. Skills are read as text, and Helios never runs their files.</p>
          <p className="mt-2 text-xs text-muted-foreground">{project?.id
            ? <>Turn on a plugin below to use its skills under / in {projectName(project)}.</>
            : "To use skills under /, turn on plugins in the project’s settings under Apps."}</p>
          {sources && !sources.length && <p className="py-20 text-center text-sm text-muted-foreground">No marketplaces yet. Add one to browse its skills.</p>}
          {sources && sources.length > 0 && query && !plugins.length && <p className="py-20 text-center text-sm text-muted-foreground">No skills match.</p>}
          {(sources ?? []).map(source => {
            const entries = plugins.filter(plugin => plugin.source.id === source.id)
            if (query && !entries.length && !source.error) return null
            // Every marketplace keeps its own Update and Remove, so a failed download can be retried or removed.
            return <section key={source.id} className="mt-9">
              <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 className="text-sm font-medium">{source.name}</h2>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={source.url}>{source.url}</span>
                <Button size="sm" variant="ghost" className="rounded-full" disabled={!!busy || source.updating}
                  onClick={() => void sourceAction(source.id, { action: "refresh", id: source.id })}>{busy === source.id || source.updating ? "Updating…" : source.error ? "Retry" : "Update"}</Button>
                <Button size="sm" variant="ghost" className="rounded-full" disabled={!!busy} onClick={() => setRemoving(source)}>Remove</Button>
              </div>
              {source.error && <p className="mb-3 text-sm text-destructive wrap-anywhere">{source.error}</p>}
              {!entries.length && !source.error && <p className="text-sm text-muted-foreground">No skills found in this marketplace.</p>}
              {entries.length > 0 && <ul className="grid gap-x-8 gap-y-1 @min-[620px]/app-list:grid-cols-2">{entries.map(plugin => <li key={plugin.key} className={cn(rowItemClass, "flex items-center gap-3 pe-3")}>
              <button type="button" aria-pressed={selected === plugin.key} className={cn(rowClass, "min-w-0")} onClick={() => setSelected(plugin.key)}>
                <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground"><Icon icon={CubeIcon} className="size-5" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{plugin.name}</span>
                  <span className="mt-0.5 block truncate text-sm text-muted-foreground">{plugin.description || plugin.skills.map(skill => `/${skill.name}`).join(" ")}</span></span>
                <span className="shrink-0 text-xs text-muted-foreground">{plugin.skills.length} skill{plugin.skills.length === 1 ? "" : "s"}</span>
              </button>
              {project?.id && <Switch aria-label={`Enable ${plugin.name} in ${projectName(project)}`} disabled={!!busy || !enabled || source.updating}
                checked={enabled?.includes(plugin.key) ?? false} onCheckedChange={on => void togglePlugin(plugin.key, on)} />}
            </li>)}</ul>}
            </section>
          })}
        </>}
      </div>
    </ScrollEdges>
      </div>
    {active && selectedApp && <AppDetails key={selectedApp.slug} client={client} app={selectedApp} accounts={accounts.get(selectedApp.slug) ?? []} configured={Boolean(key?.configured)}
      changed={setConnections} close={() => setSelected(undefined)} />}
    {active && selectedPlugin && <PluginDetails key={selectedPlugin.key} plugin={selectedPlugin} close={() => setSelected(undefined)} busy={busy}
      update={() => void sourceAction(selectedPlugin.source.id, { action: "refresh", id: selectedPlugin.source.id })} remove={() => setRemoving(selectedPlugin.source)} />}
    {active && removing === "key" && <ConfirmRemove title="Remove the Composio key?" action="Remove key" close={() => setRemoving(undefined)}
      description="Agents lose access to connected apps until you add a key again. Accounts stay in Composio."
      run={async () => setKey(await client.api<AppKeyStatus>("/apps/key", { remove: true }))} />}
    {active && removing && removing !== "key" && <ConfirmRemove title={`Remove ${removing.name}?`} action="Remove marketplace" close={() => setRemoving(undefined)}
      description="Its plugins are turned off in every project and the downloaded copy is deleted."
      run={async () => { setSources(await client.api<PluginSourceView[]>("/plugins/sources", { action: "remove", id: removing.id })); setSelected(undefined) }} />}
    </TabsContent>
  </Tabs>
}
