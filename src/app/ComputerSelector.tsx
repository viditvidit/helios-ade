import { DeviceIcon } from "@/components/DeviceIcon"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import { AlertCircleIcon, ArrowDown01Icon, ComputerPhoneSyncIcon, Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { Fragment, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { WorkspaceBranch } from "@/components/WorkspaceBranch"
import { localWorkspaceAccess } from "@/features/Hub"
import { projectName } from "@/features/Sessions"
import { DiffCounts, workingTreeTotals, type GitChanges, type WorkingTree } from "@/features/Workbench"
import { isGitAuthError, type WorkspaceComputer } from "@/shared/hosts"
import type { WorkspaceRunner } from "@/shared/runner"
import { ComputerReadinessActions, type ReadinessSettings } from "./ComputerReadiness"
import { DeviceWarnings } from "@/features/Hub/Devices/DeviceWarnings"

type CheckoutStatus = Pick<GitChanges, "repository" | "branch" | "detached" | "upstream" | "ahead" | "behind" | "total_files" | "totals">

function upstreamLabel(status: CheckoutStatus) {
  if (!status.upstream) return undefined
  const ahead = status.ahead ?? 0
  const behind = status.behind ?? 0
  if (ahead > 0 && behind > 0) return `${ahead.toLocaleString()} ${ahead === 1 ? "commit" : "commits"} ahead, ${behind.toLocaleString()} behind vs ${status.upstream}`
  if (ahead > 0) return `${ahead.toLocaleString()} ${ahead === 1 ? "commit" : "commits"} ahead vs ${status.upstream}`
  if (behind > 0) return `${behind.toLocaleString()} ${behind === 1 ? "commit" : "commits"} behind vs ${status.upstream}`
  return undefined
}

export function ComputerSelector({ projectId, label, computerId, unavailable, selected, list, workspaceFor, canFollow, onSelect, onSetup, onContinue, modelId, trees, onSettings, onCheck }: {
  modelId?: string
  trees: readonly WorkingTree[]
  onSettings: ReadinessSettings
  onCheck?: (id: string) => Promise<void>
  projectId: string
  label: string
  computerId?: string
  unavailable: boolean
  selected?: Pick<WorkspaceComputer, "id" | "name">
  canFollow: boolean
  list?: (projectId: string) => Promise<WorkspaceComputer[]>
  workspaceFor?: WorkspaceRunner["workspaceFor"]
  onSelect: (computer?: WorkspaceComputer) => void
  onSetup?: (hostId: string, trigger: HTMLElement) => void
  /** Moves the chat and its code to another computer. */
  onContinue?: (trigger: HTMLElement) => void
}) {
  const [computers, setComputers] = useState<WorkspaceComputer[]>([])
  const [checking, setChecking] = useState<string>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const [branches, setBranches] = useState<Record<string, CheckoutStatus | string>>({})
  const request = useRef(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const value = (computer: WorkspaceComputer) => JSON.stringify([computer.id, computer.projectFolder])
  async function refresh(open: boolean) {
    const id = ++request.current
    if (!open) return
    setPending(true); setError(""); setBranches({})
    try {
      const rows = await list?.(projectId) ?? []
      if (id !== request.current) return
      setComputers(rows)
      for (const computer of rows) {
        if (!(computer.filesAvailable ?? computer.available)) continue
        for (const directory of computer.folders ?? (computer.directory ? [computer.directory] : [])) {
          const target = { ...computer, directory, projectFolder: directory }
          const access = computer.kind === "local" ? localWorkspaceAccess : workspaceFor?.("", undefined, undefined, target)
          const update = (status: CheckoutStatus | string) => {
            if (id === request.current) setBranches(previous => ({ ...previous, [value(target)]: status }))
          }
          if (!access) update("Branch unavailable")
          else void access.invoke<GitChanges>("project_changes", { directory, includeUpstream: true }).then(status => {
            update({
              repository: status.repository,
              branch: status.branch,
              detached: status.detached,
              upstream: status.upstream,
              ahead: status.ahead,
              behind: status.behind,
              total_files: status.total_files,
              totals: workingTreeTotals(status),
            })
          }, () => update("Branch unavailable"))
        }
      }
    } catch (error) {
      if (id === request.current) { setComputers([]); setError(error instanceof Error ? error.message : "Could not load computers") }
    } finally { if (id === request.current) setPending(false) }
  }
  async function checkConnection(id: string) {
    if (checking) return
    const current = request.current
    setChecking(id)
    try {
      await onCheck?.(id)
      if (request.current === current) await refresh(true)
    } catch (cause) {
      if (request.current === current) setError(cause instanceof Error ? cause.message : String(cause))
    } finally { setChecking(undefined) }
  }
  const selectedLabel = selected?.name ?? label
  return <span className="inline-flex min-w-0 items-center gap-1">
  <DropdownMenu.Root modal={false} onOpenChange={open => void refresh(open)}>
    <DropdownMenu.Trigger asChild>
      <Button ref={trigger} data-workspace-picker="computer" variant="ghost" size="sm" className="h-[26px] min-w-0 max-w-[180px] flex-[0_1_auto] rounded-full ps-2 pe-1.5 text-[length:12px] text-muted-foreground focus-visible:bg-accent focus-visible:underline focus-visible:underline-offset-[3px]" aria-label={`Computer: ${selectedLabel}${unavailable ? ", unavailable" : ""}`}>
        {unavailable ? <Icon icon={AlertCircleIcon} /> : <DeviceIcon computerId={computerId} />}<span className="truncate">{selectedLabel}</span><Icon icon={ArrowDown01Icon} size={14} />
      </Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal><WorkspaceMenu variant="computer" side="top" align="start" sideOffset={5}>
      <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Computers</DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={selected?.id ?? "follow"} onValueChange={id => onSelect(computers.find(c => c.id === id))}>
        <DropdownMenu.RadioItem value="follow" disabled={!canFollow}><span>Follow active agent</span><DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator></DropdownMenu.RadioItem>
        {computers.map(computer => {
          const folders = [...new Set(computer.folders ?? (computer.directory ? [computer.directory] : []))]
          const gitError = trees.find(tree => tree.root.computerId === computer.id && isGitAuthError(tree.actionError))?.actionError
          return <Fragment key={computer.id}>
            {!folders.length && computer.available && onSetup ? <DropdownMenu.Item disabled={pending} aria-haspopup="dialog" onSelect={() => {
              const button = trigger.current
              if (button) requestAnimationFrame(() => onSetup(computer.id, button))
            }}>
              <DeviceIcon computerId={computer.id} />
              <span className="flex min-w-0 flex-1 flex-col wrap-anywhere"><span>{computer.name}</span>
                <small className="truncate text-muted-foreground in-[[data-highlighted]]:text-inherit">Project not added</small>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground in-[[data-highlighted]]:text-inherit">{computer.kind === "local" ? "Add" : "Set up"}</span>
            </DropdownMenu.Item>
            : <DropdownMenu.RadioItem value={computer.id} disabled={pending || !folders.length}>
              <DeviceIcon computerId={computer.id} />
              <span className="flex min-w-0 flex-col wrap-anywhere"><span>{computer.name}</span>
                {!computer.available && <small className="truncate">{computer.filesAvailable ? "Runtime unavailable · SSH files only" : "Unavailable"}</small>}
                {!folders.length ? <small className="truncate">Project not added</small> : (computer.filesAvailable ?? computer.available) && folders.map(folder => {
                  const status = branches[value({ ...computer, projectFolder: folder })]
                  const git = typeof status !== "string" && status?.repository ? status : undefined
                  const divergence = git && upstreamLabel(git)
                  return <small key={folder} className="in-[[data-highlighted]]:text-inherit flex min-w-0 flex-col gap-0.5 py-0.5">
                    <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-2">
                      <span className="min-w-0 truncate text-foreground/80 in-[[data-highlighted]]:text-inherit" title={folder}>{projectName(folder)}</span>
                      {git && git.total_files > 0 && <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                        <span>{git.total_files.toLocaleString()} {git.total_files === 1 ? "changed file" : "changed files"}</span>
                        {git.totals && <DiffCounts {...git.totals} compact />}
                      </span>}
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-2">
                      {typeof status === "string" ? <span className="truncate">{status}</span>
                        : !status ? <span className="truncate">Loading branch…</span>
                        : !status.repository ? <span className="truncate">Not a Git repository</span>
                        : status.detached ? <WorkspaceBranch variant="detail" branch="Detached HEAD" />
                        : status.branch ? <WorkspaceBranch variant="detail" branch={status.branch} />
                        : <span className="truncate">No Git branch</span>}
                    </span>
                    {divergence && <span className="min-w-0 truncate tabular-nums" title={`${divergence} (last fetched)`}>{divergence}</span>}
                  </small>
                })}
              </span>
              <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>}
            {!pending && computer.kind === "device" && <DeviceWarnings hostId={computer.id} computerName={computer.name} layout="menu" />}
            {!pending && <ComputerReadinessActions computer={computer} modelId={modelId} gitError={computer.kind === "device" ? gitError : undefined}
              checking={checking === computer.id} onCheck={onCheck && (() => void checkConnection(computer.id))} onSettings={onSettings} />}
          </Fragment>
        })}
      </DropdownMenu.RadioGroup>
      {onContinue && <DropdownMenu.Item aria-haspopup="dialog" onSelect={() => {
        const button = trigger.current
        if (button) requestAnimationFrame(() => onContinue(button))
      }}>
        <Icon icon={ComputerPhoneSyncIcon} />
        <span className="flex min-w-0 flex-col wrap-anywhere"><span>Continue on…</span>
          <small className="text-muted-foreground in-[[data-highlighted]]:text-inherit">Move this chat and its code to another computer</small>
        </span>
      </DropdownMenu.Item>}
      {pending && <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-[length:12px] text-muted-foreground" role="status"><Icon icon={Loading03Icon} className="animate-spin" />Loading computers…</p>}
      {error && <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-[length:12px] text-destructive" role="alert">{error}</p>}
    </WorkspaceMenu></DropdownMenu.Portal>
  </DropdownMenu.Root>
  {computerId && computerId !== "local" && <DeviceWarnings hostId={computerId} computerName={selectedLabel} layout="inline" />}
  </span>
}
