import { useRef } from "react"
import type { ReactElement } from "react"
import { ContextMenu } from "radix-ui"
import { Cancel01Icon, Delete02Icon, Edit03Icon, PinIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"

export type ThreadAction = "rename" | "delete" | "close" | "archive"

export function ThreadMenu({ children, closeable, pin, archived, onAction }: {
  children: ReactElement
  archived?: boolean
  closeable: boolean
  pin?: { pinned: boolean; toggle: () => void }
  onAction: (action: ThreadAction, trigger: HTMLElement) => void
}) {
  const trigger = useRef<HTMLSpanElement>(null)

  function choose(action: ThreadAction) {
    const element = trigger.current
    if (element) requestAnimationFrame(() => onAction(action, element))
  }

  return <ContextMenu.Root>
    <ContextMenu.Trigger asChild ref={trigger} aria-haspopup="menu" aria-keyshortcuts="Shift+F10" onKeyDown={(event) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return
      event.preventDefault()
      const target = event.currentTarget
      const bounds = target.getBoundingClientRect()
      target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: bounds.right, clientY: bounds.top }))
    }}>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal>
      <ContextMenu.Content data-slot="thread-menu" className="thread-menu">
        {pin && <ContextMenu.Item onSelect={pin.toggle}><Icon icon={PinIcon} className={pin.pinned ? "fill-current text-muted-foreground" : undefined} />{pin.pinned ? "Unpin chat" : "Pin chat"}</ContextMenu.Item>}
        <ContextMenu.Item onSelect={() => choose("rename")}><Icon icon={Edit03Icon} />Rename</ContextMenu.Item>
        {pin && <ContextMenu.Item onSelect={() => choose("archive")}>{archived ? "Unarchive chat" : "Archive chat"}</ContextMenu.Item>}
        {closeable && <ContextMenu.Item onSelect={() => choose("close")}><Icon icon={Cancel01Icon} />Close session</ContextMenu.Item>}
        <ContextMenu.Item onSelect={() => choose("delete")} className="text-destructive"><Icon icon={Delete02Icon} />Delete session…</ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu.Portal>
  </ContextMenu.Root>
}
