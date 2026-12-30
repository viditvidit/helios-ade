import {
  ComputerIcon,
  PlayIcon,
  RefreshIcon,
  SmartPhone01Icon,
} from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Spinner } from "@/components/ui/spinner"
import type {
  PlatformCapability,
  SimulatorDevice,
  SimulatorDeviceState,
  SimulatorHostCapabilities,
} from "@/shared/simulator"

function stateBadge(state: SimulatorDeviceState): { label: string; variant: "success" | "waiting" | "neutral" } {
  if (state === "booted") return { label: "Booted", variant: "success" }
  if (state === "booting") return { label: "Booting", variant: "waiting" }
  if (state === "shutting-down") return { label: "Shutting down", variant: "waiting" }
  if (state === "shutdown") return { label: "Shutdown", variant: "neutral" }
  return { label: "Unknown", variant: "neutral" }
}

function sortDevices(devices: SimulatorDevice[]) {
  return [...devices].sort((a, b) => {
    const aBooted = a.state === "booted" ? 0 : 1
    const bBooted = b.state === "booted" ? 0 : 1
    if (aBooted !== bBooted) return aBooted - bBooted
    if (a.platform !== b.platform) return a.platform.localeCompare(b.platform)
    return a.name.localeCompare(b.name)
  })
}

function PlatformUnavailable({ label, capability }: { label: string; capability: PlatformCapability }) {
  if (capability.available) return null
  return (
    <p className="text-[12px]/[17px] text-muted-foreground">
      <span className="font-medium text-foreground/80">{label}:</span> {capability.reason ?? "Unavailable"}
      {capability.details?.length ? ` (${capability.details.join(" · ")})` : ""}
    </p>
  )
}

export function SimulatorDevicePicker({
  hosts,
  loading,
  error,
  enablingHostId,
  bootingDeviceKey,
  onRefresh,
  onEnableHost,
  onSelectDevice,
  onOpenUpdates,
  hasClient,
}: {
  hosts: SimulatorHostCapabilities[]
  loading: boolean
  error?: string
  enablingHostId?: string
  bootingDeviceKey?: string
  onRefresh: () => void
  onEnableHost: (computerId: string) => void
  onSelectDevice: (device: SimulatorDevice) => void
  onOpenUpdates?: () => void
  hasClient: boolean
}) {
  const hasToolUpdate = Boolean(onOpenUpdates && hosts.some(host => host.tools.deviceHub.updateAvailable || host.tools.agentDevice.updateAvailable))

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto bg-background">
      <div className="flex items-center justify-between gap-2 border-b border-border/30 bg-(--settings-surface) px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon icon={SmartPhone01Icon} size={15} className="shrink-0 text-muted-foreground" />
          <h2 className="truncate text-[13px] font-medium">Simulators</h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {hasToolUpdate && (
            <Button type="button" variant="ghost" size="xs" onClick={onOpenUpdates}>
              Updates available
            </Button>
          )}
          <IconButton
            size="icon-xs"
            label="Refresh simulators"
            title="Refresh simulators"
            disabled={!hasClient || loading}
            onClick={onRefresh}
          >
            <Icon icon={RefreshIcon} size={14} className={cn(loading && "animate-spin motion-reduce:animate-none")} />
          </IconButton>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-3">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!hasClient ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Simulators unavailable</EmptyTitle>
              <EmptyDescription>Connect to the hub to browse iOS and Android simulators.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : hosts.length === 0 ? (
          <Empty>
            <EmptyHeader>
              {loading && <Spinner className="mb-1 text-muted-foreground" />}
              <EmptyTitle>{loading ? "Loading simulators…" : "No simulator hosts found"}</EmptyTitle>
              {!loading && <EmptyDescription>Enable simulators on this computer or a connected device to get started.</EmptyDescription>}
            </EmptyHeader>
          </Empty>
        ) : (
          hosts.map(host => {
            const devices = sortDevices(host.devices)
            const enabling = enablingHostId === host.computerId
            return (
              <section
                key={host.computerId}
                aria-label={host.computerName}
                className="flex flex-col gap-2 rounded-xl border border-border/30 bg-(--settings-surface) p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon icon={ComputerIcon} size={15} className="shrink-0 text-muted-foreground" />
                    <h3 className="truncate text-[13px] font-medium">{host.computerName}</h3>
                    {!host.online ? (
                      <Badge variant="neutral">Offline</Badge>
                    ) : !host.enabled ? (
                      <Badge variant="waiting">Disabled</Badge>
                    ) : null}
                  </div>
                  {host.online && !host.enabled && (
                    <Button
                      type="button"
                      size="xs"
                      disabled={enabling}
                      onClick={() => onEnableHost(host.computerId)}
                    >
                      {enabling && <Spinner className="size-3" />}
                      Enable simulators
                    </Button>
                  )}
                </div>

                {host.error && (
                  <p className="text-[12px]/[17px] text-destructive" role="alert">{host.error}</p>
                )}

                {!host.online ? (
                  <p className="text-[12px]/[17px] text-muted-foreground">This computer is offline.</p>
                ) : !host.enabled ? (
                  <p className="text-[12px]/[17px] text-muted-foreground">Simulators are turned off for this computer.</p>
                ) : (
                  <>
                    {!host.nodeSupported && (
                      <p className="text-[12px]/[17px] text-muted-foreground">
                        Node.js {host.nodeVersion ?? "version"} is unsupported for simulator helpers.
                      </p>
                    )}
                    {(!host.ios.available || !host.android.available) && (
                      <div className="flex flex-col gap-0.5">
                        <PlatformUnavailable label="iOS" capability={host.ios} />
                        <PlatformUnavailable label="Android" capability={host.android} />
                      </div>
                    )}
                    {devices.length === 0 ? (
                      <p className="text-[12px]/[17px] text-muted-foreground">No simulators detected on this computer.</p>
                    ) : (
                      <ul className="flex flex-col divide-y divide-border/30">
                        {devices.map(device => {
                          const badge = stateBadge(device.state)
                          const key = `${device.computerId}:${device.id}`
                          const booting = bootingDeviceKey === key || device.state === "booting"
                          const shuttingDown = device.state === "shutting-down"
                          const booted = device.state === "booted"
                          return (
                            <li key={key} className="flex items-center justify-between gap-3 py-2 first:pt-1 last:pb-0">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <Icon icon={SmartPhone01Icon} size={16} className="shrink-0 text-muted-foreground" />
                                <div className="flex min-w-0 flex-col">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate text-[13px] font-medium">{device.name}</span>
                                    <Badge variant={badge.variant} className="min-h-5 px-1.5 py-0 text-[10px]/[14px]">
                                      {badge.label}
                                    </Badge>
                                  </div>
                                  <span className="truncate text-[11px]/[16px] text-muted-foreground">
                                    {device.osVersion
                                      ? (device.osVersion.toLowerCase().startsWith(device.platform) ? device.osVersion : `${device.platform === "ios" ? "iOS" : "Android"} ${device.osVersion}`)
                                      : (device.platform === "ios" ? "iOS" : "Android")}
                                    {device.inputBlocked ? " · Input blocked" : ""}
                                  </span>
                                </div>
                              </div>
                              <Button
                                type="button"
                                variant={booted ? "default" : "outline"}
                                size="xs"
                                disabled={booting || shuttingDown}
                                onClick={() => onSelectDevice(device)}
                              >
                                {booting || shuttingDown ? (
                                  <Spinner className="size-3" />
                                ) : (
                                  <Icon icon={PlayIcon} size={12} />
                                )}
                                {booting ? "Booting…" : shuttingDown ? "Stopping…" : booted ? "Open" : "Boot"}
                              </Button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </>
                )}
              </section>
            )
          })
        )}
      </div>
    </div>
  )
}
