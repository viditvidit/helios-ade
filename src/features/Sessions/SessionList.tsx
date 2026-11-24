import { useEffect, useState } from "react"
import { settingsSections, type SettingsSection } from "@/features/Settings/sections"
import { Analytics01Icon, ArtificialIntelligence04Icon, BubbleChatIcon, CheckmarkCircle02Icon, ComputerIcon, Download04Icon, Folder01Icon, GlobalIcon, Link01Icon, Moon02Icon, Search01Icon, Settings01Icon, Sun01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { Command as CommandPrimitive, defaultFilter } from "cmdk"
import { Icon } from "@/components/ui/icon"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command"
import { usePreferences } from "@/shared/PreferencesProvider"
import { projectName, recentSessions, sessionStatus } from "./workspaceState"
import type { Project, Session } from "./workspaceState"

const clockTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hour12: true })

export function SessionTime({ timestamp, trailing = false, absolute = false }: { timestamp?: number; trailing?: boolean; absolute?: boolean }) {
  if (timestamp == null || !Number.isFinite(timestamp)) return null
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return null
  if (absolute) return <time className="session-time" dateTime={date.toISOString()} title={date.toLocaleString()}>{clockTime.format(date)}</time>

  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000))
  const age = minutes < 1 ? "Now" : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`
  return <time className="session-time" dateTime={date.toISOString()}>{age}{trailing && age !== "Now" ? " ago" : ""}</time>
}

export function SessionStatus({ session, running, dotOnly = false }: { session: Session; running: boolean; dotOnly?: boolean }) {
  const { label, tone } = sessionStatus(session, running)
  return <span className="session-status" data-tone={tone}>
    {!dotOnly && label === "Complete" ? <Icon icon={CheckmarkCircle02Icon} size={15} /> : <span className="status-dot" aria-hidden="true" />}
    <span className={dotOnly ? "sr-only" : undefined}>{label}</span>
  </span>
}

const settingsIcons = { general: Settings01Icon, agent: ArtificialIntelligence04Icon, devices: ComputerIcon,
  connections: Link01Icon, imports: Download04Icon, browser: GlobalIcon, project: Folder01Icon, usage: Analytics01Icon, updates: Download04Icon }
const themeIcons = { light: Sun01Icon, dark: Moon02Icon, system: ComputerIcon }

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

  const commands = <CommandGroup heading="Commands">
    {settingsSections.filter(section => query.trim() || section.id === "general" || section.id === "project").map(section =>
      <CommandItem key={section.id} value={section.id === "general" ? "command:Open Settings" : "command:Open " + section.title}
        className="spotlight-result" keywords={["settings", section.title]} onSelect={() => { close(); openSettings(section.id) }}>
        <span className="spotlight-icon"><Icon icon={settingsIcons[section.id]} /></span>
        <span className="spotlight-label">{section.id === "general" ? "Open Settings" : "Open " + section.title}</span>
        <span className="spotlight-detail">{section.id === "general" ? "General" : "Settings"}</span>
      </CommandItem>)}
    {query.trim() && (["light", "dark", "system"] as const).map(theme =>
      <CommandItem key={theme} value={`command:Switch to ${theme} mode`} keywords={["theme", "appearance"]} className="spotlight-result"
        onSelect={() => { update({ theme }); close() }}><span className="spotlight-icon"><Icon icon={themeIcons[theme]} /></span>Switch to {theme} mode</CommandItem>)}
  </CommandGroup>
  const chats = <CommandGroup heading="Chats" className="p-0 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-1 **:[[cmdk-group-heading]]:pb-2 **:[[cmdk-group-heading]]:font-normal">
    {recentSessions(project?.sessions ?? []).map((session) => <CommandItem key={session.id}
      value={session.id} keywords={[session.title]} className="spotlight-result"
      onSelect={() => { select(session.id); close() }}>
      <span className="spotlight-icon"><Icon icon={BubbleChatIcon} /></span>
      <span className="spotlight-label">{session.title}</span>
      {project && <span className="spotlight-detail">{projectName(project)}</span>}
      {project?.active === session.id && <span className="text-muted-foreground"><Icon icon={Tick02Icon} size={14} /><span className="sr-only">Current session</span></span>}
    </CommandItem>)}
  </CommandGroup>

  return <CommandDialog open={open} onOpenChange={open => { if (!open) setQuery(""); onOpenChange(open) }}
    title="Command palette"
    description={project ? `Find a session in ${projectName(project)} or run a command.` : "Open a Settings page or run a command."}
    className="spotlight-dialog motion-reduce:animate-none"
    overlayClassName="bg-black/60 supports-backdrop-filter:backdrop-blur-none motion-reduce:animate-none"
    onCloseAutoFocus={(event) => {
      event.preventDefault()
      restoreFocus()
    }}>
    <Command className="spotlight-surface" filter={spotlightFilter}>
      <div className="spotlight-input">
        <Icon icon={Search01Icon} size={16} className="shrink-0 text-muted-foreground" />
        <CommandPrimitive.Input data-slot="command-input" aria-label="Search commands and chats" placeholder="Search commands and chats…" value={query} onValueChange={setQuery}
          className="h-10 min-w-0 flex-1 bg-transparent outline-hidden placeholder:text-muted-foreground" />
      </div>
      <CommandList className="spotlight-results scroll-py-2 overscroll-contain">
        <CommandEmpty className="text-muted-foreground">No matching commands or chats.</CommandEmpty>
        {commands}
        {chats}
      </CommandList>
    </Command>
  </CommandDialog>
}
