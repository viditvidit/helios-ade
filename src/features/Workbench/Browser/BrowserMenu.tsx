import {
  Add01Icon, ArrowRight01Icon, Camera01Icon, Clock01Icon, Delete02Icon, Download04Icon, MinusSignIcon, MoreHorizontalIcon, PaintBoardIcon,
  PrinterIcon, ReloadIcon, Search01Icon, Settings01Icon, SmartPhone01Icon, SourceCodeIcon, Tick02Icon, ZoomInAreaIcon,
} from "@hugeicons/core-free-icons"
import { DropdownMenu as Menu } from "radix-ui"
import { BrowserLibrary, type LibraryPage } from "./BrowserLibrary"
import { usePreference, type BrowserProfile } from "@/shared/PreferencesProvider"
import { useEffect, useEffectEvent, useRef, useState, type ComponentProps, type ReactNode } from "react"
import { captureScreenshot, type ScreenshotDestination } from "./captureScreenshot"
import { IconButton } from "@/components/IconButton"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Icon } from "@/components/ui/icon"

const zoomLevels = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500]
export type BrowserTool = { kind: "inspect" | "hardReload" | "print" } | { kind: "zoom"; percent: number }
  | { kind: "appearance"; dark: boolean | null }

function Submenu({ icon, label, children }: { icon: ComponentProps<typeof Icon>["icon"]; label: string; children: ReactNode }) {
  return <Menu.Sub>
    <Menu.SubTrigger><Icon icon={icon} />{label}<Icon icon={ArrowRight01Icon} className="ms-auto" /></Menu.SubTrigger>
    <Menu.Portal>
      <WorkspaceMenu submenu variant="project" sideOffset={4}>{children}</WorkspaceMenu>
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
      <WorkspaceMenu variant="project" align="end" sideOffset={5} className="min-w-60">
        <Menu.Item disabled={!supported} onSelect={() => requestAnimationFrame(find)}><Icon icon={Search01Icon} />Find in page</Menu.Item>
        <Menu.Item disabled={!supported} onSelect={() => run({ kind: "print" })}><Icon icon={PrinterIcon} />Print…</Menu.Item>
        <Menu.Item disabled={!ready} onSelect={() => run({ kind: "hardReload" })}>
          <Icon icon={ReloadIcon} />Hard reload <span className="ms-auto text-xs text-muted-foreground">⇧⌘R</span>
        </Menu.Item>
        <Menu.Item disabled={!ready} onSelect={() => run({ kind: "inspect" })}>
          <Icon icon={SourceCodeIcon} />Open Developer Tools <span className="ms-auto text-xs text-muted-foreground">⌥⌘I</span>
        </Menu.Item>
        <Menu.Separator />
        <div className="flex items-center ps-2.5 [&_[role=menuitem]]:px-1.5!">
          <span className="me-auto flex items-center gap-2"><Icon icon={ZoomInAreaIcon} />Zoom</span>
          <Menu.Item aria-label="Zoom out" disabled={!supported || zoom === 25} onSelect={event => { event.preventDefault(); adjust(-1) }}><Icon icon={MinusSignIcon} size={14} /></Menu.Item>
          <span className="min-w-11 text-center tabular-nums">{zoom}%</span>
          <Menu.Item aria-label="Zoom in" disabled={!supported || zoom === 500} onSelect={event => { event.preventDefault(); adjust(1) }}><Icon icon={Add01Icon} size={14} /></Menu.Item>
          <Menu.Item aria-label="Reset zoom" disabled={!supported || zoom === 100} onSelect={event => { event.preventDefault(); adjust(0) }}><Icon icon={ReloadIcon} size={14} /></Menu.Item>
        </div>
        <Submenu icon={SmartPhone01Icon} label="Device toolbar">
          <Menu.Item onSelect={toggleDevice}>{device ? "Hide" : "Show"} device toolbar</Menu.Item>
          <Menu.CheckboxItem checked={always} onCheckedChange={value => update({ browserDeviceToolbar: value === true })}>
            Always show in new tabs <Menu.ItemIndicator className="ms-auto"><Icon icon={Tick02Icon} size={14} /></Menu.ItemIndicator>
          </Menu.CheckboxItem>
        </Submenu>
        <Submenu icon={PaintBoardIcon} label="Appearance">
          <Menu.RadioGroup value={dark === null ? "follow" : dark ? "dark" : "light"}
            onValueChange={value => run({ kind: "appearance", dark: value === "follow" ? null : value === "dark" })}>
            {[["follow", "Follow Helios"], ["light", "Light"], ["dark", "Dark"]].map(([value, label]) =>
              <Menu.RadioItem key={value} value={value} disabled={!ready}>
                {label}<Menu.ItemIndicator className="ms-auto"><Icon icon={Tick02Icon} size={14} /></Menu.ItemIndicator>
              </Menu.RadioItem>)}
          </Menu.RadioGroup>
        </Submenu>
        <Submenu icon={Camera01Icon} label="Take a screenshot">
          <Menu.Item disabled={!supported || capturing} onSelect={() => void capture("copy")}>Copy to clipboard</Menu.Item>
          <Menu.Item disabled={!supported || capturing} onSelect={() => void capture("save")}>Save as PNG…</Menu.Item>
          <Menu.Item disabled={!supported || capturing || !attachScreenshot} onSelect={() => void capture("attach")}>Attach to chat</Menu.Item>
        </Submenu>
        <Menu.Separator />
        <Menu.Item disabled={!ready} onSelect={() => setLibrary("Downloads")}><Icon icon={Download04Icon} />Downloads</Menu.Item>
        <Menu.Item disabled={!profile} onSelect={() => setLibrary("History")}><Icon icon={Clock01Icon} />History</Menu.Item>
        <Menu.Item disabled={!profile} onSelect={() => setLibrary("Clear browsing data")}><Icon icon={Delete02Icon} />Clear browsing data…</Menu.Item>
        <Menu.Separator />
        <Menu.Item onSelect={openSettings}><Icon icon={Settings01Icon} />Browser settings</Menu.Item>
      </WorkspaceMenu>
    </Menu.Portal>
    </Menu.Root>
    {library && <BrowserLibrary page={library} tabId={tabId} profile={profile} open={navigate} close={() => setLibrary(undefined)} />}
  </>
}
