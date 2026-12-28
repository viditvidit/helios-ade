import type { ComponentProps } from "react"
import { DropdownMenu } from "radix-ui"
import { cn } from "@/lib/utils"

export function WorkspaceMenu({ variant = "workspace", submenu, className, ...props }: ComponentProps<typeof DropdownMenu.Content> & {
  variant?: "workspace" | "thread" | "project" | "computer"
  /** Renders inside a `DropdownMenu.Sub`, which places it beside its trigger. */
  submenu?: boolean
}) {
  const Content = (submenu ? DropdownMenu.SubContent : DropdownMenu.Content) as typeof DropdownMenu.Content
  const thread = variant === "thread"
  const computer = variant === "computer"
  const compact = thread || variant === "project" || computer
  return <Content data-slot={thread ? "thread-menu" : "workspace-menu"}
    className={cn(
      "z-50 overflow-auto overscroll-contain rounded-lg border bg-popover p-1 shadow-xl",
      "[&_[role^=menuitem]]:flex [&_[role^=menuitem]]:min-h-7 [&_[role^=menuitem]]:items-center",
      "[&_[role^=menuitem]]:gap-2 [&_[role^=menuitem]]:px-2.5 [&_[role^=menuitem]]:outline-none",
      "[&_[data-highlighted]]:bg-accent [&_[data-highlighted]]:text-foreground [&_[aria-haspopup=menu][data-state=open]]:bg-accent",
      thread ? "max-h-[min(60dvh,360px)] min-w-[150px]" :
        "max-h-(--radix-dropdown-menu-content-available-height) min-w-[180px] max-w-[min(320px,92vw)] [&_[data-disabled]]:opacity-55 [&_[role=separator]]:m-1 [&_[role=separator]]:h-px [&_[role=separator]]:bg-border [&_[data-radix-collection-item]_svg]:shrink-0",
      compact ? "rounded-2xl p-[5px] [&_[role^=menuitem]]:justify-start [&_[role^=menuitem]]:rounded-xl" :
        "[&_[role^=menuitem]]:justify-between [&_[role^=menuitem]]:rounded-sm",
      computer ? "w-[min(304px,92vw)] [&_[role^=menuitem]]:py-1.5 [&_[role=menuitemradio]>span:first-of-type]:min-w-0 [&_[role=menuitemradio]>span:first-of-type]:flex-1" :
        "[&_[role^=menuitem]]:py-[5px]",
      compact && !computer && "[&_[role=menuitem]_svg]:size-4 [&_[role=menuitem]_svg]:shrink-0",
      className)}
    {...props} />
}
