import { ArrowDown01Icon, ComputerIcon, Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import type { WorkspaceComputer } from "@/shared/hosts"

export function ComputerSelector({ directory, label, selected, list, onSelect, onSettings }: {
  directory: string
  label: string
  selected?: WorkspaceComputer
  list?: (directory: string) => Promise<WorkspaceComputer[]>
  onSelect: (computer?: WorkspaceComputer) => void
  onSettings: () => void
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
  return <DropdownMenu.Root modal={false} onOpenChange={open => void refresh(open)}>
    <DropdownMenu.Trigger asChild>
      <Button variant="ghost" size="sm" className="titlebar-computer" aria-label={`Computer: ${selected?.name ?? label}`}>
        <Icon icon={ComputerIcon} /><span className="truncate">{selected?.name ?? label}</span><Icon icon={ArrowDown01Icon} size={14} />
      </Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal><DropdownMenu.Content className="workspace-menu computer-menu" data-slot="workspace-menu" align="end" sideOffset={5}>
      <DropdownMenu.Label className="px-2.5 py-1 text-xs text-muted-foreground">Computers</DropdownMenu.Label>
      <DropdownMenu.RadioGroup value={selected?.id ?? "follow"} onValueChange={id => onSelect(computers.find(c => c.id === id))}>
        <DropdownMenu.RadioItem value="follow"><span>Follow active agent</span><DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator></DropdownMenu.RadioItem>
        {computers.map(computer => <DropdownMenu.RadioItem key={computer.id} value={computer.id} disabled={pending}>
          <Icon icon={ComputerIcon} />
          <span className="computer-menu-location"><span>{computer.name}{!computer.available && " · Unavailable"}</span><small title={computer.directory}>{computer.directory || "Project not added"}</small></span>
          <DropdownMenu.ItemIndicator><Icon icon={Tick02Icon} size={14} /></DropdownMenu.ItemIndicator>
        </DropdownMenu.RadioItem>)}
      </DropdownMenu.RadioGroup>
      {pending && <p className="computer-menu-notice" role="status"><Icon icon={Loading03Icon} className="animate-spin" />Loading computers…</p>}
      {error && <p className="computer-menu-notice text-destructive" role="alert">{error}</p>}
      <DropdownMenu.Separator />
      <p className="computer-menu-notice">Follow active agent shows its working folder.</p>
      <DropdownMenu.Item onSelect={onSettings}>Manage devices…</DropdownMenu.Item>
    </DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root>
}
