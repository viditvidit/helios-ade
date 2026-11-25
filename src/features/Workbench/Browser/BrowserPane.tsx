import { useWorkspaceAccess } from "@/features/Hub"
import { resolveBrowserAddress } from "./browserAddress"
import { usePreferences } from "@/shared/PreferencesProvider"
import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { Alert02Icon, ArrowLeft01Icon, ArrowRight01Icon, Globe02Icon, ReloadIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { useEffect, useRef, useState } from "react"
import type { ReactNode, Ref } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"

type Bounds = { left: number; top: number; width: number; height: number }
type HistoryAction = "back" | "forward" | "reload"
type BrowserAction =
  | { kind: "attach"; url: string; bounds: Bounds; navigate: boolean }
  | { kind: "navigate"; url: string }
  | { kind: "layout"; bounds: Bounds | null }
  | { kind: HistoryAction | "openExternal" | "location" | "close" }

let browserQueue = Promise.resolve()
const closedTabs = new Set<string>()
const liveAddresses = new Map<string, string>()
const computerTabs = new Map<string, Map<string, string>>()

function browser(tabId: string, action: BrowserAction) {
  if (action.kind !== "close" && closedTabs.has(tabId)) return Promise.resolve(null)
  // Layout and lifetime changes must reach the native child view in React's order.
  const result = browserQueue.then(() => invoke<string | null>("browser_control", { sessionId: tabId, action }))
  browserQueue = result.then(() => {}, () => {})
  return result
}

export function closeBrowser(tabId: string) {
  const ids = [tabId, ...computerTabs.get(tabId)?.values() ?? []]
  computerTabs.delete(tabId)
  return Promise.all(ids.map(id => { liveAddresses.delete(id); return browser(id, { kind: "close" }) })).then(() => null)
}

export function discardBrowser(tabId: string) {
  for (const id of [tabId, ...computerTabs.get(tabId)?.values() ?? []]) {
    void browser(id, { kind: "layout", bounds: null }).catch(() => {})
    closedTabs.add(id)
  }
  return closeBrowser(tabId)
}

const overlaySelector = 'dialog[open], [data-slot="dialog-overlay"], [data-slot="select-content"], [data-slot="thread-menu"], [data-slot="workspace-menu"], [data-separator="active"]'

function paneBounds(element: HTMLElement): Bounds | null {
  if (document.hidden || document.querySelector(overlaySelector)) return null
  const area = element.getBoundingClientRect()
  const page = element.closest('[data-slot="workbench-view"]')?.getBoundingClientRect()
  const header = element.closest('[data-slot="workbench"]')?.querySelector('[data-slot="workbench-header"]')?.getBoundingClientRect()
  const toolbar = element.closest('[data-slot="browser-pane"]')?.querySelector('[data-slot="browser-address"]')?.getBoundingClientRect()
  const left = Math.ceil(Math.max(0, area.left, page?.left ?? 0))
  const top = Math.ceil(Math.max(0, area.top + element.clientTop, page?.top ?? 0, header?.bottom ?? 0, toolbar?.bottom ?? 0))
  const width = Math.floor(Math.min(window.innerWidth, area.right, page?.right ?? window.innerWidth)) - left
  const height = Math.floor(Math.min(window.innerHeight, area.bottom, page?.bottom ?? window.innerHeight)) - top
  return width > 0 && height > 0 ? { left, top, width, height } : null
}

export type BrowserPage = { url: string; title: string; favicon: string | null }
type BrowserProps = { tabId: string; url?: string; directory: string; onUrl: (url: string) => void; onPage: (page: BrowserPage) => void; launcher?: ReactNode }

function scopedBrowserTab(id: string, scope: string) {
  let scopes = computerTabs.get(id)
  if (!scopes) { scopes = new Map(); computerTabs.set(id, scopes) }
  if (!scopes.has(scope)) scopes.set(scope, crypto.randomUUID())
  return scopes.get(scope)!
}

function BrowserAddress({ address, setAddress, navigate, onHistory, input }: {
  address: string; setAddress: (value: string) => void; navigate: () => void; onHistory?: (action: HistoryAction) => void; input?: Ref<HTMLInputElement>
}) {
  return <form className={onHistory ? "flex min-h-[38px] shrink-0 items-center gap-1.5 px-[9px] py-0.5 max-[690px]:gap-[3px] max-[690px]:px-1.5" : "flex min-h-0 shrink-0 items-center gap-1.5"} data-slot="browser-address" aria-label="Browser address" onSubmit={event => {
    event.preventDefault()
    if (address.trim()) navigate()
  }}>
    {onHistory && <div className="flex shrink-0 gap-0.5" role="group" aria-label="Page navigation">
      <IconButton className="focus-visible:bg-accent" label="Back" title="Back" size="icon-xs" onClick={() => onHistory("back")}><Icon icon={ArrowLeft01Icon} /></IconButton>
      <IconButton className="focus-visible:bg-accent" label="Forward" title="Forward" size="icon-xs" onClick={() => onHistory("forward")}><Icon icon={ArrowRight01Icon} /></IconButton>
      <IconButton className="focus-visible:bg-accent" label="Refresh" title="Refresh" size="icon-xs" onClick={() => onHistory("reload")}><Icon icon={ReloadIcon} /></IconButton>
    </div>}
    <InputGroup className={`h-7 min-w-0 flex-1 rounded-md border-0 bg-(--settings-surface) dark:bg-(--settings-surface) has-[input:focus-visible]:bg-accent! ${onHistory ? "" : "h-auto! min-h-11 rounded-2xl!"}`}>
      <InputGroupAddon className={onHistory ? undefined : "ps-3"}><Icon icon={Globe02Icon} /></InputGroupAddon>
      <InputGroupInput className={`placeholder:text-[color-mix(in_srgb,var(--muted-foreground)_82%,var(--card))] ${onHistory ? "text-[length:12px]" : "text-[length:14px]"}`} ref={input} aria-label="Browser address" autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder="Enter a URL" value={address} onChange={event => setAddress(event.currentTarget.value)} />
    </InputGroup>
    <Button type="submit" tabIndex={-1} className="sr-only">Open URL</Button>
  </form>
}

export function BrowserPane(props: BrowserProps) {
  const workspace = useWorkspaceAccess()
  const tabId = scopedBrowserTab(props.tabId, workspace.id ?? workspace.label(props.directory))
  return <BrowserView key={tabId} {...props} tabId={tabId} />
}

function BrowserView({ tabId, url, directory, onUrl, onPage, launcher }: BrowserProps) {
  const workspace = useWorkspaceAccess()
  const { preferences } = usePreferences()
  const host = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const initial = useRef(liveAddresses.get(tabId) || (workspace.remote(directory) ? "" : (preferences.browserRemember && url) || preferences.browserHome))
  const [address, setAddress] = useState(initial.current)
  const [error, setError] = useState("")
  const [ready, setReady] = useState(false)
  const [requested, setRequested] = useState(Boolean(initial.current))
  const openUrl = useRef<(url: string) => void>(undefined)
  const saveUrl = useRef(onUrl)
  const savePage = useRef(onPage)
  useEffect(() => {
    saveUrl.current = onUrl
    savePage.current = onPage
  }, [onUrl, onPage])

  useEffect(() => {
    const element = host.current
    if (!element) return

    let stopped = false
    let frame = 0
    let attached = false
    let attaching = false
    let busy = false
    let desired = initial.current
    let requestedByUser = false
    let loaded = ""
    let failed = ""
    let geometry = ""
    let modal = Boolean(document.querySelector(overlaySelector))
    let unlistenPage: (() => void) | undefined
    void listen<[string, BrowserPage]>("browser-page", ({ payload: [id, page] }) => {
      if (!stopped && id === tabId) savePage.current(page)
    }).then(unlisten => {
      if (stopped) unlisten()
      else unlistenPage = unlisten
    }).catch(() => {})

    function remember(current: string) {
      if (current === loaded) return
      loaded = current
      liveAddresses.set(tabId, current)
      if (document.activeElement !== input.current) setAddress(current)
      if (!workspace.remote(directory)) saveUrl.current(current)
    }

    function report(error: unknown) {
      if (!stopped) setError(error instanceof Error ? error.message : String(error))
    }

    function move() {
      frame = 0
      const bounds = paneBounds(element!)
      if (!attached) {
        if (!bounds || !desired || attaching || desired === failed) return
        const target = desired
        attaching = true
        void browser(tabId, { kind: "attach", url: target, bounds, navigate: requestedByUser })
          .then(() => {
            if (stopped) return
            attached = true
            setReady(true)
            if (requestedByUser) remember(target)
            geometry = ""
            locate()
            schedule()
            if (desired && desired !== target) openUrl.current?.(desired)
          })
          .catch((error: unknown) => { failed = target; report(error) })
          .finally(() => { attaching = false })
        return
      }
      const key = JSON.stringify(bounds)
      if (geometry === key) return
      geometry = key
      void browser(tabId, { kind: "layout", bounds }).catch(report)
    }

    function schedule() {
      if (!stopped && !frame) frame = requestAnimationFrame(move)
    }

    function locate() {
      if (!attached || stopped || busy || document.hidden) return
      busy = true
      void browser(tabId, { kind: "location" })
        .then((url) => { if (url && !stopped) remember(url) })
        .catch(report)
        .finally(() => { busy = false })
    }

    openUrl.current = (url) => {
      desired = url
      requestedByUser = true
      failed = ""
      if (attached) {
        void browser(tabId, { kind: "navigate", url })
          .then(() => { if (!stopped) remember(url) })
          .catch(report)
      } else {
        schedule()
      }
    }

    const size = new ResizeObserver(schedule)
    size.observe(element)
    // Native views paint above the renderer. Hide them when a DOM dialog opens.
    const dialogs = new MutationObserver(() => {
      const next = Boolean(document.querySelector(overlaySelector))
      if (next !== modal) { modal = next; schedule() }
    })
    dialogs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "data-state", "data-separator"] })
    window.addEventListener("resize", schedule)
    window.addEventListener("scroll", schedule, true)
    document.addEventListener("visibilitychange", schedule)
    const watch = window.setInterval(locate, 750)
    schedule()

    return () => {
      stopped = true
      unlistenPage?.()
      openUrl.current = undefined
      cancelAnimationFrame(frame)
      window.clearInterval(watch)
      size.disconnect()
      dialogs.disconnect()
      window.removeEventListener("resize", schedule)
      window.removeEventListener("scroll", schedule, true)
      document.removeEventListener("visibilitychange", schedule)
      if (attached || attaching) void browser(tabId, { kind: "layout", bounds: null }).catch(() => {})
    }
  }, [tabId])

  async function navigate() {
    setError("")
    try {
      const resolved = resolveBrowserAddress(address, preferences.browserSearch)
      const url = await workspace.preview(resolved, directory)
      if (!openUrl.current) return
      if (workspace.remote(directory)) saveUrl.current(resolved)
      setAddress(url)
      setRequested(true)
      input.current?.blur()
      openUrl.current(url)
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  function navigateHistory(kind: HistoryAction) {
    setError("")
    input.current?.blur()
    void browser(tabId, { kind }).catch(error => setError(error instanceof Error ? error.message : String(error)))
  }

  const addressBar = <BrowserAddress input={input} address={address} setAddress={setAddress} navigate={navigate} onHistory={ready ? navigateHistory : undefined} />
  const browserError = error && <Alert variant="destructive" className="mx-1.5 my-1 w-auto"><Icon icon={Alert02Icon} /><AlertTitle>Browser error</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>

  return (
    <div className="flex min-h-full min-w-0 flex-[1_0_auto] flex-col data-start:grid data-start:grid-cols-1 data-start:grid-rows-[minmax(20px,1fr)_auto_minmax(20px,2fr)]" data-slot="browser-pane" data-start={!requested || undefined}>
      {requested ? <>{addressBar}{browserError}</> : <div className="grid w-full max-w-xl min-w-0 grid-cols-1 gap-4 justify-self-center row-start-2 px-[clamp(12px,6%,28px)]">
        {addressBar}
        {browserError}
        {launcher}
      </div>}
      <div className="min-h-[60px] flex-1 overflow-hidden bg-background data-open:border-t data-open:border-border/30" ref={host} hidden={!requested} data-open={ready || undefined}>
        {!ready && requested && !error && <p className="px-3 py-2 wrap-anywhere text-[12px] text-muted-foreground [&[role=alert]]:text-destructive" role="status">Opening page…</p>}
      </div>
    </div>
  )
}
