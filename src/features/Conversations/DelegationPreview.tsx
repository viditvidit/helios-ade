import { ComputerIcon } from "@hugeicons/core-free-icons"
import { FadingText } from "@/components/FadingText"
import { Icon } from "@/components/ui/icon"
import type { DelegationView } from "@/shared/delegation"
import type { WorkspaceRunner } from "@/shared/runner"
import type { RunView } from "@/shared/runtime"

export function DelegationPreview({ task, run, models, computerName }: {
  task: DelegationView
  run?: RunView
  models: WorkspaceRunner["models"]
  computerName?: (id: string) => string | undefined
}) {
  const modelId = run?.turn.modelId ?? task.child.modelId
  const model = models?.find(entry => entry.id === modelId)?.name ?? modelId?.replace(/^[^/]+\//, "") ?? "Unknown model"
  const computer = computerName?.(task.computerId) ?? (task.computerId === "local" ? "This computer" : task.computerId)
  const message = task.prompt ?? run?.turn.prompt ?? task.child.title
  return <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap text-xs">
    <span className="max-w-[30%] shrink-0 truncate font-medium" title={model}>{model}</span>
    <span className="inline-flex min-w-0 max-w-[30%] shrink-0 items-center gap-1 text-muted-foreground" title={computer}>
      <Icon icon={ComputerIcon} size={13} className="shrink-0" /><span className="truncate">{computer}</span>
    </span>
    <FadingText className="flex-1 text-start" title={message}>{message}</FadingText>
  </span>
}
