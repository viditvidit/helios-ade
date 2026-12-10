import { previewLoopback, type PreviewRoute } from "@/shared/previewPorts"
import { useExternalPreviewPreference } from "@/shared/useExternalPreviewPreference"
import type { FileRoot } from "@/features/Sessions"
import { useWorkspaceAccess } from "@/features/Hub"
import { resolveBrowserAddress } from "./browserAddress"
import { useProjectServers } from "./useProjectServers"
import { usePreference } from "@/shared/PreferencesProvider"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { describePreviewElement } from "./previewElement"
import { listen } from "@tauri-apps/api/event"
import { Alert02Icon, ArrowLeft01Icon, ArrowRight01Icon, Cursor01Icon, Globe02Icon, LinkSquare01Icon, ReloadIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode, Ref } from "react"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"

type Bounds = { left: number; top: number; width: number; height: number }
type HistoryAction = "back" | "forward" | "reload"
type Navigation = { loading: boolean | null; canGoBack: boolean | null; canGoForward: boolean | null }
type BrowserLocation = Navigation & { url: string | null; loadFailed: boolean }
type BrowserAction =
  | { kind: "attach"; url: string; bounds: Bounds; navigate: boolean; cutouts: Cutout[] }
  | { kind: "navigate"; url: string }
  | { kind: "layout"; bounds: Bounds | null; cutouts?: Cutout[] }
  | { kind: HistoryAction | "retry" | "openExternal" | "location" | "suspend" | "close" | "hideAll" | "closeAll" }

let browserQueue = Promise.resolve()
const closedTabs = new Set<string>()
const liveAddresses = new Map<string, string>()
const computerTabs = new Map<string, Map<string, string>>()

function browser(tabId: string, action: BrowserAction) {
  if (action.kind !== "close" && action.kind !== "hideAll" && action.kind !== "closeAll" && closedTabs.has(tabId)) return Promise.resolve(null)
  // Layout and lifetime changes must reach the native child view in React's order.
  const result = browserQueue.then(() => invoke<BrowserLocation | string | null>("browser_control", { sessionId: tabId, action }))
  browserQueue = result.then(() => {}, () => {})
  return result
}

// Clear any native previews left attached to this window by a full reload or dev HMR pass.
if (typeof window !== "undefined" && isTauri()) {
  void browser("window", { kind: "closeAll" }).catch(() => {})
  const clearWindowPreviews = () => {
    void invoke("browser_control", { sessionId: "window", action: { kind: "closeAll" } }).catch(() => {})
  }
  window.addEventListener("pagehide", clearWindowPreviews)
  import.meta.hot?.dispose(() => {
    window.removeEventListener("pagehide", clearWindowPreviews)
    clearWindowPreviews()
  })
}

export function hideWindowBrowsers() {
  if (isTauri()) void browser("window", { kind: "hideAll" }).catch(() => {})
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

const modalSelector = 'dialog[open], [data-slot="dialog-overlay"], [aria-modal="true"]'
const overlaySelector = `${modalSelector}, [role="dialog"], [data-slot="select-content"], [data-radix-popper-content-wrapper] > *, [data-browser-overlay], [data-composer-slot] [data-composer-position] > *`
type Cutout = Bounds & { radius: number }

function browserOverlays({ left, top, width, height }: Bounds) {
  const cutouts: Cutout[] = []
  for (const overlay of document.querySelectorAll(overlaySelector)) {
    const style = getComputedStyle(overlay)
    if (style.visibility !== "visible") continue
    const rect = overlay.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0 || rect.left >= left + width || rect.right <= left ||
        rect.top >= top + height || rect.bottom <= top) continue
    if (overlay.matches(modalSelector) || !navigator.platform.startsWith("Mac")) return null
    const cutoutWidth = Math.ceil(rect.right) - Math.floor(rect.left)
    const cutoutHeight = Math.ceil(rect.bottom) - Math.floor(rect.top)
    // rounded-full computes to calc(infinity * 1px); the native clip accepts at most half the shorter side.
    const radius = Math.min(parseFloat(style.borderTopLeftRadius) || 0, cutoutWidth / 2, cutoutHeight / 2)
    cutouts.push({ left: Math.floor(rect.left), top: Math.floor(rect.top), width: cutoutWidth, height: cutoutHeight, radius })
  }
  return cutouts
}

function paneBounds(element: HTMLElement): Bounds | null {
  if (document.hidden || element.hidden || element.closest("[inert]") || getComputedStyle(element).visibility !== "visible") return null
  const area = element.getBoundingClientRect()
  const page = element.closest('[data-slot="workbench-view"]')?.getBoundingClientRect()
  const toolbar = element.closest('[data-slot="browser-pane"]')?.querySelector('[data-slot="browser-address"]')?.getBoundingClientRect()
  // Resizable panels round their percentages to three decimals, so a preserved pixel width drifts by a few
  // hundredths of a pixel each time a neighbor resizes. Absorb that noise: crossing a pixel boundary would
  // resize the native page and reflow its content.
  const snap = 0.05
  const left = Math.ceil(Math.max(0, area.left, page?.left ?? 0) - snap)
  const top = Math.ceil(Math.max(0, area.top + element.clientTop, page?.top ?? 0, toolbar?.bottom ?? 0) - snap)
  const width = Math.floor(Math.min(window.innerWidth, area.right, page?.right ?? window.innerWidth) + snap) - left
  const height = Math.floor(Math.min(window.innerHeight, area.bottom, page?.bottom ?? window.innerHeight) + snap) - top
  return width > 0 && height > 0 ? { left, top, width, height } : null
}

export type BrowserPage = { url: string; title: string; favicon: string | null }
type BrowserProps = {
  tabId: string; url?: string; directory: string; root?: FileRoot; preview?: PreviewRoute
  /** The project's folders; local dev servers started inside them appear as address suggestions. */
  projectRoots?: readonly FileRoot[]
  resolvePreview?: (route: PreviewRoute) => Promise<string>
  /** Receives the description of an element the person clicked in the browser. */
  pickElement?: (description: string) => void
  fullViewButton?: ReactNode
  onUrl: (url: string, preview?: PreviewRoute) => void; onPage: (page: BrowserPage) => void; launcher?: ReactNode
}

function scopedBrowserTab(id: string, scope: string) {
  let scopes = computerTabs.get(id)
  if (!scopes) { scopes = new Map(); computerTabs.set(id, scopes) }
  if (!scopes.has(scope)) scopes.set(scope, crypto.randomUUID())
  return scopes.get(scope)!
}

function BrowserAddress({ address, setAddress, navigate, onHistory, navigation, ready, input }: {
  address: string; setAddress: (value: string) => void; navigate: () => void; onHistory?: (action: HistoryAction) => void; navigation: Navigation; ready: boolean; input?: Ref<HTMLInputElement>
}) {
  return <form className={onHistory ? "flex min-h-[38px] shrink-0 items-center gap-1.5 px-[9px] py-0.5 max-[690px]:gap-[3px] max-[690px]:px-1.5" : "flex min-h-0 shrink-0 items-center gap-1.5"} data-slot="browser-address" aria-label="Browser address" onSubmit={event => {
    event.preventDefault()
    if (address.trim()) navigate()
  }}>
    {onHistory && <div className="flex shrink-0 gap-0.5" role="group" aria-label="Page navigation">
      <IconButton className="focus-visible:bg-accent" label="Back" title="Back" size="icon-xs" disabled={!ready || navigation.canGoBack === false} onClick={() => onHistory("back")}><Icon icon={ArrowLeft01Icon} /></IconButton>
      <IconButton className="focus-visible:bg-accent" label="Forward" title="Forward" size="icon-xs" disabled={!ready || navigation.canGoForward === false} onClick={() => onHistory("forward")}><Icon icon={ArrowRight01Icon} /></IconButton>
      <IconButton className="focus-visible:bg-accent" label="Refresh" title="Refresh" size="icon-xs" disabled={!ready} onClick={() => onHistory("reload")}><Icon className={navigation.loading ? "motion-safe:animate-spin" : undefined} icon={ReloadIcon} /></IconButton>
      <span className="sr-only" role="status">{navigation.loading ? "Loading page…" : ""}</span>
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
  const tabId = scopedBrowserTab(props.tabId, props.root ? JSON.stringify([props.root.computerId, props.root.directory]) : workspace.id ?? workspace.label(props.directory))
  return <BrowserView key={tabId} {...props} tabId={tabId} />
}

function BrowserView({ tabId, url, root, preview, resolvePreview, pickElement, fullViewButton, onUrl, onPage, launcher, projectRoots }: BrowserProps) {
  const browserRemember = usePreference(state => state.preferences.browserRemember)
  const browserHome = usePreference(state => state.preferences.browserHome)
  const browserSearch = usePreference(state => state.preferences.browserSearch)
  const { enabled: externalLocal } = useExternalPreviewPreference()
  const proxy = useRef<{ actual: string; route: PreviewRoute }>(undefined)
  const initialRoute = useRef(preview)
  const routeNeeded = useWorkspaceAccess().remote(root?.directory ?? "") && !root
  const resolve = useRef(resolvePreview)
  useEffect(() => { resolve.current = resolvePreview }, [resolvePreview])
  const host = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const initial = useRef(preview?.url || liveAddresses.get(tabId) || (browserRemember && url) || browserHome)
  const [address, setAddress] = useState(initial.current)
  const [error, setError] = useState("")
  const [toolbarError, setToolbarError] = useState("")
  const [connectionError, setConnectionError] = useState("")
  const [loadFailed, setLoadFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [navigation, setNavigation] = useState<Navigation>({ loading: null, canGoBack: false, canGoForward: false })
  const [still, setStill] = useState<string | null>(null)
  const [pageUrl, setPageUrl] = useState("")
  const [picking, setPicking] = useState(false)
  const mounted = useRef(true)
  const nativeLive = useRef(false)
  const [requested, setRequested] = useState(Boolean(initial.current))
  const servers = useProjectServers(projectRoots, !requested)
  const openUrl = useRef<(url: string, replace?: boolean) => void>(undefined)
  const pendingRoute = useRef<PreviewRoute>(undefined)
  const requestVersion = useRef(0)
  const saveUrl = useRef(onUrl)
  const savePage = useRef(onPage)
  useEffect(() => {
    saveUrl.current = onUrl
    savePage.current = onPage
  }, [onUrl, onPage])

  // Hide the native preview synchronously before paint when switching away or opening a blank New tab.
  useLayoutEffect(() => {
    if (!requested) hideWindowBrowsers()
    return () => {
      if (nativeLive.current) {
        nativeLive.current = false
        void browser(tabId, { kind: "layout", bounds: null }).catch(() => {})
      }
    }
  }, [tabId, requested])

  useEffect(() => {
    const element = host.current
    if (!element) return

    let stopped = false
    let frame = 0
    let attached = false
    let attaching = false
    let busy = false
    let desired = ""
    let requestedByUser = false
    let loaded = ""
    let failed = ""
    let geometry = ""
    let layingOut = false
    let dirty = false
    let composer: Element | null = null
    let unlistenPage: (() => void) | undefined
    let unlistenLoad: (() => void) | undefined
    void listen<[string, BrowserPage]>("browser-page", ({ payload: [id, page] }) => {
      if (!stopped && id === tabId) savePage.current(page)
    }).then(unlisten => {
      if (stopped) unlisten()
      else unlistenPage = unlisten
    }).catch(() => {})
    void listen<string>("browser-load", ({ payload }) => {
      if (payload === `preview-${tabId}`) locate()
    }).then(unlisten => {
      if (stopped) unlisten()
      else unlistenLoad = unlisten
    }).catch(() => {})

    function remember(current: string) {
      if (current === loaded) return
      loaded = current
      setPageUrl(current)
      liveAddresses.set(tabId, current)
      const active = proxy.current
      let page: URL | undefined
      try { page = new URL(current) } catch { /* Ignore non-URL webview reports. */ }
      if (active && page && page.origin === new URL(active.actual).origin) {
        const logical = new URL(active.route.url)
        logical.pathname = page.pathname
        logical.search = page.search
        logical.hash = page.hash
        active.route = { ...active.route, url: logical.href }
        saveUrl.current(logical.href, active.route)
        if (document.activeElement !== input.current) setAddress(logical.href)
        return
      }
      // Keep the original route available for navigation back to the preview.
      if (document.activeElement !== input.current) setAddress(current)
      if (!active) saveUrl.current(current)
    }

    function report(error: unknown) {
      if (!stopped) setError(error instanceof Error ? error.message : String(error))
    }

    function move() {
      frame = 0
      if (stopped) return
      if (layingOut) { dirty = true; return }
      const slot = document.querySelector("[data-composer-slot]")
      if (slot !== composer) {
        if (composer) size.unobserve(composer)
        if (slot) size.observe(slot)
        composer = slot
      }
      const bounds = paneBounds(element!)
      const cutouts = bounds ? browserOverlays(bounds) : []
      if (!attached) {
        if (!bounds || !cutouts || !desired || attaching || desired === failed) return
        const target = desired
        attaching = true
        nativeLive.current = true
        void browser(tabId, { kind: "attach", url: target, bounds, navigate: requestedByUser, cutouts })
          .then(() => {
            if (stopped) return
            attached = true
            setReady(true)
            if (desired === target && requestedByUser) remember(target)
            geometry = JSON.stringify([bounds, cutouts])
            locate()
            schedule()
            if (desired && desired !== target) openUrl.current?.(desired)
          })
          .catch((error: unknown) => { failed = target; report(error) })
          .finally(() => { attaching = false })
        return
      }
      const key = cutouts ? JSON.stringify([bounds, cutouts]) : "suspended"
      if (geometry === key) return
      geometry = key
      // Send only one layout at a time. On completion, re-measure only if another change arrived.
      layingOut = true
      dirty = false
      void browser(tabId, cutouts ? { kind: "layout", bounds, cutouts } : { kind: "suspend" })
        .then(image => { if (!stopped) setStill(typeof image === "string" ? image : null) })
        .catch(report)
        .finally(() => {
          layingOut = false
          if (dirty && !stopped) { dirty = false; schedule() }
        })
    }

    function schedule() {
      if (!stopped && !frame) frame = requestAnimationFrame(move)
    }

    function locate() {
      if (!attached || stopped || busy || document.hidden) return
      busy = true
      // Read-only polling runs off browserQueue so layout and hide updates never wait behind it.
      void invoke<BrowserLocation | null>("browser_control", { sessionId: tabId, action: { kind: "location" } })
        .then(location => {
          if (!location || typeof location === "string" || stopped) return
          const { url, loading, canGoBack, canGoForward, loadFailed } = location
          setNavigation(current => current.loading === loading && current.canGoBack === canGoBack && current.canGoForward === canGoForward
            ? current : { loading, canGoBack, canGoForward })
          setLoadFailed(loadFailed)
          if (url && !loadFailed) remember(url)
        })
        .catch(report)
        .finally(() => { busy = false })
    }

    openUrl.current = (url, replace = true) => {
      desired = url
      requestedByUser = replace
      failed = ""
      if (attached) {
        void browser(tabId, { kind: "navigate", url })
          .then(() => { if (!stopped && desired === url) remember(url) })
          .catch(report)
      } else {
        schedule()
      }
    }

    // Defer to rAF so nested panel groups finish preserve-pixel-size before measuring bounds.
    const size = new ResizeObserver(schedule)
    size.observe(element)
    // Native views paint above DOM overlays. Popper also positions its wrapper after mounting.
    const overlays = new MutationObserver(schedule)
    overlays.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "data-state", "hidden", "inert", "style"] })
    document.addEventListener("animationend", schedule, true)
    document.addEventListener("transitionend", schedule, true)
    window.addEventListener("resize", schedule)
    window.addEventListener("scroll", schedule, true)
    document.addEventListener("visibilitychange", schedule)
    const watch = window.setInterval(locate, 750)
    let resolving = false
    let connectionLost = false
    async function restore() {
      if (!initial.current) return
      const version = requestVersion.current
      resolving = true
      try {
        const page = new URL(initial.current)
        const route = routeFor(page, initialRoute.current)
        pendingRoute.current = route
        const actual = await target(page.href, route)
        if (stopped || version !== requestVersion.current) return
        proxy.current = route ? { actual, route } : undefined
        const last = liveAddresses.get(tabId)
        openUrl.current?.(actual, !last || new URL(last).origin !== new URL(actual).origin)
      } catch (error) {
        if (!stopped && version === requestVersion.current) {
          connectionLost = Boolean(pendingRoute.current)
          setConnectionError(String(error))
        }
      } finally { resolving = false }
    }
    void restore()
    const reconnect = window.setInterval(() => {
      const active = proxy.current
      const route = active?.route ?? pendingRoute.current
      if (resolving || !route || route.computerId === "local" || !resolve.current || document.hidden) return
      const version = requestVersion.current
      resolving = true
      void resolve.current(route).then(actual => {
        if (stopped || version !== requestVersion.current) return
        setConnectionError("")
        const previousOrigin = active && new URL(active.actual).origin
        const viewingPreview = !loaded || new URL(loaded).origin === previousOrigin
        if (!active) proxy.current = { actual, route }
        else active.actual = actual
        if (viewingPreview && (connectionLost || previousOrigin !== new URL(actual).origin)) openUrl.current?.(actual)
        connectionLost = false
      }).catch(error => {
        if (!stopped && version === requestVersion.current) {
          connectionLost = true
          setConnectionError(String(error))
        }
      }).finally(() => { resolving = false })
    }, 5000)
    schedule()

    return () => {
      stopped = true
      unlistenPage?.()
      unlistenLoad?.()
      openUrl.current = undefined
      cancelAnimationFrame(frame)
      window.clearInterval(watch)
      window.clearInterval(reconnect)
      size.disconnect()
      overlays.disconnect()
      document.removeEventListener("animationend", schedule, true)
      document.removeEventListener("transitionend", schedule, true)
      window.removeEventListener("resize", schedule)
      window.removeEventListener("scroll", schedule, true)
      document.removeEventListener("visibilitychange", schedule)
      if (nativeLive.current || attached || attaching) {
        nativeLive.current = false
        void browser(tabId, { kind: "layout", bounds: null }).catch(() => {})
      }
    }
  }, [tabId])

  function routeFor(url: URL, origin = root): PreviewRoute | undefined {
    if (!previewLoopback(url)) return
    if (origin) return { computerId: origin.computerId, directory: origin.directory, url: url.href }
    if (routeNeeded) throw new Error("The preview’s computer or checkout is unavailable.")
  }

  function target(url: string, route?: PreviewRoute) {
    if (!route || route.computerId === "local") return Promise.resolve(url)
    if (resolve.current) return resolve.current(route)
    return Promise.reject(new Error("Connect the hub to open this preview on its original computer."))
  }

  async function navigate(value = address, origin?: FileRoot) {
    setToolbarError("")
    let resolved: string
    try {
      resolved = resolveBrowserAddress(value, browserSearch)
    } catch (error) {
      setToolbarError(error instanceof Error ? error.message : String(error))
      return
    }

    setError("")
    setConnectionError("")
    setLoadFailed(false)
    setAddress(resolved)
    setRequested(true)
    const version = ++requestVersion.current
    try {
      const route = routeFor(new URL(resolved), origin)
      const url = await target(resolved, route)
      if (!openUrl.current || version !== requestVersion.current) return
      proxy.current = route ? { actual: url, route } : undefined
      pendingRoute.current = route
      saveUrl.current(resolved, route)
      input.current?.blur()
      openUrl.current(url)
    } catch (error) {
      if (openUrl.current && version === requestVersion.current) setError(error instanceof Error ? error.message : String(error))
    }
  }

  function navigateHistory(kind: HistoryAction) {
    setToolbarError("")
    if (kind === "reload" && pageFailed) {
      retry()
      return
    }
    setError("")
    input.current?.blur()
    void browser(tabId, { kind }).catch(error => setError(error instanceof Error ? error.message : String(error)))
  }

  function retry() {
    setToolbarError("")
    if (!loadFailed || connectionError) {
      void navigate()
      return
    }
    setError("")
    void browser(tabId, { kind: "retry" })
      .then(() => setLoadFailed(false))
      .catch(error => setError(String(error)))
  }

  const pageFailed = Boolean(error || connectionError || loadFailed)
  const loading = requested && !ready && !pageFailed
  const addressBar = <BrowserAddress input={input} address={address} setAddress={setAddress} navigate={() => void navigate()} ready={ready}
    navigation={loading ? { ...navigation, loading: true } : navigation} onHistory={requested ? navigateHistory : undefined} />
  const isLocal = URL.canParse(pageUrl) && previewLoopback(new URL(pageUrl))

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      void invoke("browser_pick", { sessionId: tabId, cancel: true }).catch(() => undefined)
    }
  }, [tabId])

  async function pick() {
    if (!pickElement) return
    if (picking) {
      await invoke("browser_pick", { sessionId: tabId, cancel: true }).catch(() => undefined)
      return
    }
    setToolbarError("")
    setPicking(true)
    try {
      const description = describePreviewElement(await invoke("browser_pick", { sessionId: tabId, cancel: false }))
      if (description && mounted.current) pickElement(description)
    } catch (error) {
      if (mounted.current) setToolbarError(error instanceof Error ? error.message : String(error))
    } finally {
      if (mounted.current) setPicking(false)
    }
  }

  const picker = pickElement && isTauri() && <IconButton size="icon-xs" label={picking ? "Cancel picking" : "Pick element"} title={picking ? "Cancel picking" : "Pick an element to add to the chat"}
    disabled={!picking && (!ready || !pageUrl || navigation.loading || pageFailed)} aria-pressed={picking} onClick={() => void pick()}><Icon icon={Cursor01Icon} /></IconButton>
  const external = ready && !pageFailed && isLocal && externalLocal && <IconButton size="icon-xs" title="Open in external browser"
    label="Open in external browser" onClick={() => void browser(tabId, { kind: "openExternal" }).catch(error => setToolbarError(String(error)))}>
    <Icon icon={LinkSquare01Icon} />
  </IconButton>
  const addressFeedback = toolbarError && <p role="alert" className="px-3 py-1 text-xs text-destructive wrap-anywhere">{toolbarError}</p>

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col data-start:grid data-start:grid-cols-1 data-start:grid-rows-[minmax(20px,1fr)_auto_minmax(20px,2fr)] data-start:overflow-y-auto" data-slot="browser-pane" data-start={!requested || undefined}>
      {requested ? <><div className="flex shrink-0 items-center gap-1 pe-2 [&_form]:min-w-0 [&_form]:flex-1">{addressBar}{picker}{fullViewButton}{external}</div>
        {picking && <p role="status" className="px-3 py-1 text-xs text-muted-foreground">Click an element in the preview. Press Escape to cancel.</p>}
        {addressFeedback}</> : <div className="grid w-full max-w-xl min-w-0 grid-cols-1 gap-4 justify-self-center row-start-2 px-[clamp(12px,6%,28px)]">
        {addressBar}
        {addressFeedback}
        {servers.length > 0 && <section aria-labelledby={`${tabId}-servers`} className="flex flex-col gap-0.5">
          <h2 id={`${tabId}-servers`} className="mb-1 px-2 text-[length:12px] text-muted-foreground">Running on this computer</h2>
          {servers.map(server => <Button key={JSON.stringify([server.root.directory, server.url])} type="button" variant="ghost" size="sm" className="justify-start gap-2 px-2 font-normal"
            onClick={() => void navigate(server.url, server.root)}>
            <Icon icon={Globe02Icon} />
            <span className="min-w-0 truncate">{server.name}</span>
            <span className="ms-auto shrink-0 text-muted-foreground tabular-nums">{server.url.replace("http://", "")}</span>
          </Button>)}
        </section>}
        {launcher}
        {fullViewButton && <div className="absolute end-2 top-1">{fullViewButton}</div>}
      </div>}
      {requested && pageFailed && <div className="flex min-h-0 flex-1 flex-col items-center justify-center-safe gap-4 overflow-y-auto border-t border-border/30 bg-background p-6 text-center">
        <div role="alert" className="flex max-w-sm flex-col items-center gap-2">
          <Icon icon={Alert02Icon} className="size-7 text-muted-foreground" />
          <h2 className="text-base font-medium">Couldn’t load this page</h2>
          <p className="text-sm text-muted-foreground wrap-anywhere">{error || connectionError || "Check the address and try again."}</p>
        </div>
        {(loadFailed || address.trim()) && <Button type="button" size="sm" variant="outline" onClick={retry}>Retry</Button>}
      </div>}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-background data-open:border-t data-open:border-border/30" ref={host} hidden={!requested || pageFailed} data-open={requested || undefined}>
        {still && <img src={still} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover object-left-top" />}
      </div>
    </div>
  )
}
