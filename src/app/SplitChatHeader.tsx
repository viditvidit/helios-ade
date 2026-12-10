import { ArrowExpand01Icon, Cancel01Icon } from "@hugeicons/core-free-icons"
import { AgentIcon } from "@/components/AgentIcon"
import { HeliosMark } from "@/components/Brand/HeliosMark"
import { DeviceIcon } from "@/components/DeviceIcon"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { ProviderKind } from "@/shared/runtime"
import { useLayoutEffect, useRef } from "react"

export function SplitChatTab({ title, agent, identity, computer, computerHint, working, active, selected, focus, maximize, close }: {
  title: string
  agent?: ProviderKind
  identity?: string
  computer?: WorkspaceComputer
  computerHint?: string
  working: boolean
  active: boolean
  selected: boolean
  focus: () => void
  maximize?: () => void
  close: () => void
}) {
  const tab = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (selected) tab.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [selected])
  const computerName = computer?.name ?? computerHint
  return <div ref={tab} className="flex h-8 min-w-32 max-w-56 flex-1 items-center rounded-xl text-muted-foreground transition-colors hover:bg-muted data-selected:bg-muted/55 data-selected:hover:bg-muted data-active:bg-accent data-active:text-foreground data-active:hover:bg-accent/80"
    data-selected={selected || undefined} data-active={active || undefined}>
    <button type="button" className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2 text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      title={computerName ? `${title} · ${computerName}` : title} aria-pressed={selected} onClick={focus}>
      {working ? <span className="grid size-3.5 shrink-0 place-content-center" role="img" aria-label="Working">
        <HeliosMark size={24} cubesOnly decorative loading />
      </span> : agent && <span className="shrink-0"><AgentIcon agent={agent} identity={identity} size={14} compact /></span>}
      <span className="min-w-0 truncate">{title}</span>
      {computer && <span className="shrink-0 text-muted-foreground" role="img" aria-label={computer.name}>
        <DeviceIcon computerId={computer.id} size={13} />
      </span>}
    </button>
    {(active || !maximize) && <div className="me-0.5 flex shrink-0 items-center">
      {maximize && <IconButton size="icon-xs" label="Maximize chat" title="Maximize chat" onClick={maximize}><Icon icon={ArrowExpand01Icon} /></IconButton>}
      <IconButton size="icon-xs" label={maximize ? "Close pane" : `Close ${title}`} title={maximize ? "Close pane" : "Close delegated chat tab"} onClick={close}><Icon icon={Cancel01Icon} /></IconButton>
    </div>}
  </div>
}
