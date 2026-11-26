import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { useRef, useState } from "react"
import type { ReactElement } from "react"
import { DropdownMenu } from "radix-ui"
import { Archive02Icon, ArchiveRestoreIcon, Cancel01Icon, Delete02Icon, Edit03Icon, PinIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"

export type ThreadAction = "rename" | "delete" | "close" | "archive"

export function ThreadMenu({ children, closeable, pin, archived, deletable = true, onAction }: {
  children: ReactElement
  archived?: boolean
  closeable: boolean
  deletable?: boolean
  pin?: { pinned: boolean; toggle: () => void }
  onAction: (action: ThreadAction, trigger: HTMLElement) => void
}) {
  const row = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  function choose(action: ThreadAction) {
    const element = row.current?.querySelector("button")
    if (element) requestAnimationFrame(() => onAction(action, element))
  }

  return <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
    <div ref={row} className="relative flex min-w-0 flex-1" data-thread-menu-open={open || undefined}
      onContextMenu={event => { event.preventDefault(); setOpen(true) }}
      onKeyDown={event => {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return
        event.preventDefault()
        setOpen(true)
      }}>
      {children}
      <DropdownMenu.Trigger aria-hidden tabIndex={-1} className="pointer-events-none absolute inset-0" />
    </div>
    <DropdownMenu.Portal>
      <WorkspaceMenu variant="thread" side="right" align="start" sideOffset={5}
        onCloseAutoFocus={event => { event.preventDefault(); row.current?.querySelector("button")?.focus({ preventScroll: true }) }}>
        {pin && <DropdownMenu.Item onSelect={pin.toggle}><Icon icon={PinIcon} className={pin.pinned ? "fill-current text-muted-foreground" : undefined} />{pin.pinned ? "Unpin chat" : "Pin chat"}</DropdownMenu.Item>}
        <DropdownMenu.Item onSelect={() => choose("rename")}><Icon icon={Edit03Icon} />Rename</DropdownMenu.Item>
        {pin && <DropdownMenu.Item onSelect={() => choose("archive")}><Icon icon={archived ? ArchiveRestoreIcon : Archive02Icon} />{archived ? "Unarchive chat" : "Archive chat"}</DropdownMenu.Item>}
        {closeable && <DropdownMenu.Item onSelect={() => choose("close")}><Icon icon={Cancel01Icon} />Close session</DropdownMenu.Item>}
        {deletable && <DropdownMenu.Item onSelect={() => choose("delete")} className="text-destructive"><Icon icon={Delete02Icon} />Delete session…</DropdownMenu.Item>}
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}
