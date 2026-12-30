import { useEffect, useState, type ReactNode } from "react"
import { settingsSections, type SettingsSection } from "@/features/Settings"
import { Analytics01Icon, ArtificialIntelligence04Icon, BubbleChatIcon, CheckmarkCircle02Icon, ArrowLeft01Icon, ArrowRight01Icon, ComputerIcon, Download04Icon, Folder01Icon, GlobalIcon, PaintBoardIcon, Search01Icon, Settings01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { Command as CommandPrimitive, defaultFilter } from "cmdk"
import { Icon } from "@/components/ui/icon"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandList } from "@/components/ui/command"
import { projectName, recentSessions, sessionStatus } from "../workspaceState"
import type { Project, Session } from "../workspaceState"

const clockTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hour12: true })

const sessionTimeClass = "shrink-0 text-[length:11px] text-muted-foreground tabular-nums data-sidebar:@max-[185px]:hidden data-sidebar:group-hover/chat:hidden data-sidebar:[@media(hover:hover)]:group-has-[:focus-visible]/chat:hidden data-sidebar:group-has-[[data-thread-menu-open]]/chat:hidden"
const sessionStatusClass = "group/status inline-flex min-w-0 shrink-0 items-center gap-1.5 text-[length:12px] font-medium text-muted-foreground data-[tone=success]:text-(--success) data-[tone=running]:text-(--running) data-[tone=error]:text-destructive"
const statusDotClass = "size-1.5 shrink-0 rounded-full bg-current group-data-[tone=running]/status:bg-[#eab308] group-data-[tone=neutral]/status:opacity-65"
const spotlightResultClass = "group/result flex min-h-[44px] items-center gap-2.5 rounded-xl px-2 py-1.5 text-[length:14px] outline-hidden select-none data-selected:bg-accent data-selected:text-foreground"

export function SessionTime({ timestamp, trailing = false, absolute = false, sidebar = false }: { timestamp?: number; trailing?: boolean; absolute?: boolean; sidebar?: boolean }) {
  if (timestamp == null || !Number.isFinite(timestamp)) return null
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return null
  if (absolute) return <time data-sidebar={sidebar || undefined} className={sessionTimeClass} dateTime={date.toISOString()} title={date.toLocaleString()}>{clockTime.format(date)}</time>

  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000))
  const age = minutes < 1 ? "Now" : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`
  return <time data-sidebar={sidebar || undefined} className={sessionTimeClass} dateTime={date.toISOString()}>{age}{trailing && age !== "Now" ? " ago" : ""}</time>
}

export function SessionExpiry({ timestamp }: { timestamp: number }) {
  const [now, setNow] = useState(Date.now)
  const date = new Date(timestamp)
  const valid = Number.isFinite(date.getTime())
  const remaining = timestamp - now
  const expired = remaining <= 0
  useEffect(() => {
    if (!valid || expired) return
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [valid, expired])

  if (!valid) return null
  const minutes = Math.floor(remaining / 60_000)
  const label = expired ? "Expired" : minutes < 1 ? "<1m" : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`
  return <time data-sidebar className={sessionTimeClass} dateTime={date.toISOString()}
    aria-label={expired ? label : `${label} until expiry`} title={`Expires ${date.toLocaleString()}`}>{label}</time>
}

export function SessionIndicator({ connected }: { connected: boolean }) {
  return <span className={sessionStatusClass} data-tone={connected ? "success" : "neutral"} aria-hidden="true">
    <span className={statusDotClass} />
  </span>
}

export function SessionStatus({ session, running, dotOnly = false }: { session: Session; running: boolean; dotOnly?: boolean }) {
  const { label, tone } = sessionStatus(session, running)
  return <span className={sessionStatusClass} data-tone={tone}>
    {!dotOnly && label === "Complete" ? <Icon icon={CheckmarkCircle02Icon} size={15} /> : <span className={statusDotClass} aria-hidden="true" />}
    <span className={dotOnly ? "sr-only" : undefined}>{label}</span>
  </span>
}

const settingsIcons = { general: Settings01Icon, appearance: PaintBoardIcon, agent: ArtificialIntelligence04Icon, devices: ComputerIcon,
  imports: Download04Icon, browser: GlobalIcon, project: Folder01Icon, usage: Analytics01Icon, worktrees: Folder01Icon, updates: Download04Icon }

// cmdk ranks groups by their best match, so reserve the upper half for commands.
function spotlightFilter(value: string, search: string, keywords?: string[]) {
  const command = value.startsWith("command:")
  if (command && keywords?.[0]?.toLowerCase().startsWith(search.trim().toLowerCase())) return 1
  const score = defaultFilter(command ? value.slice(8) : value, search, keywords)
  return score ? score / 2 + (command ? 0.5 : 0) : 0
}

/**
 * A Spotlight command. `run` closes Spotlight first, for actions that move focus.
 * `launch` keeps Spotlight open until it settles and shows a failure inline.
 */
export type SpotlightAction = { id: string; label: string; icon: ReactNode; hint?: string; shortcut?: string; keywords?: string[]
  /** Listed before the user types; other actions appear only when they match the query. */
  pinned?: boolean } &
  ({ run: () => void; launch?: never; children?: never } | { launch: () => Promise<void>; run?: never; children?: never } | { children: SpotlightAction[]; run?: never; launch?: never })

/** Follows `path` through submenus; undefined when an entry on the way no longer exists. */
function spotlightPage(actions: SpotlightAction[], path: string[]) {
  let list = actions, parent: SpotlightAction | undefined
  for (const id of path) {
    parent = list.find(action => action.id === id)
    if (!parent?.children) return undefined
    list = parent.children
  }
  return parent && { parent, list }
}

const actionIconClass = "grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground group-data-selected/result:bg-background group-data-selected/result:text-foreground"

export function SessionSearch({ project, actions = [], open, onOpenChange, select, selectSplit, splitMode, canSplit, restoreFocus, openSettings }: {
  project?: Project
  actions?: SpotlightAction[]
  open: boolean
  onOpenChange: (open: boolean) => void
  select: (id: string) => void
  selectSplit?: (id: string) => void
  splitMode?: boolean
  canSplit?: (session: Session) => boolean
  restoreFocus: () => void
  openSettings: (section: SettingsSection) => void
}) {
  const [query, setQuery] = useState("")
  const [failure, setFailure] = useState<string>()
  const [launching, setLaunching] = useState(false)
  const [path, setPath] = useState<string[]>([])
  const page = path.length ? spotlightPage(actions, path) : undefined
  useEffect(() => { if (!open) { setQuery(""); setFailure(undefined); setPath([]) } }, [open])
  function leavePage() { setPath(current => current.slice(0, -1)); setQuery("") }
  function close() { setQuery(""); onOpenChange(false) }
  async function perform(action: SpotlightAction) {
    setFailure(undefined)
    if (action.children) {
      setPath(current => [...current, action.id]); setQuery("")
      return
    }
    if (action.run) {
      close()
      // Let the dialog return focus before the action moves it.
      requestAnimationFrame(action.run)
      return
    }
    setLaunching(true)
    try {
      await action.launch()
      close()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    } finally {
      setLaunching(false)
    }
  }

  const row = (action: SpotlightAction) => <CommandPrimitive.Item key={action.id} value={"command:" + action.id} keywords={[action.label, ...action.keywords ?? []]}
      className={spotlightResultClass} disabled={launching} onSelect={() => void perform(action)}>
      <span className={actionIconClass}>{action.icon}</span>
      <span className="min-w-0 flex-1 wrap-anywhere">{action.label}</span>
      {action.hint && <span className="max-w-[30%] text-end text-[length:12px] wrap-anywhere text-muted-foreground">{action.hint}</span>}
      {action.shortcut && <kbd className="shrink-0 font-sans text-[length:12px] text-muted-foreground">{action.shortcut}</kbd>}
      {action.children && <Icon icon={ArrowRight01Icon} size={15} className="shrink-0 text-muted-foreground" />}
    </CommandPrimitive.Item>
  const commands = page ? <CommandGroup heading={page.parent.label}>{page.list.map(row)}</CommandGroup> : <CommandGroup heading="Commands">
    {actions.filter(action => action.pinned || query.trim()).map(row)}
    {settingsSections.filter(section => query.trim() || section.id === "general" || section.id === "project").map(section =>
      <CommandPrimitive.Item key={section.id} value={section.id === "general" ? "command:Open Settings" : "command:Open " + section.title}
        className={spotlightResultClass} keywords={["settings", section.title]} onSelect={() => { close(); openSettings(section.id) }}>
        <span className={actionIconClass}><Icon icon={settingsIcons[section.id]} /></span>
        <span className="min-w-0 flex-1 wrap-anywhere">{section.id === "general" ? "Open Settings" : "Open " + section.title}</span>
        <span className="max-w-[30%] text-end text-[length:12px] wrap-anywhere text-muted-foreground">{section.id === "general" ? "General" : "Settings"}</span>
      </CommandPrimitive.Item>)}
  </CommandGroup>
  function chooseChat(id: string, split: boolean) {
    close()
    if (split) selectSplit?.(id)
    else select(id)
  }

  const chats = <CommandGroup heading="Chats" className="p-0 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-1 **:[[cmdk-group-heading]]:pb-2 **:[[cmdk-group-heading]]:font-normal">
    {recentSessions(project?.sessions ?? []).filter(session => !splitMode || canSplit?.(session)).map((session) => <CommandPrimitive.Item key={session.id}
      value={session.id} keywords={[session.title]} className={spotlightResultClass}
      data-split-chat={canSplit?.(session) ? session.id : undefined}
      onSelect={() => chooseChat(session.id, Boolean(splitMode))}>
      <span className={actionIconClass}><Icon icon={BubbleChatIcon} /></span>
      <span className="min-w-0 flex-1 wrap-anywhere">{session.title}</span>
      {project && <span className="max-w-[30%] text-end text-[length:12px] wrap-anywhere text-muted-foreground">{projectName(project)}</span>}
      {project?.active === session.id && <span className="text-muted-foreground"><Icon icon={Tick02Icon} size={14} /><span className="sr-only">Current session</span></span>}
    </CommandPrimitive.Item>)}
  </CommandGroup>

  return <CommandDialog open={open} onOpenChange={open => { if (!open) setQuery(""); onOpenChange(open) }}
    title={splitMode ? "Open chat in split view" : "Command palette"}
    description={splitMode ? "Find a chat in this project to open next to the primary chat." : project ? `Run a command, or search to find a chat in ${projectName(project)}.` : "Open a Settings page or run a command."}
    className="top-[22%] right-0 left-0 mx-auto w-[min(700px,calc(100%-2rem))] max-w-none translate-x-0 translate-y-0 rounded-[20px]! border-0 bg-popover ring-0 data-open:zoom-in-100 px-2 py-1.5 shadow-[0_14px_40px_rgb(0_0_0/.2)] sm:max-w-none motion-reduce:animate-none"
    overlayClassName="bg-black/60 supports-backdrop-filter:backdrop-blur-none motion-reduce:animate-none"
    onCloseAutoFocus={(event) => {
      event.preventDefault()
      restoreFocus()
    }}>
    <Command className="min-w-0 bg-transparent p-0" filter={spotlightFilter} onKeyDownCapture={event => {
      const mac = navigator.platform.startsWith("Mac")
      if (event.key !== "Enter" || event.nativeEvent.isComposing || event.shiftKey || event.altKey ||
          !(mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return
      const chat = event.currentTarget.querySelector<HTMLElement>('[data-split-chat][data-selected="true"]')?.dataset.splitChat
      if (!chat || !selectSplit) return
      event.preventDefault()
      event.stopPropagation()
      chooseChat(chat, true)
    }}>
      <div className="flex items-center gap-2 px-2 text-[length:13px]">
        <Icon icon={Search01Icon} size={17} className="shrink-0 text-muted-foreground" />
        {page && <button type="button" onClick={leavePage} className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-accent ps-1.5 pe-2.5 text-[length:12px] font-medium hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-ring">
          <Icon icon={ArrowLeft01Icon} size={13} />{page.parent.label}</button>}
        <CommandPrimitive.Input data-slot="command-input" aria-label={splitMode ? "Search chats in this project" : "Search commands and chats"} placeholder={splitMode ? "Search chats in this project…" : page ? "Search…" : "Search commands and chats…"} value={query} onValueChange={setQuery}
          onKeyDown={event => { if (event.key === "Backspace" && !query && page) { event.preventDefault(); leavePage() } }}
          className="h-12 min-w-0 flex-1 bg-transparent text-[length:15px] outline-hidden placeholder:text-muted-foreground" />
      </div>
      <CommandList className="max-h-[min(34rem,calc(100dvh-9rem))] py-0.5 [&_[cmdk-group]]:p-0 [&_[cmdk-group]+[cmdk-group]]:mt-1 [&_[cmdk-group-heading]]:px-1.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[length:12px] scroll-py-2 overscroll-contain">
        {failure && <p role="alert" className="px-1.5 py-1 text-[length:12px] wrap-anywhere text-destructive">{failure}</p>}
        <CommandEmpty className="text-muted-foreground">{splitMode ? "No matching chats." : "No matching commands or chats."}</CommandEmpty>
        {!splitMode && commands}
        {(splitMode || (!page && query.trim())) && chats}
      </CommandList>
    </Command>
  </CommandDialog>
}
