import { useEffect, useState } from "react"
import { settingsSections, type SettingsSection } from "@/features/Settings/sections"
import { BubbleChatIcon, CheckmarkCircle02Icon, Search01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { Command as CommandPrimitive, defaultFilter } from "cmdk"
import { Icon } from "@/components/ui/icon"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command"
import { IconButton } from "@/components/IconButton"
import { usePreferences } from "@/shared/PreferencesProvider"
import { projectName, recentSessions, sessionStatus, sideChatParent } from "./workspaceState"
import type { Project, Session } from "./workspaceState"

export function SessionTime({ timestamp, trailing = false, tooltip = true }: { timestamp?: number; trailing?: boolean; tooltip?: boolean }) {
  if (timestamp == null || !Number.isFinite(timestamp)) return null
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000))
  const age = minutes < 1 ? "Now" : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return null
  return <time className="session-time" dateTime={date.toISOString()} title={tooltip ? date.toLocaleString() : undefined}>{age}{trailing && age !== "Now" ? " ago" : ""}</time>
}

export function SessionStatus({ session, running, dotOnly = false }: { session: Session; running: boolean; dotOnly?: boolean }) {
  const { label, tone } = sessionStatus(session, running)
  return <span className="session-status" data-tone={tone} title={label}>
    {!dotOnly && label === "Complete" ? <Icon icon={CheckmarkCircle02Icon} size={15} /> : <span className="status-dot" aria-hidden="true" />}
    <span className={dotOnly ? "sr-only" : undefined}>{label}</span>
  </span>
}

export function RecentSessions({ project, running, select, search }: {
  project: Project
  running: ReadonlySet<string>
  select: (id: string) => void
  search: () => void
}) {
  const recent = recentSessions(project.sessions).filter(session => !sideChatParent(project, session) && (session.id !== project.active || session.turns.length > 0)).slice(0, 5)
  if (!recent.length) return null
  return <section className="recent-sessions" aria-label="Recent sessions">
    <header>
      <h2>Recent sessions</h2>
      <IconButton label="Search sessions" onClick={search}><Icon icon={Search01Icon} /></IconButton>
    </header>
    <ul>{recent.map((session) => <li key={session.id}>
      <button type="button" className="recent-session" onClick={() => select(session.id)}>
        <span className="recent-session-name truncate" title={session.title}>{session.title}</span>
        <SessionStatus session={session} running={running.has(session.id)} />
        <span className="recent-session-time"><SessionTime timestamp={session.updatedAt} /></span>
      </button>
    </li>)}</ul>
  </section>
}

// cmdk ranks groups by their best match, so reserve the upper half for commands.
function spotlightFilter(value: string, search: string, keywords?: string[]) {
  const command = value.startsWith("command:")
  const score = defaultFilter(command ? value.slice(8) : value, search, keywords)
  return score ? score / 2 + (command ? 0.5 : 0) : 0
}

export function SessionSearch({ project, open, onOpenChange, select, restoreFocus, openSettings }: {
  project?: Project
  open: boolean
  onOpenChange: (open: boolean) => void
  select: (id: string) => void
  restoreFocus: () => void
  openSettings: (section: SettingsSection) => void
}) {
  const { update } = usePreferences()
  const [query, setQuery] = useState("")
  useEffect(() => { if (!open) setQuery("") }, [open])
  function close() { setQuery(""); onOpenChange(false) }

  return <CommandDialog open={open} onOpenChange={open => { if (!open) setQuery(""); onOpenChange(open) }}
    title="Command palette"
    description={project ? `Find a session in ${projectName(project)} or run a command.` : "Open a Settings page or run a command."}
    className="top-1/2 -translate-y-1/2 gap-0 shadow-none ring-0 sm:max-w-[640px] motion-reduce:animate-none dark:bg-[color-mix(in_oklab,var(--popover),var(--muted)_65%)]"
    overlayClassName="bg-black/60 supports-backdrop-filter:backdrop-blur-none motion-reduce:animate-none"
    onCloseAutoFocus={(event) => {
      event.preventDefault()
      restoreFocus()
    }}>
    <Command className="bg-transparent p-0" filter={spotlightFilter}>
      <div className="flex h-16 shrink-0 items-center gap-4 px-6">
        <Icon icon={Search01Icon} size={18} className="shrink-0 text-muted-foreground" />
        <CommandPrimitive.Input data-slot="command-input" aria-label="Search commands and chats" placeholder="Search commands and chats…" value={query} onValueChange={setQuery}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-hidden placeholder:text-muted-foreground/80" />
      </div>
      <CommandList className="max-h-[min(30rem,calc(100dvh-6rem))] scroll-py-2 overscroll-contain px-2.5 pt-1 pb-2.5">
        <CommandEmpty className="text-muted-foreground">No matching commands or chats.</CommandEmpty>
        <CommandGroup heading="Commands">
          {settingsSections.filter(section => query.trim() || section.id === "general" || section.id === "project").map(section =>
            <CommandItem key={section.id} value={section.id === "general" ? "command:Open Settings" : "command:Open " + section.title}
              keywords={["settings", section.title]} onSelect={() => { close(); openSettings(section.id) }}>
              {section.id === "general" ? "Open Settings" : "Open " + section.title}
            </CommandItem>)}
          {query.trim() && (["light", "dark", "system"] as const).map(theme =>
            <CommandItem key={theme} value={`command:Switch to ${theme} mode`} keywords={["theme", "appearance"]}
              onSelect={() => { update({ theme }); close() }}>Switch to {theme} mode</CommandItem>)}
        </CommandGroup>
        <CommandGroup heading="Chats" className="p-0 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-1 **:[[cmdk-group-heading]]:pb-2 **:[[cmdk-group-heading]]:font-normal">
          {recentSessions(project?.sessions ?? []).map((session) => <CommandItem key={session.id}
            value={session.id} keywords={[session.title]} className="min-h-14 gap-3 px-3 py-2 data-selected:bg-accent in-data-[slot=dialog-content]:rounded-xl! [&>svg:last-child]:hidden"
            onSelect={() => { select(session.id); close() }}>
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground/5 text-muted-foreground">
              <Icon icon={BubbleChatIcon} />
            </span>
            <span className="min-w-0 flex-1 truncate" title={session.title}>{session.title}</span>
            <SessionTime timestamp={session.updatedAt} />
            {project?.active === session.id && <span className="text-muted-foreground"><Icon icon={Tick02Icon} /><span className="sr-only">Current session</span></span>}
          </CommandItem>)}
        </CommandGroup>
      </CommandList>
    </Command>
  </CommandDialog>
}
