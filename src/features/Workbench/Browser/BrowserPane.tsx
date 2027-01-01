import { previewLoopback, type PreviewRoute } from "@/shared/previewPorts"
import { useExternalPreviewPreference } from "@/shared/useExternalPreviewPreference"
import type { FileRoot } from "@/features/Sessions"
import { useWorkspaceAccess } from "@/features/Hub"
import type { DownloadNotice } from "./BrowserLibrary"
import { BrowserFind } from "./BrowserFind"
import { DeviceToolbar, ResizeViewport, fitDevice, type Device } from "./DeviceToolbar"
import { BrowserMenu, type BrowserTool } from "./BrowserMenu"
import { resolveBrowserAddress } from "./browserAddress"
import { useSearchSuggestions } from "./useSearchSuggestions"
import { useProjectServers } from "./useProjectServers"
import { usePreference } from "@/shared/PreferencesProvider"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { describePreviewElement } from "./previewElement"
import { addressSuggestions, recordVisit, rememberIcon, shortAddress, siteIcon, useBrowserHistory } from "./browserHistory"
import type { BrowserProfile } from "@/shared/PreferencesProvider"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { listen } from "@tauri-apps/api/event"
import { Alert02Icon, ArrowLeft01Icon, ArrowRight01Icon, Cursor01Icon, Download04Icon, Globe02Icon, IncognitoIcon, Search01Icon, LinkSquare01Icon, ReloadIcon, UserCircleIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { KeyboardEvent, ReactNode, Ref } from "react"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"

type Bounds = { left: number; top: number; width: number; height: number; logicalWidth?: number; logicalHeight?: number }
type HistoryAction = "back" | "forward" | "reload"
type Navigation = { loading: boolean | null; canGoBack: boolean | null; canGoForward: boolean | null }
type BrowserLocation = Navigation & { modernPageTools: boolean; url: string | null; loadFailed: boolean }
type BrowserAction =
  | BrowserTool
  | { kind: "attach"; url: string; bounds: Bounds; navigate: boolean; cutouts: Cutout[]; profile: string | null }
  | { kind: "navigate"; url: string }
  | { kind: "layout"; bounds: Bounds | null; cutouts?: Cutout[] }
  | { kind: HistoryAction | "retry" | "openExternal" | "location" | "suspend" | "close" | "hideAll" | "closeAll" }

let browserQueue = Promise.resolve()
const closedTabs = new Set<string>()
const pagePreferences = new Map<string, { zoom: number; dark: boolean | null }>()
const devices = new Map<string, Device>()
const liveAddresses = new Map<string, string>()
const computerTabs = new Map<string, Map<string, string>>()

function browser(tabId: string, action: BrowserAction) {
  if (!isTauri()) return Promise.resolve(null)
  if (action.kind === "close") {
    devices.delete(tabId)
    pagePreferences.delete(tabId)
  }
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

// Pages follow the app's light or dark theme, not the system's.
if (typeof window !== "undefined" && isTauri()) {
  let dark: boolean | undefined
  const sendTheme = () => {
    const next = document.documentElement.classList.contains("dark")
    if (next === dark) return
    dark = next
    void invoke("browser_theme", { dark }).catch(() => {})
  }
  sendTheme()
  const theme = new MutationObserver(sendTheme)
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  import.meta.hot?.dispose(() => theme.disconnect())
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
  const ids = [tabId, ...computerTabs.get(tabId)?.values() ?? []]
  for (const id of ids) {
    void browser(id, { kind: "layout", bounds: null }).catch(() => {})
    closedTabs.add(id)
  }
  // Tab ids are never reused, so once the native close settles nothing is left for the guard to block.
  return closeBrowser(tabId).finally(() => { for (const id of ids) closedTabs.delete(id) })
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
  visible: boolean
  tabId: string; url?: string; directory: string; root?: FileRoot; preview?: PreviewRoute
  /** The project's folders; local dev servers started inside them appear as address suggestions. */
  projectRoots?: readonly FileRoot[]
  resolvePreview?: (route: PreviewRoute) => Promise<string>
  /** Receives the description of an element the person clicked in the browser. */
  pickElement?: (description: string) => void
  openSettings: () => void
  attachScreenshot?: (file: File) => Promise<void>
  fullViewButton?: ReactNode
  /** Shows or hides the chat's floating composer in full view. */
  composerButton?: ReactNode
  onUrl: (url: string, preview?: PreviewRoute) => void; onPage: (page: BrowserPage) => void; launcher?: ReactNode
  /** A profile ID from `profiles`, or `private`. */
  profile: string
  profiles: readonly BrowserProfile[]
  onProfile: (profile: string) => void
  /** Opens a page that asked for a new window in a new browser tab with this tab's profile. */
  openTab: (url: string, preview?: PreviewRoute) => void
  /** The tab was opened for `url`, so it loads even when addresses are not remembered. */
  opened?: boolean
}
type PermissionRequest = { origin: string; capability: "camera" | "microphone"; view: string }

function scopedBrowserTab(id: string, scope: string) {
  let scopes = computerTabs.get(id)
  if (!scopes) { scopes = new Map(); computerTabs.set(id, scopes) }
  if (!scopes.has(scope)) scopes.set(scope, crypto.randomUUID())
  return scopes.get(scope)!
}

type AddressOption = { kind: "site" | "page" | "search"; url: string; title: string }

function BrowserAddress({ address, setAddress, navigate, onHistory, navigation, ready, input, profile }: {
  address: string; setAddress: (value: string) => void; navigate: (value?: string) => void; onHistory?: (action: HistoryAction) => void; navigation: Navigation; ready: boolean; input?: Ref<HTMLInputElement>
  profile: string
}) {
  const history = useBrowserHistory(profile)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const searches = useSearchSuggestions(open ? address : "", profile)
  const visited = open ? addressSuggestions(history, address) : []
  const suggestions: AddressOption[] = open ? [...visited, ...searches
    .filter(text => text.toLowerCase() !== address.trim().toLowerCase())
    .map(text => ({ kind: "search" as const, url: text, title: text }))] : []
  const listId = useId()
  const compact = Boolean(onHistory)

  function choose(url: string) {
    setOpen(false)
    setActive(-1)
    setAddress(url)
    navigate(url)
  }

  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" })
  }, [active, listId])

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Escape" && open) {
      // Also stops a pending search request from opening the list afterwards.
      event.preventDefault()
      setOpen(false)
      setActive(-1)
      return
    }
    if (!suggestions.length) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      // Cycle through the rows and back to the typed text, which sits at position `count`.
      const count = suggestions.length
      const step = event.key === "ArrowDown" ? 1 : -1
      setActive(current => {
        const next = ((current < 0 ? count : current) + step + count + 1) % (count + 1)
        return next === count ? -1 : next
      })
    } else if (event.key === "Enter" && active >= 0 && suggestions[active]) {
      event.preventDefault()
      choose(suggestions[active].url)
    }
  }

  return <form className={compact ? "flex min-h-[38px] shrink-0 items-center gap-1.5 px-[9px] py-0.5 max-[690px]:gap-[3px] max-[690px]:px-1.5" : "flex min-h-0 shrink-0 items-center gap-1.5"} data-slot="browser-address" aria-label="Browser address" onSubmit={event => {
    event.preventDefault()
    setOpen(false)
    if (address.trim()) navigate()
  }}>
    {onHistory && <div className="flex shrink-0 gap-0.5" role="group" aria-label="Page navigation">
      <IconButton className="focus-visible:bg-accent" label="Back" title="Back" size="icon-xs" disabled={!ready || navigation.canGoBack === false} onClick={() => onHistory("back")}><Icon icon={ArrowLeft01Icon} /></IconButton>
      <IconButton className="focus-visible:bg-accent" label="Forward" title="Forward" size="icon-xs" disabled={!ready || navigation.canGoForward === false} onClick={() => onHistory("forward")}><Icon icon={ArrowRight01Icon} /></IconButton>
      <IconButton className="focus-visible:bg-accent" label="Refresh" title="Refresh" size="icon-xs" disabled={!ready} onClick={() => onHistory("reload")}><Icon className={navigation.loading ? "motion-safe:animate-spin" : undefined} icon={ReloadIcon} /></IconButton>
      <span className="sr-only" role="status">{navigation.loading ? "Loading page…" : ""}</span>
    </div>}
    <div className="relative min-w-0 flex-1">
      <InputGroup className={`h-7 min-w-0 rounded-md border-0 bg-(--settings-surface) dark:bg-(--settings-surface) has-[input:focus-visible]:bg-accent! ${compact ? "" : "h-auto! min-h-11 rounded-2xl!"}`}>
        <InputGroupAddon className={compact ? undefined : "ps-3"}><Icon icon={Globe02Icon} /></InputGroupAddon>
        <InputGroupInput className={`placeholder:text-[color-mix(in_srgb,var(--muted-foreground)_82%,var(--card))] ${compact ? "text-[length:12px]" : "text-[length:14px]"}`} ref={input} aria-label="Browser address" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          autoComplete="off" placeholder="Enter a URL" value={address} role="combobox" aria-autocomplete="list" aria-expanded={suggestions.length > 0}
          aria-controls={suggestions.length ? listId : undefined} aria-activedescendant={active >= 0 && suggestions[active] ? `${listId}-${active}` : undefined}
          onChange={event => { setOpen(true); setActive(-1); setAddress(event.currentTarget.value) }} onKeyDown={onKeyDown}
          onBlur={() => { setOpen(false); setActive(-1) }} />
      </InputGroup>
      {suggestions.length > 0 && <div data-browser-overlay onMouseDown={event => event.preventDefault()}
        className={`absolute inset-x-0 top-[calc(100%+4px)] z-20 max-h-[min(280px,40vh)] overflow-auto overscroll-contain rounded-[16px] border border-border/30 bg-popover p-1 text-popover-foreground shadow-xl select-none ${compact ? "text-[length:12px]" : "text-[length:13px]"}`}>
        <div id={listId} role="listbox" aria-label="Sites, pages, and searches">
          {suggestions.map((option, position) => {
            const icon = option.kind !== "search" && siteIcon(profile, option.url)
            const detail = option.kind === "site" ? "Site" : option.kind === "page" && option.title ? shortAddress(option.url) : ""
            return <div key={`${option.kind}:${option.url}`} id={`${listId}-${position}`} role="option" aria-selected={active === position}
              className="flex cursor-default items-center gap-2 rounded-[11px] px-2 py-[5px] hover:bg-accent aria-selected:bg-accent"
              onPointerMove={event => { if (event.pointerType === "mouse") setActive(position) }} onClick={() => choose(option.url)}>
              {icon ? <img src={icon} alt="" width={14} height={14} className="size-3.5 shrink-0 object-contain" draggable={false} />
                : <Icon icon={option.kind === "search" ? Search01Icon : Globe02Icon} className="size-3.5 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 shrink truncate">{option.title || shortAddress(option.url)}</span>
              {detail && <small className="ms-auto min-w-0 max-w-[55%] shrink-0 truncate text-[length:11px] text-muted-foreground" title={option.kind === "page" ? option.url : undefined}>{detail}</small>}
            </div>
          })}
        </div>
      </div>}
    </div>
    <Button type="submit" tabIndex={-1} className="sr-only">Open URL</Button>
  </form>
}

export function BrowserPane(props: BrowserProps) {
  const workspace = useWorkspaceAccess()
  // Each profile has its own native view because a WebKit data store is fixed when the view is created.
  const scope = props.root ? JSON.stringify([props.root.computerId, props.root.directory]) : workspace.id ?? workspace.label(props.directory)
  const tabId = scopedBrowserTab(props.tabId, JSON.stringify([scope, props.profile]))
  const shown = useRef({ tabId, profile: props.profile })
  if (shown.current.tabId !== tabId) {
    // Switching profiles reopens the current page in the new profile and closes the old view.
    const previous = shown.current
    const address = liveAddresses.get(previous.tabId)
    if (previous.profile !== props.profile) {
      if (address && !liveAddresses.has(tabId)) liveAddresses.set(tabId, address)
      for (const [key, id] of computerTabs.get(props.tabId) ?? []) {
        if (id !== tabId && JSON.parse(key)[1] === previous.profile) {
          computerTabs.get(props.tabId)!.delete(key)
          liveAddresses.delete(id)
          void browser(id, { kind: "close" }).catch(() => {})
        }
      }
    }
    shown.current = { tabId, profile: props.profile }
  }
  if (!isTauri()) return <WebPreview {...props} />
  return <BrowserView key={tabId} {...props} tabId={tabId} />
}

// Project pages run in a separate tab and never share the workspace origin.
function WebPreview({ url, preview, root, profile, launcher, fullViewButton, composerButton, onUrl, resolvePreview }: BrowserProps) {
  const [address, setAddress] = useState(preview?.url ?? url ?? "")
  const [error, setError] = useState("")
  const search = usePreference(state => state.preferences.browserSearch)
  async function open(value = address) {
    setError("")
    let tab: Window | null = null
    try {
      const resolved = resolveBrowserAddress(value, search)
      const route = root && previewLoopback(new URL(resolved)) ? { ...root, url: resolved } : undefined
      tab = window.open("about:blank", "_blank")
      if (!tab) throw new Error("Allow pop-ups for Helios to open a preview.")
      tab.opener = null
      let target = resolved
      if (route && route.computerId !== "local") {
        if (!resolvePreview) throw new Error("Reconnect the original computer to open this preview.")
        target = await resolvePreview(route)
      }
      const destination = new URL(target)
      if (!["http:", "https:"].includes(destination.protocol) || destination.origin === location.origin) {
        throw new Error("Choose a web address outside this Helios hub.")
      }
      tab.location.replace(destination.href)
      setAddress(resolved)
      onUrl(resolved, route)
    } catch (cause) {
      tab?.close()
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  return <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-slot="browser-pane">
    <div className="flex justify-end gap-1 p-2">{composerButton}{fullViewButton}</div>
    <div className="mx-auto my-auto grid w-full max-w-xl gap-4 px-5 pb-12">
      <BrowserAddress address={address} setAddress={setAddress} navigate={open} navigation={{ loading: null, canGoBack: null, canGoForward: null }} ready profile={profile} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {address.trim() && <Button variant="outline" onClick={() => void open()}>Open in a new tab</Button>}
      {launcher}
    </div>
  </div>
}

function BrowserView({ visible, openSettings, attachScreenshot, tabId, url, root, preview, resolvePreview, pickElement, fullViewButton, composerButton, onUrl, onPage, launcher, projectRoots, profile, profiles, onProfile, openTab, opened }: BrowserProps) {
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
  const [modernPageTools, setModernPageTools] = useState(false)
  const [finding, setFinding] = useState(false)
  const [page, setPage] = useState(() => pagePreferences.get(tabId) ?? { zoom: 100, dark: null })
  const defaultDevice = usePreference(state => state.preferences.browserDeviceToolbar)
  const [device, setDevice] = useState<Device>(() => devices.get(tabId) ?? { visible: defaultDevice && isTauri() && navigator.platform.startsWith("Mac") })
  const [available, setAvailable] = useState({ width: 0, height: 0 })
  const layout = useRef<() => void>(undefined)
  const currentDevice = useRef(device)
  useLayoutEffect(() => {
    devices.set(tabId, device)
    currentDevice.current = device
    layout.current?.()
  }, [tabId, device])
  const input = useRef<HTMLInputElement>(null)
  const initial = useRef(preview?.url || liveAddresses.get(tabId) || ((browserRemember || opened) && url) || browserHome)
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
  const [permission, setPermission] = useState<PermissionRequest>()
  const [download, setDownload] = useState<DownloadNotice>()
  const mounted = useRef(true)
  const nativeLive = useRef(false)
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const visibilityControl = useRef<{ show: () => void; hide: () => void }>(undefined)
  const [requested, setRequested] = useState(Boolean(initial.current))
  const servers = useProjectServers(projectRoots, visible && !requested)
  const openUrl = useRef<(url: string, replace?: boolean) => void>(undefined)
  const pendingRoute = useRef<PreviewRoute>(undefined)
  const requestVersion = useRef(0)
  const saveUrl = useRef(onUrl)
  const savePage = useRef(onPage)
  const openNewTab = useRef(openTab)
  useEffect(() => {
    saveUrl.current = onUrl
    savePage.current = onPage
    openNewTab.current = openTab
  }, [onUrl, onPage, openTab])

  // Keep the React view mounted across workbench hides and tab switches, hiding only the native webview and pausing watchers.
  useLayoutEffect(() => {
    if (!visible) {
      visibilityControl.current?.hide()
      setFinding(false)
      setPicking(false)
      if (nativeLive.current) {
        nativeLive.current = false
        void browser(tabId, { kind: "layout", bounds: null }).catch(() => {})
      }
      void invoke("browser_pick", { sessionId: tabId, cancel: true }).catch(() => undefined)
      return
    }
    if (!requested) hideWindowBrowsers()
    else visibilityControl.current?.show()
  }, [tabId, requested, visible])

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
    const unlisteners: (() => void)[] = []
    function subscribe<T>(event: string, handle: (payload: T) => void) {
      void listen<T>(event, ({ payload }) => { if (!stopped) handle(payload) }).then(unlisten => {
        if (stopped) unlisten()
        else unlisteners.push(unlisten)
      }).catch(() => {})
    }
    const label = `preview-${tabId}`
    let visitedUrl = "", visitedTitle = ""
    subscribe<[string, BrowserPage]>("browser-page", ([id, page]) => {
      if (id !== tabId) return
      savePage.current(page)
      // Pages report every poll. A new address in this view is a visit; a later title or icon updates it.
      if (!URL.canParse(page.url) || previewLoopback(new URL(page.url))) return
      if (page.favicon) rememberIcon(profile, page.url, page.favicon)
      const arrived = page.url !== visitedUrl
      if (!arrived && page.title === visitedTitle) return
      visitedUrl = page.url
      visitedTitle = page.title
      recordVisit(profile, page.url, page.title, arrived)
    })
    subscribe<string>("browser-load", payload => { if (payload === label) { setFinding(false); locate() } })
    subscribe<[string, PermissionRequest]>("browser-permission", ([id, request]) => { if (id === label) setPermission(request) })
    subscribe<[string, DownloadNotice]>("browser-download", ([id, notice]) => { if (id === label) setDownload(notice) })
    subscribe<[string, string]>("browser-new-tab", ([id, url]) => {
      if (id !== label) return
      // A link from a forwarded preview opens on the same computer and checkout, under its original address.
      const active = proxy.current
      const page = URL.canParse(url) ? new URL(url) : undefined
      if (active && page && page.origin === new URL(active.actual).origin) {
        const logical = new URL(active.route.url)
        logical.pathname = page.pathname
        logical.search = page.search
        logical.hash = page.hash
        openNewTab.current(logical.href, { ...active.route, url: logical.href })
      } else if (active && page && previewLoopback(page)) {
        // Another localhost address on the preview's computer.
        openNewTab.current(url, { ...active.route, url })
      } else openNewTab.current(url)
    })

    function remember(current: string) {
      if (current === loaded) return
      setFinding(false)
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
      if (stopped || !visibleRef.current) return
      if (layingOut) { dirty = true; return }
      const slot = document.querySelector("[data-composer-slot]")
      if (slot !== composer) {
        if (composer) size.unobserve(composer)
        if (slot) size.observe(slot)
        composer = slot
      }
      const area = paneBounds(element!)
      let bounds = area
      if (area && currentDevice.current.visible) {
        const { size, frame } = fitDevice(currentDevice.current, area)
        setAvailable(old => old.width === area.width && old.height === area.height ? old : { width: area.width, height: area.height })
        bounds = { ...frame, left: area.left + frame.left, top: area.top + frame.top, logicalWidth: size.width, logicalHeight: size.height }
      }
      const cutouts = bounds ? browserOverlays(bounds) : []
      if (!attached) {
        if (!bounds || !cutouts || !desired || attaching || desired === failed) return
        const target = desired
        attaching = true
        nativeLive.current = true
        void browser(tabId, { kind: "attach", url: target, bounds, navigate: requestedByUser, cutouts, profile: profile === "private" ? null : profile })
          .then(() => {
            if (stopped) return
            attached = true
            setReady(true)
            if (desired === target && requestedByUser) remember(target)
            if (!visibleRef.current) return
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
      nativeLive.current = Boolean(bounds && cutouts)
      // Send only one layout at a time. On completion, re-measure only if another change arrived.
      layingOut = true
      dirty = false
      void browser(tabId, cutouts ? { kind: "layout", bounds, cutouts } : { kind: "suspend" })
        .then(image => { if (!stopped) setStill(typeof image === "string" ? image : null) })
        .catch(report)
        .finally(() => {
          layingOut = false
          if (dirty && !stopped && visibleRef.current) { dirty = false; schedule() }
        })
    }

    function schedule() {
      if (!stopped && visibleRef.current && !frame) frame = requestAnimationFrame(move)
    }

    function locate() {
      if (!attached || stopped || busy || document.hidden || !visibleRef.current) return
      busy = true
      // Read-only polling runs off browserQueue so layout and hide updates never wait behind it.
      void invoke<BrowserLocation | null>("browser_control", { sessionId: tabId, action: { kind: "location" } })
        .then(location => {
          if (!location || typeof location === "string" || stopped) return
          const { url, loading, canGoBack, canGoForward, loadFailed } = location
          setNavigation(current => current.loading === loading && current.canGoBack === canGoBack && current.canGoForward === canGoForward
            ? current : { loading, canGoBack, canGoForward })
          setModernPageTools(location.modernPageTools)
          setLoadFailed(loadFailed)
          if (url && !loadFailed) remember(url)
        })
        .catch(report)
        .finally(() => { busy = false })
    }

    openUrl.current = (url, replace = true) => {
      begin()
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
    layout.current = schedule
    const size = new ResizeObserver(schedule)
    size.observe(element)
    // Page watchers start with the first requested URL, so an empty tab costs nothing while idle.
    let started = false
    let observing = false
    let overlays: MutationObserver | undefined
    let watch = 0
    let reconnect = 0
    function onScroll(event: Event) {
      const target = event.target
      if (target instanceof Element && target.closest("[data-chat-workspace]") && !target.closest("[data-composer-slot]")) return
      schedule()
    }
    function startWatching() {
      if (observing || stopped || !started || !visibleRef.current) return
      observing = true
      // Native views paint above DOM overlays. Popper also positions its wrapper after mounting.
      overlays = new MutationObserver(records => {
        for (const record of records) {
          const target = record.target instanceof Element ? record.target : record.target.parentElement
          if (!target) { schedule(); return }
          // Ignore chat transcript and project sidebar updates; portals mount under document.body and overlays mount in the workbench or composer slot.
          if (target.closest("[data-chat-pane]") && !target.closest("[data-composer-slot]")) continue
          if (target.closest("#projects")) continue
          schedule()
          return
        }
      })
      overlays.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "data-state", "hidden", "inert", "style"] })
      document.addEventListener("animationend", schedule, true)
      document.addEventListener("transitionend", schedule, true)
      window.addEventListener("resize", schedule)
      window.addEventListener("scroll", onScroll, true)
      document.addEventListener("visibilitychange", schedule)
      watch = window.setInterval(locate, 750)
      reconnect = window.setInterval(checkConnection, 5000)
    }
    function stopWatching() {
      if (!observing) return
      observing = false
      overlays?.disconnect()
      overlays = undefined
      document.removeEventListener("animationend", schedule, true)
      document.removeEventListener("transitionend", schedule, true)
      window.removeEventListener("resize", schedule)
      window.removeEventListener("scroll", onScroll, true)
      document.removeEventListener("visibilitychange", schedule)
      window.clearInterval(watch)
      window.clearInterval(reconnect)
      watch = 0
      reconnect = 0
    }
    function begin() {
      if (started || stopped) return
      started = true
      startWatching()
    }
    visibilityControl.current = {
      show() {
        if (stopped) return
        if (started) startWatching()
        schedule()
      },
      hide() {
        cancelAnimationFrame(frame)
        frame = 0
        geometry = ""
        dirty = false
        stopWatching()
      },
    }
    let resolving = false
    let connectionLost = false
    async function restore() {
      if (!initial.current) return
      begin()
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
    function checkConnection() {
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
    }
    schedule()

    return () => {
      stopped = true
      visibilityControl.current = undefined
      for (const unlisten of unlisteners) unlisten()
      layout.current = undefined
      openUrl.current = undefined
      cancelAnimationFrame(frame)
      stopWatching()
      size.disconnect()
      if (nativeLive.current || attached || attaching) {
        nativeLive.current = false
        void browser(tabId, { kind: "layout", bounds: null }).catch(() => {})
      }
    }
  }, [tabId, profile])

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
  const addressBar = <BrowserAddress profile={profile} input={input} address={address} setAddress={setAddress} navigate={value => void navigate(value)} ready={ready}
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
  function runTool(action: BrowserTool) {
    setToolbarError("")
    void browser(tabId, action).then(() => {
      if (!devices.has(tabId) || (action.kind !== "zoom" && action.kind !== "appearance")) return
      const current = pagePreferences.get(tabId) ?? page
      const next = action.kind === "zoom" ? { ...current, zoom: action.percent } : { ...current, dark: action.dark }
      pagePreferences.set(tabId, next)
      setPage(next)
    }).catch(error => setToolbarError(String(error)))
  }

  const addressFeedback = toolbarError && <p role="alert" className="px-3 py-1 text-xs text-destructive wrap-anywhere">{toolbarError}</p>

  function decide(allow: boolean) {
    const request = permission
    if (!request) return
    setPermission(undefined)
    void invoke("browser_permission_decide", { profile: profile === "private" ? null : profile, origin: request.origin, capability: request.capability, allow, reload: request.view })
      .catch(error => setToolbarError(String(error)))
  }

  const profilePicker = isTauri() && <Select value={profile} onValueChange={onProfile}>
    <SelectTrigger size="sm" aria-label="Browser profile" title="Browser profile" className="h-6 max-w-32 min-w-0 gap-1 border-0 bg-transparent px-1.5 text-[12px] text-muted-foreground hover:text-foreground">
      <SelectValue />
    </SelectTrigger>
    <SelectContent position="popper" align="end">
      <SelectGroup>
        {profiles.map(entry => <SelectItem key={entry.id} value={entry.id}><Icon icon={UserCircleIcon} />{entry.name}</SelectItem>)}
        <SelectItem value="private"><Icon icon={IncognitoIcon} />Private</SelectItem>
      </SelectGroup>
    </SelectContent>
  </Select>
  const capability = permission?.capability === "camera" ? "camera" : "microphone"
  const menu = isTauri() && navigator.platform.startsWith("Mac") && <BrowserMenu
    tabId={tabId} profile={profiles.find(entry => entry.id === profile)} openSettings={openSettings} navigate={url => void navigate(url)}
    captureError={setToolbarError} attachScreenshot={attachScreenshot} find={() => setFinding(true)}
    zoom={page.zoom} dark={page.dark} device={device.visible} toggleDevice={() => setDevice({ ...device, visible: !device.visible })}
    modernPageTools={modernPageTools} ready={ready && !pageFailed} run={runTool} />
  const notices = <>
    {permission && <div role="alert" className="flex flex-wrap items-center gap-2 border-t border-border/30 px-3 py-1.5 text-xs">
      <span className="min-w-0 flex-1 wrap-anywhere"><span className="font-medium">{new URL(permission.origin).host}</span> wants to use your {capability}.</span>
      <Button type="button" size="xs" variant="ghost" onClick={() => decide(false)}>Block</Button>
      <Button type="button" size="xs" variant="outline" onClick={() => decide(true)}>Allow</Button>
    </div>}
    {download && <div role="status" className="flex items-center gap-2 border-t border-border/30 px-3 py-1.5 text-xs text-muted-foreground">
      <Icon icon={Download04Icon} className="size-3.5 shrink-0" />
      <span className={`min-w-0 flex-1 truncate ${download.state === "failed" ? "text-destructive" : ""}`}>
        {download.state === "started" ? `Downloading ${download.name}…` : download.state === "failed" ? `Couldn’t download ${download.name}.` : `Downloaded ${download.name}`}
      </span>
      {download.path && <Button type="button" size="xs" variant="ghost" onClick={() => void invoke("browser_reveal_download", { path: download.path })
        .catch(error => setToolbarError(String(error)))}>Show in Finder</Button>}
      {download.state !== "started" && <Button type="button" size="xs" variant="ghost" onClick={() => setDownload(undefined)}>Dismiss</Button>}
    </div>}
  </>

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col data-start:grid data-start:grid-cols-1 data-start:grid-rows-[minmax(20px,1fr)_auto_minmax(20px,2fr)] data-start:overflow-y-auto" data-slot="browser-pane" data-start={!requested || undefined}>
      {requested ? <><div className="flex shrink-0 flex-wrap items-center justify-end gap-1 pe-2 [&_form]:min-w-[min(100%,168px)] [&_form]:flex-1">{addressBar}{profilePicker}{composerButton}{picker}{fullViewButton}{external}
        {menu && <>
          <button type="button" hidden data-workspace-find data-state={finding ? "open" : "closed"} disabled={!modernPageTools || !ready || pageFailed}
            onClick={() => setFinding(true)}>Find in page</button>
          {menu}
        </>}</div>
        {finding && !pageFailed && <BrowserFind tabId={tabId} close={() => setFinding(false)} />}
        {device.visible && <DeviceToolbar device={device} available={available} change={setDevice} />}
        {picking && <p role="status" className="px-3 py-1 text-xs text-muted-foreground">Click an element in the preview. Press Escape to cancel.</p>}
        {addressFeedback}{notices}</> : <div className="grid w-full max-w-xl min-w-0 grid-cols-1 gap-4 justify-self-center row-start-2 px-[clamp(12px,6%,28px)]">
        {addressBar}
        {profilePicker && <div className="-mt-3 flex items-center justify-end gap-1">{profilePicker}{menu}</div>}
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
        {device.visible && <div className="absolute inset-0 bg-muted/50" />}
        <div className="absolute bg-background" style={device.visible ? fitDevice(device, available).frame : { inset: 0 }}>
          {device.visible && <ResizeViewport device={device} available={available} change={setDevice} />}
          {still && <img src={still} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover object-left-top" />}
        </div>
      </div>
    </div>
  )
}
