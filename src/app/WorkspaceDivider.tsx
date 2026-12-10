import type { ComponentProps } from "react"
import { ResizeHandle } from "@/components/ui/resizable"

const dividerClass = [
  "relative z-1 shrink-0 touch-none bg-border/30 data-[separator=hover]:bg-ring data-[separator=active]:bg-ring focus-visible:bg-border",
  "aria-[orientation=vertical]:w-px aria-[orientation=vertical]:cursor-col-resize aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:cursor-row-resize",
  "focus-visible:after:absolute focus-visible:after:inset-1/2 focus-visible:after:h-1.5 focus-visible:after:w-6 focus-visible:after:-translate-1/2 focus-visible:after:rounded-sm focus-visible:after:bg-ring",
  "aria-[orientation=vertical]:focus-visible:after:h-6 aria-[orientation=vertical]:focus-visible:after:w-1.5",
  "[:root:has(&[aria-orientation=vertical][data-separator=active])]:cursor-col-resize [:root:has(&[aria-orientation=horizontal][data-separator=active])]:cursor-row-resize",
].join(" ")

export function WorkspaceDivider(props: Omit<ComponentProps<typeof ResizeHandle>, "className">) {
  return <ResizeHandle className={dividerClass} {...props} />
}
