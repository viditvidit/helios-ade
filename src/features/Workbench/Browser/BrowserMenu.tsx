import { Add01Icon, MinusSignIcon, ReloadIcon, ArrowRight01Icon, MoreHorizontalIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu as Menu } from "radix-ui"
import { usePreference } from "@/shared/PreferencesProvider"
import { useEffect, useEffectEvent, type ReactNode } from "react"
import { IconButton } from "@/components/IconButton"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Icon } from "@/components/ui/icon"

const zoomLevels = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500]
export type BrowserTool = { kind: "inspect" | "hardReload" } | { kind: "zoom"; percent: number }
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
  find: () => void
  dark: boolean | null
  zoom: number
  device: boolean
  toggleDevice: () => void
  ready: boolean
  run: (action: BrowserTool) => void
}

export function BrowserMenu({ ready, run, find, dark, zoom, device, toggleDevice }: Props) {
  const always = usePreference(state => state.preferences.browserDeviceToolbar)
  const update = usePreference(state => state.update)
  function adjust(step: number) {
    const percent = step === 0 ? 100 : zoomLevels[zoomLevels.indexOf(zoom) + step]
    if (percent && percent !== zoom) run({ kind: "zoom", percent })
  }
  const shortcut = useEffectEvent((event: Event) => {
    if (document.querySelector('dialog[open], [role="dialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]')) return
    const { tool, focused } = (event as CustomEvent).detail
    if (tool === "inspect" || tool === "hardReload") run({ kind: tool })
    else if (focused || document.activeElement?.closest('[data-slot="browser-pane"]')) {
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

  return <Menu.Root modal={false}>
    <Menu.Trigger asChild>
      <IconButton label="Browser menu" title="Browser menu" size="icon-xs"><Icon icon={MoreHorizontalIcon} /></IconButton>
    </Menu.Trigger>
    <Menu.Portal>
      <WorkspaceMenu align="end" sideOffset={5} className="min-w-60 text-[13px]">
        <Menu.Item disabled={!ready} onSelect={() => requestAnimationFrame(find)}>Find in page</Menu.Item>
        <Menu.Item disabled={!ready} onSelect={() => run({ kind: "hardReload" })}>
          Hard reload <span className="text-xs text-muted-foreground">⇧⌘R</span>
        </Menu.Item>
        <Menu.Item disabled={!ready} onSelect={() => run({ kind: "inspect" })}>
          Open Developer Tools <span className="text-xs text-muted-foreground">⌥⌘I</span>
        </Menu.Item>
        <Menu.Separator />
        <div className="flex items-center ps-2.5 [&_[role=menuitem]]:px-1.5!">
          <span className="me-auto">Zoom</span>
          <Menu.Item aria-label="Zoom out" disabled={!ready || zoom === 25} onSelect={event => { event.preventDefault(); adjust(-1) }}><Icon icon={MinusSignIcon} size={14} /></Menu.Item>
          <span className="min-w-11 text-center tabular-nums">{zoom}%</span>
          <Menu.Item aria-label="Zoom in" disabled={!ready || zoom === 500} onSelect={event => { event.preventDefault(); adjust(1) }}><Icon icon={Add01Icon} size={14} /></Menu.Item>
          <Menu.Item aria-label="Reset zoom" disabled={!ready || zoom === 100} onSelect={event => { event.preventDefault(); adjust(0) }}><Icon icon={ReloadIcon} size={14} /></Menu.Item>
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
      </WorkspaceMenu>
    </Menu.Portal>
  </Menu.Root>
}
