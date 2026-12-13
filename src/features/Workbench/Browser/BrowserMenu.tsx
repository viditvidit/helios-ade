import { ArrowRight01Icon, MoreHorizontalIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu as Menu } from "radix-ui"
import { usePreference } from "@/shared/PreferencesProvider"
import { useEffect, type ReactNode } from "react"
import { IconButton } from "@/components/IconButton"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Icon } from "@/components/ui/icon"

export type BrowserTool = { kind: "inspect" }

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
  device: boolean
  toggleDevice: () => void
  ready: boolean
  run: (action: BrowserTool) => void
}

export function BrowserMenu({ ready, run, device, toggleDevice }: Props) {
  const always = usePreference(state => state.preferences.browserDeviceToolbar)
  const update = usePreference(state => state.update)
  useEffect(() => {
    if (!ready) return
    function shortcut(event: Event) {
      if (document.querySelector('dialog[open], [role="dialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]')) return
      const action = (event as CustomEvent).detail
      if (action === "inspect") run({ kind: action })
    }
    window.addEventListener("helios-browser-tool", shortcut)
    return () => window.removeEventListener("helios-browser-tool", shortcut)
  }, [ready, run])

  return <Menu.Root modal={false}>
    <Menu.Trigger asChild>
      <IconButton label="Browser menu" title="Browser menu" size="icon-xs"><Icon icon={MoreHorizontalIcon} /></IconButton>
    </Menu.Trigger>
    <Menu.Portal>
      <WorkspaceMenu align="end" sideOffset={5} className="min-w-60 text-[13px]">
        <Menu.Item disabled={!ready} onSelect={() => run({ kind: "inspect" })}>
          Open Developer Tools <span className="text-xs text-muted-foreground">⌥⌘I</span>
        </Menu.Item>
        <Submenu label="Device toolbar">
          <Menu.Item onSelect={toggleDevice}>{device ? "Hide" : "Show"} device toolbar</Menu.Item>
          <Menu.CheckboxItem checked={always} onCheckedChange={value => update({ browserDeviceToolbar: value === true })}>
            Always show in new tabs <Menu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></Menu.ItemIndicator>
          </Menu.CheckboxItem>
        </Submenu>
      </WorkspaceMenu>
    </Menu.Portal>
  </Menu.Root>
}
