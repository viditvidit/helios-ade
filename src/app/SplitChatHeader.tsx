import { ArrowExpand01Icon, ArrowLeftRightIcon, Cancel01Icon } from "@hugeicons/core-free-icons"
import { AgentIcon } from "@/components/AgentIcon"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { ProviderKind } from "@/shared/runtime"

export function SplitChatHeader({ title, agent, identity, computer, working, active, swap, maximize, close }: {
  title: string
  agent?: ProviderKind
  identity?: string
  computer?: WorkspaceComputer
  working: boolean
  active: boolean
  swap: () => void
  maximize: () => void
  close: () => void
}) {
  return <header className="flex min-h-9 shrink-0 items-center gap-2 border-b border-border/30 px-2.5 text-xs">
    {agent && <AgentIcon agent={agent} identity={identity} size={14} compact />}
    <span className={`min-w-0 flex-1 truncate font-medium transition-colors ${active ? "text-foreground" : "text-muted-foreground"}`} title={title}>{title}</span>
    {computer && <span className="flex max-w-[28%] min-w-0 items-center gap-1 text-muted-foreground" title={computer.name}>
      <DeviceIcon computerId={computer.id} size={13} className="shrink-0" />
      <span className="truncate">{computer.name}</span>
    </span>}
    {working && <span className="grid size-4 shrink-0 place-content-center" title="Working">
      <HeliosMark size={24} cubesOnly decorative loading /><span className="sr-only">Working</span>
    </span>}
    <div className="flex shrink-0 items-center gap-0.5">
      <Button variant="ghost" size="icon-xs" aria-label="Swap panes" title="Swap panes" onClick={swap}><Icon icon={ArrowLeftRightIcon} /></Button>
      <Button variant="ghost" size="icon-xs" aria-label="Maximize chat" title="Maximize chat" onClick={maximize}><Icon icon={ArrowExpand01Icon} /></Button>
      <Button variant="ghost" size="icon-xs" aria-label="Close pane" title="Close pane" onClick={close}><Icon icon={Cancel01Icon} /></Button>
    </div>
  </header>
}
