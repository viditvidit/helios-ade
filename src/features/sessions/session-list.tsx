import { ArrowRight01Icon, BubbleChatIcon, CheckmarkCircle02Icon, Moon02Icon, Search01Icon, Sun01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { Command as CommandPrimitive } from "cmdk"
import { Icon } from "@/components/ui/icon"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command"
import { IconButton } from "@/components/icon-button"
import { usePreferences } from "@/shared/preferences"
import { projectName, recentSessions, sessionStatus } from "./workspace-state"
import type { Project, Session } from "./workspace-state"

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
  return <span className="session-status" data-tone={tone}>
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
  const recent = recentSessions(project.sessions).filter((session) => session.id !== project.active || session.turns.length > 0).slice(0, 5)
  if (!recent.length) return null
  return <section className="recent-sessions" aria-label="Recent sessions">
    <header>
      <h2>Recent sessions</h2>
      <IconButton label="Search sessions" onClick={search}><Icon icon={Search01Icon} /></IconButton>
    </header>
    <ul>{recent.map((session) => <li key={session.id}>
      <button type="button" className="recent-session" onClick={() => select(session.id)}>
        <span className="recent-session-name">
          <span className="truncate" title={session.title}>{session.title}</span>
          <span className="truncate">{projectName(project.directory)}</span>
        </span>
        <SessionStatus session={session} running={running.has(session.id)} />
        <span className="recent-session-time"><SessionTime timestamp={session.updatedAt} trailing /></span>
        <Icon icon={ArrowRight01Icon} size={14} />
      </button>
    </li>)}</ul>
  </section>
}

export function SessionSearch({ project, open, onOpenChange, select, restoreFocus }: {
  project?: Project
  open: boolean
  onOpenChange: (open: boolean) => void
  select: (id: string) => void
  restoreFocus: () => void
}) {
  const { dark, update } = usePreferences()

  return <CommandDialog open={open} onOpenChange={onOpenChange}
    title="Spotlight"
    description={project ? `Find a session in ${projectName(project.directory)} or change the theme.` : "Change the theme or open a project to search its sessions."}
    className="top-1/2 -translate-y-1/2 gap-0 shadow-none sm:max-w-[640px] motion-reduce:animate-none dark:bg-[color-mix(in_oklab,var(--popover),var(--muted)_65%)]"
    overlayClassName="bg-black/60 supports-backdrop-filter:backdrop-blur-none motion-reduce:animate-none"
    onCloseAutoFocus={(event) => {
      event.preventDefault()
      restoreFocus()
    }}>
    <Command className="bg-transparent p-0">
      <div className="flex h-16 shrink-0 items-center gap-4 px-6">
        <Icon icon={Search01Icon} size={18} className="shrink-0 text-muted-foreground" />
        <CommandPrimitive.Input data-slot="command-input" aria-label="Search sessions" placeholder="Search sessions…"
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-hidden placeholder:text-muted-foreground/80" />
        <div className="spotlight-theme" role="group" aria-label="Appearance" onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") event.stopPropagation()
        }}>
          <IconButton label="Light theme" aria-pressed={!dark} onClick={() => update({ theme: "light" })}><Icon icon={Sun01Icon} /></IconButton>
          <IconButton label="Dark theme" aria-pressed={dark} onClick={() => update({ theme: "dark" })}><Icon icon={Moon02Icon} /></IconButton>
        </div>
      </div>
      <CommandList className="max-h-[min(30rem,calc(100dvh-6rem))] scroll-py-2 overscroll-contain px-2.5 pt-1 pb-2.5">
        <CommandEmpty className="text-muted-foreground">No matching sessions.</CommandEmpty>
        <CommandGroup heading="Sessions" className="p-0 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-1 **:[[cmdk-group-heading]]:pb-2 **:[[cmdk-group-heading]]:font-normal">
          {recentSessions(project?.sessions ?? []).map((session) => <CommandItem key={session.id}
            value={session.id} keywords={[session.title]} className="min-h-14 gap-3 px-3 py-2 data-selected:bg-accent in-data-[slot=dialog-content]:rounded-xl! [&>svg:last-child]:hidden"
            onSelect={() => { select(session.id); onOpenChange(false) }}>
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
