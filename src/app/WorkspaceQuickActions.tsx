import type { ReactNode } from "react"
import { DropdownMenu } from "radix-ui"
import { DashboardSquare02Icon } from "@hugeicons/core-free-icons"
import type { HugeiconsIconProps } from "@hugeicons/react"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { navButtonClass } from "./DesktopChrome"

/** One workbench shortcut, shared by the gutter rail and the header card so both always offer the same options. */
export type QuickAction = {
  id: string
  label: string
  icon: HugeiconsIconProps["icon"]
  iconClassName?: string
  title?: string
  trailing?: ReactNode
  pressed?: boolean
  run: () => void
}

// The main pane is the `main` container. From 75rem (1200px) it leaves room for the 196px rail beside a Normal-width transcript.
const railShown = "hidden @min-[75rem]/main:flex"
const railHidden = "@min-[75rem]/main:hidden"
/**
 * For the `main` container: while the rail shows, the primary chat's transcript and composer inset by the rail
 * (196px + 16px edge + 16px gap) and center beside it; the scroller itself keeps its scrollbar at the pane edge.
 * Targeted directly at `[data-quick-inset]` with a non-inherited `@property` so toggling never walks transcript descendants.
 */
export const quickRailInset = "@min-[75rem]/main:[&_[data-chat-pane=primary]_[data-quick-inset]]:[--quick-rail-inset:228px]"

const rowClass = "flex h-[30px] w-full min-w-0 shrink-0 items-center gap-2 rounded-lg px-2 text-left text-[length:13px] outline-none [&_svg]:shrink-0"
const railRow = `${rowClass} text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent/60 focus-visible:text-foreground aria-pressed:text-foreground`
const menuRow = `${rowClass} px-2! text-muted-foreground data-highlighted:text-foreground`

/** A dim count beside a shortcut, such as open terminals or browser tabs; nothing when there are none. */
export function QuickCount({ value, label }: { value?: number; label: string }) {
  if (!value) return null
  return <span className="shrink-0 text-[length:12px] text-muted-foreground tabular-nums" aria-label={`${value} ${label}`}>{value}</span>
}

function Label({ action }: { action: QuickAction }) {
  return <>
    <Icon icon={action.icon} size={16} className={action.iconClassName} />
    <span className="min-w-0 flex-1 truncate">{action.label}</span>
    {action.trailing}
  </>
}

/** A quiet list in the right gutter, shown only while the main pane is wide enough for it. */
export function QuickActionsRail({ title, actions, extra }: { title: string; actions: QuickAction[]; extra?: (rowClassName: string) => ReactNode }) {
  return <nav aria-label="Workspace shortcuts" className={`absolute end-4 top-[60px] z-20 max-h-[calc(100%-76px)] w-[196px] flex-col gap-0.5 overflow-y-auto overscroll-contain ${railShown}`}>
    <h2 className="flex h-6 min-w-0 shrink-0 items-center px-2 text-[length:12px] text-muted-foreground"><span className="truncate" title={title}>On {title}</span></h2>
    {actions.map(action => <button key={action.id} type="button" aria-pressed={action.pressed} onClick={action.run} title={action.title}
      className={railRow}>
      <Label action={action} />
    </button>)}
    {extra?.(railRow)}
  </nav>
}

/**
 * The same shortcuts in a floating card, for layouts without a free gutter: Wide width, split view, or an open workbench.
 * With `gutter`, the rail may be showing instead, so the trigger hides whenever the rail does.
 */
export function QuickActionsMenu({ title, actions, gutter, extra }: { title: string; actions: QuickAction[]; gutter?: boolean; extra?: (rowClassName: string) => ReactNode }) {
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <IconButton className={`${navButtonClass} data-[state=open]:bg-accent data-[state=open]:text-foreground ${gutter ? railHidden : ""}`} label="Workspace shortcuts" title="Workspace shortcuts">
        <Icon icon={DashboardSquare02Icon} size={16} />
      </IconButton>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <WorkspaceMenu align="end" sideOffset={5} className="flex w-[228px] flex-col gap-0.5 rounded-[14px] border-border/30 p-1.5">
        <DropdownMenu.Label className="flex h-6 min-w-0 items-center px-2 text-[length:12px] text-muted-foreground"><span className="truncate" title={title}>On {title}</span></DropdownMenu.Label>
        {actions.map(action => <DropdownMenu.Item key={action.id} onSelect={action.run} textValue={action.label} title={action.title}
          className={`${menuRow} ${action.pressed ? "text-foreground" : ""}`}>
          <Label action={action} />
        </DropdownMenu.Item>)}
        {extra?.(menuRow)}
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}
