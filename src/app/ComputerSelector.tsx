import { ArrowDown01Icon, ComputerIcon, Folder01Icon, Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useRef, useState } from "react"
import { projectName } from "@/features/Sessions"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { localWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { DiffCounts } from "@/features/Workbench/Changes"
import type { GitChanges } from "@/features/Workbench/projectGit"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { WorkspaceRunner } from "@/shared/runner"

type CheckoutStatus = Pick<GitChanges, "branch" | "detached" | "totals">

export function ComputerSelector({ projectId, label, selected, list, workspaceFor, canFollow, onSelect }: {
  projectId: string
  label: string
  selected?: WorkspaceComputer
  canFollow: boolean
  list?: (projectId: string) => Promise<WorkspaceComputer[]>
  workspaceFor?: WorkspaceRunner["workspaceFor"]
  onSelect: (computer?: WorkspaceComputer) => void
}) {
  const [computers, setComputers] = useState<WorkspaceComputer[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const [branches, setBranches] = useState<Record<string, CheckoutStatus | string>>({})
  const request = useRef(0)
  const value = (computer: WorkspaceComputer) => JSON.stringify([computer.id, computer.projectFolder])
  async function refresh(open: boolean) {
    if (!open) return
    const id = ++request.current
    setPending(true); setError("")
    try {
      const rows = await list?.(projectId) ?? []
      if (id !== request.current) return
      setComputers(rows)
      for (const computer of rows) {
        if (!computer.available) continue
        for (const directory of computer.folders ?? (computer.directory ? [computer.directory] : [])) {
          const target = { ...computer, directory, projectFolder: directory }
          const access = computer.kind === "local" ? localWorkspaceAccess : workspaceFor?.("", undefined, undefined, target)
          const update = (status: CheckoutStatus | string) => {
            if (id === request.current) setBranches(previous => ({ ...previous, [value(target)]: status }))
          }
          if (!access) update("Branch unavailable")
          else void access.invoke<GitChanges>("project_changes", { directory }).then(status => {
            const untracked = status.entries.reduce((lines, entry) =>
              lines + (entry.index === "?" ? entry.unstaged_counts?.additions ?? 0 : 0), 0)
            const totals = status.totals && { additions: (status.totals.additions ?? 0) + untracked, deletions: status.totals.deletions }
            update({ branch: status.branch, detached: status.detached, totals })
          }, () => update("Branch unavailable"))
        }
      }
    } catch (error) {
      if (id === request.current) { setComputers([]); setError(error instanceof Error ? error.message : "Could not load computers") }
    } finally { if (id === request.current) setPending(false) }
  }
  const groups = computers.map(computer => {
    const folders = [...new Set(computer.folders ?? (computer.directory ? [computer.directory] : []))]
    return { computer, options: folders.length ? folders.map(folder => ({
      ...computer, directory: folder, projectFolder: folder,
    })) : [computer] }
  })
  const options = groups.flatMap(group => group.options)
  const selectedLabel = selected?.name ?? label
  return <DropdownMenu.Root modal={false} onOpenChange={open => void refresh(open)}>
    <DropdownMenu.Trigger asChild>
      <Button variant="ghost" size="sm" className="titlebar-computer" aria-label={`Computer and folder: ${selectedLabel}${selected?.available === false ? " · Unavailable" : ""}${selected?.directory ? " · " + selected.directory : ""}`}>
        <Icon icon={ComputerIcon} /><span className="truncate">{selectedLabel}{selected?.available === false && " · Unavailable"}{selected?.directory && (selected.kind !== "local" || (selected.folders?.length ?? 0) > 1) ? " · " + projectName(selected.directory) : ""}</span><Icon icon={ArrowDown01Icon} size={14} />
      </Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal><DropdownMenu.Content className="workspace-menu computer-menu" data-slot="workspace-menu" align="end" sideOffset={5}>
      <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Computers and folders</DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={selected ? value(selected) : "follow"} onValueChange={id => onSelect(options.find(c => value(c) === id))}>
        <DropdownMenu.RadioItem value="follow" disabled={!canFollow}><span>Follow active agent</span><DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator></DropdownMenu.RadioItem>
        {groups.map(({ computer, options }) => <DropdownMenu.Group key={computer.id}>
          {options.length > 1 && <DropdownMenu.Label className="computer-menu-notice"><Icon icon={ComputerIcon} />{computer.name}{!computer.available && " · Unavailable"}</DropdownMenu.Label>}
          {options.map(option => {
            const status = branches[value(option)]
            return <DropdownMenu.RadioItem key={value(option)} value={value(option)} disabled={pending || !option.directory} title={option.directory}>
            <Icon icon={options.length > 1 ? Folder01Icon : ComputerIcon} />
            <span className="computer-menu-location"><span>{options.length > 1 ? projectName(option.directory) : computer.name}</span>
              <small>{!option.directory ? "Project not added" : !computer.available ? "Unavailable" :
                typeof status === "string" ? status : !status ? "Loading branch…" :
                status.branch ? <span className="flex min-w-0 items-center gap-2">
                  <WorkspaceBranch branch={status.detached ? `Detached · ${status.branch}` : status.branch} />
                  {status.totals && <span className="shrink-0"><DiffCounts {...status.totals} compact /></span>}
                </span> : "No Git branch"}</small>
            </span>
            <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>
          })}
        </DropdownMenu.Group>)}
      </DropdownMenu.RadioGroup>
      {pending && <p className="computer-menu-notice" role="status"><Icon icon={Loading03Icon} className="animate-spin" />Loading computers…</p>}
      {error && <p className="computer-menu-notice text-destructive" role="alert">{error}</p>}
      <DropdownMenu.Separator />
      <p className="computer-menu-notice">Follow active agent shows its working folder.</p>
    </DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root>
}
