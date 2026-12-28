import { DropdownMenu } from "radix-ui"
import { accountDevice } from "@/shared/devices"
import type { WorkspaceComputer } from "@/shared/hosts"
import type { SettingsSection } from "@/features/Settings"

export type ReadinessSettings = (section: Extract<SettingsSection, "devices" | "updates" | "agent">, hostId: string) => void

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
  const needsAgent = info.accountIds && (!info.accountIds.length || (selectedHere && !info.accountIds.includes(accountId)))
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
        ? remedy("updates", "Recover runtime", info.error)
        : remedy("devices", "Manage connection", info.error)
      : info.runtimeUpdate === "available" && remedy("updates", "Update runtime")}
    {computer.available && needsAgent && remedy("agent", "Agent unavailable · Open Agents")}
    {gitError && remedy("devices", "Git authentication failed · Git sign-in", gitError)}
  </>
}
