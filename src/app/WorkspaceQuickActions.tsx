import { useEffect, useRef, useState, type ReactNode } from "react"
import { DropdownMenu } from "radix-ui"
import { ArrowLeft01Icon, ArrowRight01Icon, DashboardSquare02Icon } from "@hugeicons/core-free-icons"
import type { HugeiconsIconProps } from "@hugeicons/react"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { navButtonClass } from "./DesktopChrome"

export type QuickSubviewContext = {
  inMenu: boolean
  rowClassName: string
  close: () => void
  header: (title: string, action?: ReactNode) => ReactNode
}

/** One workbench shortcut, shared by the gutter rail and the header card so both always offer the same options. */
export type QuickAction = {
  id: string
  label: string
  icon: HugeiconsIconProps["icon"]
  iconClassName?: string
  title?: string
  trailing?: ReactNode
  pressed?: boolean
  /** Replaces the top-level shortcuts with a nested list when selected. */
  subview?: (context: QuickSubviewContext) => ReactNode
  run?: () => void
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
    {action.subview && <Icon icon={ArrowRight01Icon} size={14} className="text-muted-foreground/70" />}
  </>
}

function SubviewHeader({ title, backLabel, back, action, inMenu }: {
  title: string; backLabel: string; back: () => void; action?: ReactNode; inMenu?: boolean
}) {
  return <div className="flex h-6 min-w-0 shrink-0 items-center gap-1 ps-1 pe-0.5 text-[length:12px]">
    <IconButton size="icon-xs" className="size-5 shrink-0 text-muted-foreground hover:text-foreground"
      label={backLabel} title={backLabel} onClick={back}>
      <Icon icon={ArrowLeft01Icon} size={14} />
    </IconButton>
    {inMenu
      ? <DropdownMenu.Label className="min-w-0 flex-1 truncate font-medium text-foreground">{title}</DropdownMenu.Label>
      : <h2 className="min-w-0 flex-1 truncate font-medium text-foreground">{title}</h2>}
    {action}
  </div>
}

/** A quiet list in the right gutter, shown only while the main pane is wide enough for it. */
export function QuickActionsRail({ chatId, title, actions }: { chatId?: string; title: string; actions: QuickAction[] }) {
  const [subviewId, setSubviewId] = useState<string>()
  const nav = useRef<HTMLElement>(null)
  useEffect(() => { setSubviewId(undefined) }, [chatId])
  const activeSubview = actions.find(action => action.id === subviewId)?.subview
  const back = () => setSubviewId(undefined)
  const enter = (id: string) => {
    const keyboard = nav.current?.querySelector(":focus-visible") !== null
    setSubviewId(id)
    if (keyboard) requestAnimationFrame(() => nav.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }))
  }
  return <nav ref={nav} aria-label="Workspace shortcuts"
    onKeyDown={event => { if (event.key === "Escape" && activeSubview) { event.preventDefault(); back() } }}
    className={`absolute end-4 top-[60px] z-20 max-h-[calc(100%-76px)] w-[196px] flex-col gap-0.5 overflow-y-auto overscroll-contain ${railShown}`}>
    {activeSubview ? activeSubview({
      inMenu: false, rowClassName: railRow, close: back,
      header: (subviewTitle, action) => <SubviewHeader title={subviewTitle} backLabel={`Back to On ${title}`} back={back} action={action} />,
    }) : <>
      <h2 className="flex h-6 min-w-0 shrink-0 items-center px-2 text-[length:12px] text-muted-foreground"><span className="truncate" title={title}>On {title}</span></h2>
      {actions.map(action => <button key={action.id} type="button" aria-pressed={action.pressed}
        onClick={() => action.subview ? enter(action.id) : action.run?.()} title={action.title}
        className={railRow}>
        <Label action={action} />
      </button>)}
    </>}
  </nav>
}

/**
 * The same shortcuts in a floating card, for layouts without a free gutter: Wide width, split view, or an open workbench.
 * With `gutter`, the rail may be showing instead, so the trigger hides whenever the rail does.
 */
export function QuickActionsMenu({ chatId, title, actions, gutter }: { chatId?: string; title: string; actions: QuickAction[]; gutter?: boolean }) {
  const [open, setOpen] = useState(false)
  const [subviewId, setSubviewId] = useState<string>()
  useEffect(() => { setSubviewId(undefined) }, [chatId])
  const activeSubview = actions.find(action => action.id === subviewId)?.subview
  const back = () => setSubviewId(undefined)
  const close = () => { setOpen(false); setSubviewId(undefined) }
  return <DropdownMenu.Root modal={false} open={open} onOpenChange={next => { setOpen(next); if (!next) setSubviewId(undefined) }}>
    <DropdownMenu.Trigger asChild>
      <IconButton className={`${navButtonClass} data-[state=open]:bg-accent data-[state=open]:text-foreground ${gutter ? railHidden : ""}`} label="Workspace shortcuts" title="Workspace shortcuts">
        <Icon icon={DashboardSquare02Icon} size={16} />
      </IconButton>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <WorkspaceMenu align="end" sideOffset={5}
        onEscapeKeyDown={event => { if (activeSubview) { event.preventDefault(); back() } }}
        className="flex max-h-[min(24rem,calc(100dvh-6rem))] w-[228px] flex-col gap-0.5 overflow-y-auto rounded-[14px] border-border/30 p-1.5">
        {activeSubview ? activeSubview({
          inMenu: true, rowClassName: menuRow, close,
          header: (subviewTitle, action) => <SubviewHeader title={subviewTitle} backLabel={`Back to On ${title}`} back={back} action={action} inMenu />,
        }) : <>
          <DropdownMenu.Label className="flex h-6 min-w-0 items-center px-2 text-[length:12px] text-muted-foreground"><span className="truncate" title={title}>On {title}</span></DropdownMenu.Label>
          {actions.map(action => <DropdownMenu.Item key={action.id}
            onSelect={event => {
              if (action.subview) { event.preventDefault(); setSubviewId(action.id) }
              else action.run?.()
            }} textValue={action.label} title={action.title}
            className={`${menuRow} ${action.pressed ? "text-foreground" : ""}`}>
            <Label action={action} />
          </DropdownMenu.Item>)}
        </>}
      </WorkspaceMenu>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}
