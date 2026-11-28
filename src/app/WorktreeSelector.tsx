import { ArrowDown01Icon, Folder01Icon, GitForkIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { WorkspaceMenu } from "@/components/WorkspaceMenu"
import type { ChatWorktreeView } from "@/shared/runtime"

const triggerClass = "h-[26px] min-w-0 max-w-[160px] flex-[0_1_auto] rounded-full ps-2 pe-1.5 text-[length:12px] text-muted-foreground focus-visible:bg-accent focus-visible:underline focus-visible:underline-offset-[3px]"

/** Chooses Local or New worktree before a chat's first message, then shows the recorded choice. */
export function WorktreeSelector({ editable, worktree, chosen, onChange }: {
  editable: boolean
  worktree?: ChatWorktreeView
  chosen: boolean
  onChange: (worktree: boolean) => void
}) {
  if (!editable) {
    if (!worktree && !chosen) return null
    const title = worktree?.state === "ready" ? `Worktree · ${worktree.branch} · ${worktree.directory}`
      : worktree?.error ?? "This chat’s worktree is being created"
    return <span className="inline-flex h-[26px] min-w-0 items-center gap-1.5 px-2 text-[12px] text-muted-foreground" title={title}>
      <Icon icon={GitForkIcon} size={14} /><span className="truncate">Worktree</span>
    </span>
  }
  const label = chosen ? "New worktree" : "Local"
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <Button data-workspace-picker="worktree" variant="ghost" size="sm" className={triggerClass} aria-label={`Checkout: ${label}`}>
        <Icon icon={chosen ? GitForkIcon : Folder01Icon} size={14} /><span className="truncate">{label}</span><Icon icon={ArrowDown01Icon} size={14} />
      </Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal><WorkspaceMenu variant="computer" side="top" align="start" sideOffset={5}>
      <DropdownMenu.RadioGroup value={chosen ? "worktree" : "local"} onValueChange={value => onChange(value === "worktree")}>
        <DropdownMenu.RadioItem value="local">
          <Icon icon={Folder01Icon} size={14} />
          <span className="flex min-w-0 flex-col"><span>Local</span><small className="in-[[data-highlighted]]:text-inherit text-muted-foreground">Work in the selected folder</small></span>
          <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
        </DropdownMenu.RadioItem>
        <DropdownMenu.RadioItem value="worktree">
          <Icon icon={GitForkIcon} size={14} />
          <span className="flex min-w-0 flex-col"><span>New worktree</span><small className="in-[[data-highlighted]]:text-inherit text-muted-foreground">New branch from the current commit. Uncommitted changes stay in the folder.</small></span>
          <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
        </DropdownMenu.RadioItem>
      </DropdownMenu.RadioGroup>
    </WorkspaceMenu></DropdownMenu.Portal>
  </DropdownMenu.Root>
}
