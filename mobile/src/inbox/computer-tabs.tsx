import { LaptopIcon, ServerStack01Icon } from "@hugeicons/core-free-icons"
import type { Computer } from "@/hub"
import { Icon } from "@/ui/icon"
import { PillTabs } from "@/ui/pill-tabs"

export const computerIcon = (computer?: Computer) => computer?.kind === "server" ? ServerStack01Icon : LaptopIcon

export function ComputerTabs({ label, computers, all, requireAvailable, selected, onSelect }: {
  label: string
  computers: Computer[]
  /** Adds a leading All tab, whose ID is "all". */
  all?: boolean
  requireAvailable?: boolean
  selected?: string
  onSelect: (id: string) => void
}) {
  const items = computers.map(computer => ({
    id: computer.id, name: computer.available ? computer.name : `${computer.name} · Offline`, disabled: requireAvailable && !computer.available,
    icon: <Icon icon={computerIcon(computer)} size={18} color={computer.id === selected ? "foreground" : "muted"} />,
  }))
  return <PillTabs sliding label={label} selected={selected} onSelect={onSelect} items={all ? [{ id: "all", name: "All" }, ...items] : items} />
}
