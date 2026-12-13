import { MoreHorizontalIcon } from "@hugeicons/core-free-icons"
import { DropdownMenu as Menu } from "radix-ui"
import { useEffect } from "react"
import { IconButton } from "@/components/IconButton"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { Icon } from "@/components/ui/icon"

export type BrowserTool = { kind: "inspect" }

type Props = {
  ready: boolean
  run: (action: BrowserTool) => void
}

export function BrowserMenu({ ready, run }: Props) {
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
      </WorkspaceMenu>
    </Menu.Portal>
  </Menu.Root>
}
