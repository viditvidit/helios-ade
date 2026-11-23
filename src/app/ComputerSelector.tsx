import { ArrowDown01Icon, ComputerIcon, Folder01Icon, Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useRef, useState } from "react"
import { projectName } from "@/features/Sessions"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import type { WorkspaceComputer } from "@/shared/hosts"

export function ComputerSelector({ directory, label, selected, list, onSelect }: {
  directory: string
  label: string
  selected?: WorkspaceComputer
  list?: (directory: string) => Promise<WorkspaceComputer[]>
  onSelect: (computer?: WorkspaceComputer) => void
}) {
  const [computers, setComputers] = useState<WorkspaceComputer[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const request = useRef(0)
  async function refresh(open: boolean) {
    const id = ++request.current
    if (!open) return
    setPending(true); setError("")
    try {
      const rows = await list?.(directory) ?? [{ id: "local", name: "This computer", directory, kind: "local" as const, available: true }]
      if (id === request.current) setComputers(rows)
    } catch (error) {
      if (id === request.current) { setComputers([]); setError(error instanceof Error ? error.message : "Could not load computers") }
    } finally { if (id === request.current) setPending(false) }
  }
  const groups = computers.map(computer => {
    const folders = [...new Set(computer.folders ?? (computer.directory ? [computer.directory] : []))]
    return { computer, options: folders.length ? folders.map(folder => ({
      ...computer, directory: folder, projectDirectory: directory,
      projectFolder: computer.id === "local" && folder === directory ? undefined : folder,
    })) : [computer] }
  })
  const options = groups.flatMap(group => group.options)
  const value = (computer: WorkspaceComputer) => JSON.stringify([computer.id, computer.projectFolder])
  const selectedLabel = selected?.name ?? label
  return <DropdownMenu.Root modal={false} onOpenChange={open => void refresh(open)}>
    <DropdownMenu.Trigger asChild>
      <Button variant="ghost" size="sm" className="titlebar-computer" aria-label={`Computer and folder: ${selectedLabel}${selected?.directory ? " · " + selected.directory : ""}`}>
        <Icon icon={ComputerIcon} /><span className="truncate">{selectedLabel}{selected?.directory && (selected.projectFolder || (selected.folders?.length ?? 0) > 1) ? " · " + projectName(selected.directory) : ""}</span><Icon icon={ArrowDown01Icon} size={14} />
      </Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal><DropdownMenu.Content className="workspace-menu computer-menu" data-slot="workspace-menu" align="end" sideOffset={5}>
      <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Computers and folders</DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={selected ? value(selected) : "follow"} onValueChange={id => onSelect(options.find(c => value(c) === id))}>
        <DropdownMenu.RadioItem value="follow"><span>Follow active agent</span><DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator></DropdownMenu.RadioItem>
        {groups.map(({ computer, options }) => <DropdownMenu.Group key={computer.id}>
          {options.length > 1 && <DropdownMenu.Label className="computer-menu-notice"><Icon icon={ComputerIcon} />{computer.name}{!computer.available && " · Unavailable"}</DropdownMenu.Label>}
          {options.map(option => <DropdownMenu.RadioItem key={value(option)} value={value(option)} disabled={pending}>
            <Icon icon={options.length > 1 ? Folder01Icon : ComputerIcon} />
            <span className="computer-menu-location"><span>{options.length > 1 ? projectName(option.directory) : computer.name + (computer.available ? "" : " · Unavailable")}</span><small title={option.directory}>{option.directory || "Project not added"}</small></span>
            <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
          </DropdownMenu.RadioItem>)}
        </DropdownMenu.Group>)}
      </DropdownMenu.RadioGroup>
      {pending && <p className="computer-menu-notice" role="status"><Icon icon={Loading03Icon} className="animate-spin" />Loading computers…</p>}
      {error && <p className="computer-menu-notice text-destructive" role="alert">{error}</p>}
      <DropdownMenu.Separator />
      <p className="computer-menu-notice">Follow active agent shows its working folder.</p>
    </DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root>
}
