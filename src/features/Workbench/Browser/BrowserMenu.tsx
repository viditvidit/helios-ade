import { Add01Icon, MinusSignIcon, ReloadIcon, ArrowRight01Icon, MoreHorizontalIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu as Menu } from "radix-ui"
import { BrowserLibrary, type LibraryPage } from "./BrowserLibrary"
import { usePreference, type BrowserProfile } from "@/shared/PreferencesProvider"
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { captureScreenshot, type ScreenshotDestination } from "./captureScreenshot"
import { IconButton } from "@/components/IconButton"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Icon } from "@/components/ui/icon"

const zoomLevels = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500]
export type BrowserTool = { kind: "inspect" | "hardReload" | "print" } | { kind: "zoom"; percent: number }
  | { kind: "appearance"; dark: boolean | null }

function Submenu({ label, children }: { label: string; children: ReactNode }) {
  return <Menu.Sub>
    <Menu.SubTrigger>{label}<Icon icon={ArrowRight01Icon} size={13} /></Menu.SubTrigger>
    <Menu.Portal>
      <Menu.SubContent sideOffset={4} className="z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-48 overflow-auto rounded-lg border bg-popover p-1 text-[13px] text-popover-foreground shadow-xl [&_[role^=menuitem]]:flex [&_[role^=menuitem]]:items-center [&_[role^=menuitem]]:justify-between [&_[role^=menuitem]]:gap-3 [&_[role^=menuitem]]:rounded-sm [&_[role^=menuitem]]:px-2.5 [&_[role^=menuitem]]:py-1.5 [&_[role^=menuitem]]:outline-none [&_[data-highlighted]]:bg-accent [&_[data-disabled]]:opacity-55">
        {children}
      </Menu.SubContent>
    </Menu.Portal>
  </Menu.Sub>
}

type Props = {
  profile?: BrowserProfile
  openSettings: () => void
  navigate: (url: string) => void
  tabId: string
  captureError: (message: string) => void
  attachScreenshot?: (file: File) => Promise<void>
  find: () => void
  dark: boolean | null
  zoom: number
  device: boolean
  toggleDevice: () => void
  modernPageTools: boolean
  ready: boolean
  run: (action: BrowserTool) => void
}

export function BrowserMenu({ profile, openSettings, navigate, tabId, attachScreenshot, captureError, modernPageTools, ready, run, find, dark, zoom, device, toggleDevice }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const supported = ready && modernPageTools
  const [library, setLibrary] = useState<LibraryPage>()
  const [capturing, setCapturing] = useState(false)
  const [result, setResult] = useState("")
  async function capture(destination: ScreenshotDestination) {
    setCapturing(true)
    setResult("")
    captureError("")
    try {
      setResult(await captureScreenshot(tabId, destination, attachScreenshot))
    } catch (error) { captureError(error instanceof Error ? error.message : String(error)) }
    finally { setCapturing(false) }
  }
  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => setResult(""), 2400)
    return () => window.clearTimeout(timer)
  }, [result])
  const always = usePreference(state => state.preferences.browserDeviceToolbar)
  const update = usePreference(state => state.update)
  function adjust(step: number) {
    const percent = step === 0 ? 100 : zoomLevels[zoomLevels.indexOf(zoom) + step]
    if (percent && percent !== zoom) run({ kind: "zoom", percent })
  }
  const shortcut = useEffectEvent((event: Event) => {
    if (!trigger.current?.getClientRects().length || trigger.current.closest("[inert]")) return
    if (document.querySelector('dialog[open], [role="dialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]')) return
    const { tool, focused } = (event as CustomEvent).detail
    if (tool === "inspect" || tool === "hardReload") run({ kind: tool })
    else if (supported && (focused || document.activeElement?.closest('[data-slot="browser-pane"]'))) {
      if (tool === "zoomIn") adjust(1)
      if (tool === "zoomOut") adjust(-1)
      if (tool === "zoomReset") adjust(0)
    }
  })
  useEffect(() => {
    if (!ready) return
    window.addEventListener("helios-browser-tool", shortcut)
    return () => window.removeEventListener("helios-browser-tool", shortcut)
  }, [ready])

  return <>
    {result && <span role="status" className="shrink-0 text-xs text-muted-foreground">{result}</span>}
    <Menu.Root modal={false}>
    <Menu.Trigger asChild>
      <IconButton ref={trigger} label="Browser menu" title="Browser menu" size="icon-xs"><Icon icon={MoreHorizontalIcon} /></IconButton>
    </Menu.Trigger>
    <Menu.Portal>
      <WorkspaceMenu align="end" sideOffset={5} className="min-w-60 text-[13px]">
        <Menu.Item disabled={!supported} onSelect={() => requestAnimationFrame(find)}>Find in page</Menu.Item>
        <Menu.Item disabled={!supported} onSelect={() => run({ kind: "print" })}>Print…</Menu.Item>
        <Menu.Item disabled={!ready} onSelect={() => run({ kind: "hardReload" })}>
          Hard reload <span className="text-xs text-muted-foreground">⇧⌘R</span>
        </Menu.Item>
        <Menu.Item disabled={!ready} onSelect={() => run({ kind: "inspect" })}>
          Open Developer Tools <span className="text-xs text-muted-foreground">⌥⌘I</span>
        </Menu.Item>
        <Menu.Separator />
        <div className="flex items-center ps-2.5 [&_[role=menuitem]]:px-1.5!">
          <span className="me-auto">Zoom</span>
          <Menu.Item aria-label="Zoom out" disabled={!supported || zoom === 25} onSelect={event => { event.preventDefault(); adjust(-1) }}><Icon icon={MinusSignIcon} size={14} /></Menu.Item>
          <span className="min-w-11 text-center tabular-nums">{zoom}%</span>
          <Menu.Item aria-label="Zoom in" disabled={!supported || zoom === 500} onSelect={event => { event.preventDefault(); adjust(1) }}><Icon icon={Add01Icon} size={14} /></Menu.Item>
          <Menu.Item aria-label="Reset zoom" disabled={!supported || zoom === 100} onSelect={event => { event.preventDefault(); adjust(0) }}><Icon icon={ReloadIcon} size={14} /></Menu.Item>
        </div>
        <Submenu label="Device toolbar">
          <Menu.Item onSelect={toggleDevice}>{device ? "Hide" : "Show"} device toolbar</Menu.Item>
          <Menu.CheckboxItem checked={always} onCheckedChange={value => update({ browserDeviceToolbar: value === true })}>
            Always show in new tabs <Menu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></Menu.ItemIndicator>
          </Menu.CheckboxItem>
        </Submenu>
        <Submenu label="Appearance">
          <Menu.RadioGroup value={dark === null ? "follow" : dark ? "dark" : "light"}
            onValueChange={value => run({ kind: "appearance", dark: value === "follow" ? null : value === "dark" })}>
            {[["follow", "Follow Helios"], ["light", "Light"], ["dark", "Dark"]].map(([value, label]) =>
              <Menu.RadioItem key={value} value={value} disabled={!ready}>
                {label}<Menu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></Menu.ItemIndicator>
              </Menu.RadioItem>)}
          </Menu.RadioGroup>
        </Submenu>
        <Submenu label="Take a screenshot">
          <Menu.Item disabled={!supported || capturing} onSelect={() => void capture("copy")}>Copy to clipboard</Menu.Item>
          <Menu.Item disabled={!supported || capturing} onSelect={() => void capture("save")}>Save as PNG…</Menu.Item>
          <Menu.Item disabled={!supported || capturing || !attachScreenshot} onSelect={() => void capture("attach")}>Attach to chat</Menu.Item>
        </Submenu>
        <Menu.Separator />
        <Menu.Item disabled={!ready} onSelect={() => setLibrary("Downloads")}>Downloads</Menu.Item>
        <Menu.Item disabled={!profile} onSelect={() => setLibrary("History")}>History</Menu.Item>
        <Menu.Item disabled={!profile} onSelect={() => setLibrary("Clear browsing data")}>Clear browsing data…</Menu.Item>
        <Menu.Separator />
        <Menu.Item onSelect={openSettings}>Browser settings</Menu.Item>
      </WorkspaceMenu>
    </Menu.Portal>
    </Menu.Root>
    {library && <BrowserLibrary page={library} tabId={tabId} profile={profile} open={navigate} close={() => setLibrary(undefined)} />}
  </>
}
