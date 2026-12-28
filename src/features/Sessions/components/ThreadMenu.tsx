import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { useRef, useState } from "react"
import type { ReactElement } from "react"
import { DropdownMenu } from "radix-ui"
import { Archive02Icon, ArchiveRestoreIcon, Cancel01Icon, ComputerPhoneSyncIcon, Delete02Icon, Edit03Icon, PinIcon, SquareArrowUpRight02Icon, Tick02Icon, LayoutRightIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"

export type ThreadAction = "rename" | "delete" | "close" | "archive" | "complete" | "window" | "split" | "continue"

export function ThreadMenu({ children, closeable, pin, archived, completable, bulkCompletion, deletable = true, movable, splittable, continuable, onAction }: {
  children: ReactElement
  archived?: boolean
  closeable: boolean
  completable?: boolean
  bulkCompletion?: { count: number; clear: () => void }
  deletable?: boolean
  /** Offers Move to New Window for a top-level chat. */
  movable?: boolean
  splittable?: boolean
  /** Offers moving the chat and its code to another computer. */
  continuable?: boolean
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
        {bulkCompletion ? <>
          <DropdownMenu.Item disabled={!bulkCompletion.count} onSelect={() => choose("complete")}><Icon icon={Tick02Icon} />Mark as completed{bulkCompletion.count > 0 && ` (${bulkCompletion.count})`}</DropdownMenu.Item>
          <DropdownMenu.Item onSelect={bulkCompletion.clear}>Clear selection</DropdownMenu.Item>
        </> : <>
        <ThreadMenuItems pin={pin} archived={archived} closeable={closeable} completable={completable} deletable={deletable}
          movable={movable} splittable={splittable} continuable={continuable} choose={choose} />
        </>}
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}

export type ThreadMenuOptions = {
  archived?: boolean
  closeable: boolean
  completable?: boolean
  deletable?: boolean
  movable?: boolean
  splittable?: boolean
  continuable?: boolean
  pin?: { pinned: boolean; toggle: () => void }
}

/** The chat actions shared by the sidebar row's context menu and the floating header's chat menu. */
export function ThreadMenuItems({ pin, archived, closeable, completable, deletable = true, movable, splittable, continuable, choose }: ThreadMenuOptions & {
  choose: (action: ThreadAction) => void
}) {
  return <>
    {pin && <DropdownMenu.Item onSelect={pin.toggle}><Icon icon={PinIcon} className={pin.pinned ? "fill-current text-muted-foreground" : undefined} />{pin.pinned ? "Unpin" : "Pin"}</DropdownMenu.Item>}
    <DropdownMenu.Item onSelect={() => choose("rename")}><Icon icon={Edit03Icon} />Rename</DropdownMenu.Item>
    {splittable && <DropdownMenu.Item onSelect={() => choose("split")}><Icon icon={LayoutRightIcon} />Open in split view</DropdownMenu.Item>}
    {movable && <DropdownMenu.Item onSelect={() => choose("window")}><Icon icon={SquareArrowUpRight02Icon} />Move to New Window</DropdownMenu.Item>}
    {continuable && <DropdownMenu.Item aria-haspopup="dialog" onSelect={() => choose("continue")}><Icon icon={ComputerPhoneSyncIcon} />Continue on…</DropdownMenu.Item>}
    {completable && <DropdownMenu.Item onSelect={() => choose("complete")}><Icon icon={Tick02Icon} />Mark as completed</DropdownMenu.Item>}
    {pin && <DropdownMenu.Item onSelect={() => choose("archive")}><Icon icon={archived ? ArchiveRestoreIcon : Archive02Icon} />{archived ? "Unarchive" : "Archive"}</DropdownMenu.Item>}
    {closeable && <DropdownMenu.Item onSelect={() => choose("close")}><Icon icon={Cancel01Icon} />Close session</DropdownMenu.Item>}
    {deletable && <DropdownMenu.Item onSelect={() => choose("delete")} className="text-destructive"><Icon icon={Delete02Icon} />Delete…</DropdownMenu.Item>}
  </>
}
