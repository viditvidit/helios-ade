import { useRef } from "react"
import type { ReactElement } from "react"
import { ContextMenu } from "radix-ui"

export type ThreadAction = "rename" | "delete" | "close"

export function ThreadMenu({ children, closeable, onAction }: {
  children: ReactElement
  closeable: boolean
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
      target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: bounds.left + 12, clientY: bounds.bottom }))
    }}>{children}</ContextMenu.Trigger>
    <ContextMenu.Portal>
      <ContextMenu.Content data-slot="thread-menu" className="thread-menu">
        <ContextMenu.Item onSelect={() => choose("rename")}>Rename</ContextMenu.Item>
        {closeable && <ContextMenu.Item onSelect={() => choose("close")}>Close session</ContextMenu.Item>}
        <ContextMenu.Item onSelect={() => choose("delete")}>Delete session…</ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu.Portal>
  </ContextMenu.Root>
}
