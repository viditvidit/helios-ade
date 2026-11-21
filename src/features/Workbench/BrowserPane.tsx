import { useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { resolveBrowserAddress } from "./browserAddress"
import { usePreferences } from "@/shared/PreferencesProvider"
import { invoke } from "@tauri-apps/api/core"
import { Alert02Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowUpRight01Icon, ReloadIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupInput } from "@/components/ui/input-group"
import { IconButton } from "@/components/IconButton"

type Bounds = { left: number; top: number; width: number; height: number }
type BrowserAction =
  | { kind: "attach"; url: string; bounds: Bounds; navigate: boolean }
  | { kind: "navigate"; url: string }
  | { kind: "layout"; bounds: Bounds | null }
  | { kind: "back" | "forward" | "reload" | "openExternal" | "location" | "close" }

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
  const page = element.closest(".workbench-view")?.getBoundingClientRect()
  const header = element.closest(".side-pane")?.querySelector(".workbench-heading")?.getBoundingClientRect()
  const toolbar = element.closest(".browser-pane")?.querySelector(".browser-toolbar")?.getBoundingClientRect()
  const left = Math.ceil(Math.max(0, area.left, page?.left ?? 0))
  const top = Math.ceil(Math.max(0, area.top, page?.top ?? 0, header?.bottom ?? 0, toolbar?.bottom ?? 0))
  const width = Math.floor(Math.min(window.innerWidth, area.right, page?.right ?? window.innerWidth)) - left
  const height = Math.floor(Math.min(window.innerHeight, area.bottom, page?.bottom ?? window.innerHeight)) - top
  return width > 0 && height > 0 ? { left, top, width, height } : null
}

type BrowserProps = { tabId: string; url?: string; directory: string; onUrl: (url: string) => void }
export function BrowserPane(props: BrowserProps) {
  const workspace = useWorkspaceAccess()
  const scope = workspace.id ?? workspace.label(props.directory)
  let scopes = computerTabs.get(props.tabId)
  if (!scopes) { scopes = new Map(); computerTabs.set(props.tabId, scopes) }
  if (!scopes.has(scope)) scopes.set(scope, crypto.randomUUID())
  const tabId = scopes.get(scope)!
  return <BrowserView key={tabId} {...props} tabId={tabId} url={workspace.id ? undefined : props.url} />
}

function BrowserView({ tabId, url, directory, onUrl }: BrowserProps) {
  const workspace = useWorkspaceAccess()
  const { preferences } = usePreferences()
  const host = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const initial = useRef(workspace.remote(directory) ? "" : liveAddresses.get(tabId) || (preferences.browserRemember && url) || preferences.browserHome)
  const [address, setAddress] = useState(initial.current)
  const [error, setError] = useState("")
  const [ready, setReady] = useState(false)
  const [requested, setRequested] = useState(Boolean(initial.current))
  const openUrl = useRef<(url: string) => void>(undefined)
  const saveUrl = useRef(onUrl)
  useEffect(() => {
    saveUrl.current = onUrl
  }, [onUrl])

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

  async function navigate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError("")
    try {
      const resolved = resolveBrowserAddress(address, preferences.browserSearch)
      const url = await workspace.preview(resolved, directory)
      setAddress(url)
      setRequested(true)
      input.current?.blur()
      openUrl.current?.(url)
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  function command(kind: "back" | "forward" | "reload" | "openExternal") {
    setError("")
    void browser(tabId, { kind }).catch((error: unknown) => setError(String(error)))
  }

  return (
    <div className="browser-pane">
      <form className="browser-toolbar" aria-label="Browser navigation" onSubmit={navigate}>
        <div className="browser-history">
          <IconButton label="Back" tooltip={false} disabled={!ready} onClick={() => command("back")}><Icon icon={ArrowLeft01Icon} /></IconButton>
          <IconButton label="Forward" tooltip={false} disabled={!ready} onClick={() => command("forward")}><Icon icon={ArrowRight01Icon} /></IconButton>
          <IconButton label="Reload" tooltip={false} disabled={!ready} onClick={() => command("reload")}><Icon icon={ReloadIcon} /></IconButton>
        </div>
        <InputGroup>
          <InputGroupInput ref={input} aria-label="Browser address" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            placeholder={preferences.browserSearch === "off" ? "Enter a URL" : "Enter a URL or search"} value={address}
            onChange={(event) => setAddress(event.currentTarget.value)} />
        </InputGroup>
        <IconButton label="Open in system browser" tooltip={false} disabled={!ready} onClick={() => command("openExternal")}><Icon icon={ArrowUpRight01Icon} /></IconButton>
        <Button type="submit" tabIndex={-1} className="sr-only">Go</Button>
      </form>
      {error && <Alert variant="destructive" className="pane-alert"><Icon icon={Alert02Icon} /><AlertTitle>Browser error</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="browser-host" ref={host}>
        {!ready && requested && !error && <p className="inspector-note" role="status">Opening page…</p>}
      </div>
    </div>
  )
}
