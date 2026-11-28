import { DeviceIcon } from "@/components/DeviceIcon"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { AlertCircleIcon, ArrowDown01Icon, Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { localWorkspaceAccess } from "@/features/Hub"
import { DiffCounts } from "@/features/Workbench"
import { workingTreeTotals, type GitChanges } from "@/features/Workbench"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { WorkspaceRunner } from "@/shared/runner"

type CheckoutStatus = Pick<GitChanges, "branch" | "detached" | "totals">

export function ComputerSelector({ projectId, label, computerId, unavailable, selected, list, workspaceFor, canFollow, onSelect }: {
  projectId: string
  label: string
  computerId?: string
  unavailable: boolean
  selected?: Pick<WorkspaceComputer, "id" | "name">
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
            update({ branch: status.branch, detached: status.detached, totals: workingTreeTotals(status) })
          }, () => update("Branch unavailable"))
        }
      }
    } catch (error) {
      if (id === request.current) { setComputers([]); setError(error instanceof Error ? error.message : "Could not load computers") }
    } finally { if (id === request.current) setPending(false) }
  }
  const selectedLabel = selected?.name ?? label
  return <DropdownMenu.Root modal={false} onOpenChange={open => void refresh(open)}>
    <DropdownMenu.Trigger asChild>
      <Button data-workspace-picker="computer" variant="ghost" size="sm" className="h-[26px] min-w-0 max-w-[180px] flex-[0_1_auto] rounded-full ps-2 pe-1.5 text-[length:12px] text-muted-foreground focus-visible:bg-accent focus-visible:underline focus-visible:underline-offset-[3px]" aria-label={`Computer: ${selectedLabel}${unavailable ? ", unavailable" : ""}`}>
        {unavailable ? <Icon icon={AlertCircleIcon} /> : <DeviceIcon computerId={computerId} />}<span className="truncate">{selectedLabel}</span><Icon icon={ArrowDown01Icon} size={14} />
      </Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal><WorkspaceMenu variant="computer" side="top" align="start" sideOffset={5}>
      <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Computers</DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={selected?.id ?? "follow"} onValueChange={id => onSelect(computers.find(c => c.id === id))}>
        <DropdownMenu.RadioItem value="follow" disabled={!canFollow}><span>Follow active agent</span><DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator></DropdownMenu.RadioItem>
        {computers.map(computer => {
          const folders = [...new Set(computer.folders ?? (computer.directory ? [computer.directory] : []))]
          return <DropdownMenu.RadioItem key={computer.id} value={computer.id} disabled={pending || !folders.length}>
            <DeviceIcon computerId={computer.id} />
            <span className="flex min-w-0 flex-col wrap-anywhere [&>small]:truncate"><span>{computer.name}</span>
              {!folders.length ? <small>Project not added</small> : !computer.available ? <small>Unavailable</small> : folders.map(folder => {
                const status = branches[value({ ...computer, projectFolder: folder })]
                return <small key={folder} className="in-[[data-highlighted]]:text-inherit flex min-w-0 items-center gap-2">
                  {typeof status === "string" ? status : !status ? "Loading branch…" : status.branch ? <>
                    <WorkspaceBranch variant="detail" branch={status.detached ? `Detached · ${status.branch}` : status.branch} />
                    {status.totals && <span className="shrink-0"><DiffCounts {...status.totals} /></span>}
                  </> : "No Git branch"}
                </small>
              })}
            </span>
            <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
          </DropdownMenu.RadioItem>
        })}
      </DropdownMenu.RadioGroup>
      {pending && <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-[length:12px] text-muted-foreground" role="status"><Icon icon={Loading03Icon} className="animate-spin" />Loading computers…</p>}
      {error && <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-[length:12px] text-destructive" role="alert">{error}</p>}
    </WorkspaceMenu></DropdownMenu.Portal>
  </DropdownMenu.Root>
}
