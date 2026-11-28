import { AiChat02Icon, CheckListIcon, HelpCircleIcon, SecurityCheckIcon, Settings02Icon, Shield01Icon, SquareLock01Icon, SquareUnlock01Icon, Task01Icon, Wrench01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { SelectTrigger } from "@/components/ui/select"
import type { ChatPermission } from "@/shared/runner"

export const permissions = {
  "workspace-auto": { label: "Workspace auto", icon: Shield01Icon },
  ask: { label: "Ask", icon: HelpCircleIcon },
  "auto-review": { label: "Auto-review", icon: SecurityCheckIcon },
  auto: { label: "Auto (sandboxed)", icon: SquareLock01Icon },
  full: { label: "Full access", icon: SquareUnlock01Icon },
} satisfies Record<ChatPermission, { label: string; icon: typeof Shield01Icon }>

const modeIcons: Record<string, typeof Wrench01Icon> = {
  build: Wrench01Icon, plan: CheckListIcon, agent: AiChat02Icon, ask: HelpCircleIcon,
  auto: SecurityCheckIcon, acceptEdits: Task01Icon, bypassPermissions: SquareUnlock01Icon,
}

export function ComposerSelectTrigger({ name, value, label, permission, description }: {
  name: string; value?: string; label?: string; permission?: ChatPermission; description?: string
}) {
  const setting = permission ? permissions[permission] : undefined
  const text = setting?.label ?? label ?? name
  const title = text === name ? name : `${name} · ${text}`
  return <SelectTrigger data-workspace-picker={permission ? "permissions" : undefined} size="sm" aria-label={title} title={title} aria-description={description}
    className="shrink-0 gap-1 rounded-full border-transparent bg-transparent font-normal hover:enabled:bg-secondary data-[state=open]:enabled:bg-secondary disabled:bg-transparent disabled:text-muted-foreground [&>svg:last-child]:size-3">
    <Icon icon={setting?.icon ?? modeIcons[value ?? ""] ?? Settings02Icon} className="size-3.5 @min-[42rem]/composer:hidden" />
    <span className="hidden max-w-40 truncate @min-[42rem]/composer:inline">{text}</span>
  </SelectTrigger>
}
