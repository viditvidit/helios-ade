import { DropdownMenu } from "radix-ui"
import { accountDevice } from "@/shared/devices"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { SettingsSection } from "@/features/Settings"

export type ReadinessSettings = (section: Extract<SettingsSection, "devices" | "updates" | "agent">, hostId: string) => void

export function ComputerReadiness({ computer, modelId, directory }: {
  computer: WorkspaceComputer
  modelId?: string
  directory?: string
}) {
  const accounts = computer.readiness?.accounts
  const selected = accounts?.find(account => account.id === modelId?.split("/")[0])
  const label = selected?.label ?? (accounts?.length === 1 ? accounts[0].label : accounts?.length ? `${accounts.length} accounts available` : undefined)
  return <>
    {computer.available && label && <small className="truncate text-muted-foreground in-[[data-highlighted]]:text-inherit" title={accounts?.map(account => account.label).join("\n")}>{label}</small>}
    {directory && <small className="truncate text-muted-foreground in-[[data-highlighted]]:text-inherit" title={directory}>{directory}</small>}
  </>
}

export function ComputerReadinessActions({ computer, modelId, gitError, checking, onCheck, onSettings }: {
  computer: WorkspaceComputer
  modelId?: string
  gitError?: string
  checking: boolean
  onCheck?: () => void
  onSettings: ReadinessSettings
}) {
  const info = computer.readiness
  if (!info) return null
  const accountId = modelId?.split("/")[0]
  const selectedHere = accountId && (accountDevice(accountId)?.hostId ?? "local") === computer.id
  const needsAgent = info.accounts && (!info.accounts.length || (selectedHere && !info.accounts.some(account => account.id === accountId)))
  const remedy = (section: Parameters<ReadinessSettings>[0], label: string, detail?: string) =>
    <DropdownMenu.Item className="text-xs text-muted-foreground" title={detail} aria-label={`${computer.name} · ${label}`}
      onSelect={() => onSettings(section, computer.id)}>{label}</DropdownMenu.Item>

  return <>
    {!computer.available && onCheck && <DropdownMenu.Item className="text-xs" title={info.error} aria-label={`Check connection to ${computer.name}`}
      disabled={checking} onSelect={event => { event.preventDefault(); onCheck() }}>
      {checking ? "Checking connection…" : "Check connection"}
    </DropdownMenu.Item>}
    {info.runtimeUpdate === "newer" ? remedy("updates", "Newer device runtime · Review updates")
      : !computer.available ? info.canRecoverRuntime && computer.filesAvailable
        ? remedy("updates", "Runtime unavailable · Recover runtime", info.error)
        : remedy("devices", "Manage connection", info.error)
      : info.runtimeUpdate === "available" && remedy("updates", "Update runtime")}
    {computer.available && needsAgent && remedy("agent", "Agent unavailable · Open Agents")}
    {gitError && remedy("devices", "Git authentication failed · Git sign-in", gitError)}
  </>
}
