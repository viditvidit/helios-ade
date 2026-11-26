import { useId, useRef, useState, type ReactElement } from "react"
import { Popover } from "radix-ui"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { usePreferences } from "@/shared/PreferencesProvider"
import { gitHubInboxViews, type GitHubFilter, type GitHubInboxView, type GitHubKind, type GitHubRemote } from "@/shared/github"
import { GitHubErrorMessage } from "./GitHubControls"
import type { GitHubCheckoutChoice } from "./githubInboxData"
import { localGitHubState, saveGitHubState } from "./githubClient"

type SavedFilter = { id: string; name: string; filter: GitHubFilter; project?: string; checkout?: string }
const action = "h-8 justify-start rounded-md px-2"

function FilterRow({ label, value, options, change }: { label: string; value: string; options: ReadonlyArray<readonly [string, string]>; change: (value: string) => void }) {
  const id = useId()
  return <div className="flex min-w-0 items-center justify-between gap-3 px-2 py-1">
    <label htmlFor={id} className="text-sm text-muted-foreground">{label}</label>
    <Select value={value} onValueChange={change}>
      <SelectTrigger id={id} size="sm" className="max-w-[58%] border-border/30 focus-visible:bg-muted data-open:bg-muted"><SelectValue /></SelectTrigger>
      <SelectContent align="end" className="max-w-(--radix-select-content-available-width) border border-border/30 ring-0">{options.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
    </Select>
  </div>
}

export function GitHubInboxSettings({ children, kind, filter, project, choices, apply, openSettings, createRemote }: {
  children: ReactElement; kind: GitHubKind; filter: GitHubFilter; project: string; choices: GitHubCheckoutChoice[]
  apply: (filter: GitHubFilter, project?: string) => void; openSettings: () => void
  createRemote?: { value?: string; options: GitHubRemote[]; set: (value: string) => void }
}) {
  const { preferences, update } = usePreferences()
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<"right" | "bottom">("right")
  const anchor = useRef<HTMLDivElement>(null)
  const storage = `helios.github.filters.${kind}`
  const [saved, setSaved] = useState(() => localGitHubState<SavedFilter[]>(storage,
    [...new Set(choices.map(choice => choice.projectId))].flatMap(id =>
      (localGitHubState<Partial<Record<GitHubKind, SavedFilter[]>>>(`helios.github.views.${id}`, {})[kind] ?? []).map(view => ({ ...view, project: id })))))
  const [selected, select] = useState("")
  const [name, setName] = useState("")
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState("")
  function save(next: SavedFilter[]) {
    try { saveGitHubState(storage, next); setSaved(next); setError(""); return true }
    catch { setError("Could not save filters on this desktop."); return false }
  }

  return <Popover.Root open={open} onOpenChange={next => {
    if (next && anchor.current) {
      setSide(window.innerWidth - anchor.current.getBoundingClientRect().right >= 344 ? "right" : "bottom")
    }
    setOpen(next)
  }}>
    <Popover.Trigger asChild>{children}</Popover.Trigger>
    <Popover.Anchor ref={anchor} className="pointer-events-none absolute end-0 top-3 h-8 w-px" />
    <Popover.Portal><Popover.Content side={side} align={side === "right" ? "start" : "end"} sideOffset={8} collisionPadding={12} aria-label="Inbox settings"
      onOpenAutoFocus={event => event.preventDefault()}
      className="z-50 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border/30 bg-popover p-2 text-popover-foreground shadow-lg">
      <h2 className="px-2 pt-1 pb-2 text-sm font-semibold">Inbox settings</h2>
      <div className="divide-y divide-border/30">
        <div className="pb-1">
          <FilterRow label="Projects" value={project || "all"} options={[["all", "All projects"], ...new Map(choices.map(choice => [choice.projectId, choice.project]))]}
            change={value => apply(filter, value === "all" ? "" : value)} />
          {createRemote?.value && <FilterRow label="PR repository" value={createRemote.value} options={createRemote.options.map(remote => [remote.name, remote.repo])} change={createRemote.set} />}
          {kind === "pull" && <FilterRow label="View" value={preferences.pullRequestView} options={gitHubInboxViews.map(view => [view.value, view.label])}
            change={pullRequestView => update({ pullRequestView: pullRequestView as GitHubInboxView })} />}
        </div>
        <div className="py-1">
          <FilterRow label="State" value={filter.state} options={[["open", "Open"], ["closed", "Closed or merged"], ["all", "All states"]]} change={state => apply({ ...filter, state: state as GitHubFilter["state"] })} />
          <FilterRow label="Involvement" value={filter.involvement} options={[["all", "Everyone"], ["mine", "Opened by me"],
            kind === "pull" ? ["reviewing", "Needs my review"] : ["assigned", "Assigned to me"]]} change={involvement => apply({ ...filter, involvement: involvement as GitHubFilter["involvement"] })} />
          <FilterRow label="Sort" value={filter.sort} options={[["updated", "Recently updated"], ["created", "Recently created"]]} change={sort => apply({ ...filter, sort: sort as GitHubFilter["sort"] })} />
        </div>
        <div className="pt-1">
          {!!saved.length && <FilterRow label="Saved filters" value={selected || "current"} options={[["current", "Current filters"], ...saved.map(view => [view.id, view.name] as const)]}
            change={id => {
              const view = saved.find(view => view.id === id)
              select(view?.id ?? ""); setName(view?.name ?? "")
              if (view) apply(view.filter, view.project ?? "")
            }} />}
          {editing ? <form className="flex items-center gap-2 px-2 py-1" onSubmit={event => {
            event.preventDefault()
            if (!name.trim()) return
            const view = { id: selected || crypto.randomUUID(), name: name.trim(), filter, project }
            if (save([...saved.filter(existing => existing.id !== view.id), view])) { select(view.id); setEditing(false) }
          }}>
            <Input value={name} onChange={event => setName(event.target.value)} aria-label="Filter name" placeholder="Filter name" className="h-7 border-border/30" maxLength={80} />
            <Button type="submit" size="xs" disabled={!name.trim()}>Save</Button>
          </form> : <div className="flex items-center gap-1">
            <Button size="xs" variant="ghost" className={`flex-1 ${action}`} onClick={() => setEditing(true)}>{selected ? "Update saved filter" : "Save current filters"}</Button>
            {selected && <Button size="xs" variant="ghost" className={action} onClick={() => { if (save(saved.filter(view => view.id !== selected))) { select(""); setName("") } }}>Delete</Button>}
          </div>}
          {error && <div className="px-2 py-1"><GitHubErrorMessage>{error}</GitHubErrorMessage></div>}
        </div>
        <div className="pt-1"><Button size="xs" variant="ghost" className={`w-full ${action}`} onClick={() => { setOpen(false); openSettings() }}>Open Git settings</Button></div>
      </div>
    </Popover.Content></Popover.Portal>
  </Popover.Root>
}
