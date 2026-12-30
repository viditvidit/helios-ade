import { useState } from "react"
import { PlayIcon, RefreshIcon, Search01Icon, SmartPhone01Icon, Tablet01Icon } from "@hugeicons/core-free-icons"
import { DeviceIcon } from "@/components/DeviceIcon"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { simulatorVersion } from "./useSimulator"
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
  SimulatorHostCapabilities,
} from "@/shared/simulator"

function sortDevices(devices: SimulatorDevice[]) {
  return [...devices].sort((a, b) => {
    const aBooted = a.state === "booted" ? 0 : 1
    const bBooted = b.state === "booted" ? 0 : 1
    if (aBooted !== bBooted) return aBooted - bBooted
    if (a.platform !== b.platform) return a.platform.localeCompare(b.platform)
    return a.name.localeCompare(b.name, undefined, { numeric: true }) || simulatorVersion(b).localeCompare(simulatorVersion(a), undefined, { numeric: true })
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
  hasClient: boolean
}) {
  const [query, setQuery] = useState("")
  const term = query.trim().toLowerCase()
  const hasToolUpdate = hosts.some(host => host.tools.deviceHub.updateAvailable || host.tools.agentDevice.updateAvailable)

  return (
    <div className="@container flex min-h-0 flex-1 flex-col bg-background [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-ring">
      <div className="flex items-center gap-1 px-3 py-1.5 @max-[300px]:flex-wrap">
        <InputGroup className="h-[30px] border-border/30 bg-(--settings-surface) focus-within:border-input dark:bg-(--settings-surface)">
          <InputGroupAddon><Icon icon={Search01Icon} /></InputGroupAddon>
          <InputGroupInput type="search" aria-label="Search simulators" placeholder="Search simulators…"
            className="text-[length:12px]" value={query} onChange={event => setQuery(event.currentTarget.value)} />
        </InputGroup>
        {hasToolUpdate && <Button type="button" variant="ghost" size="xs"
          onClick={() => window.dispatchEvent(new CustomEvent("helios:open-settings", { detail: "updates" }))}>Updates available</Button>}
        <IconButton label="Refresh simulators" title="Refresh simulators" disabled={!hasClient || loading} onClick={onRefresh}>
          <Icon icon={RefreshIcon} className={loading ? "motion-safe:animate-spin" : undefined} />
        </IconButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pt-1 pb-3">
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
            const devices = sortDevices(host.devices.filter(device =>
              `${device.name} ${simulatorVersion(device)}`.toLowerCase().includes(term)))
            const enabling = enablingHostId === host.computerId
            return (
              <section
                key={host.computerId}
                aria-label={host.computerName}
                className="flex flex-col gap-2 wrap-anywhere"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                    <DeviceIcon computerId={host.computerId} size={15} className="shrink-0" />
                    <h3 className="truncate text-xs font-medium">{host.computerName}</h3>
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
                    {devices.length === 0 ? (
                      <p className="px-1 text-xs text-muted-foreground">
                        {term ? "No matching simulators." : "No simulators detected on this computer."}
                      </p>
                    ) : (
                      <ul className="divide-y divide-border/30 rounded-xl border border-border/30 bg-(--settings-surface) px-3 @max-[280px]:px-1">
                        {devices.map(device => {
                          const key = `${device.computerId}:${device.id}`
                          const booting = bootingDeviceKey === key || device.state === "booting"
                          const stopping = device.state === "shutting-down"
                          const running = device.state === "booted"
                          const action = booting ? "Starting…" : stopping ? "Stopping…" : running ? "Open" : "Start"
                          const version = simulatorVersion(device)
                          return <li key={key} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
                            <Icon icon={/ipad|tablet/i.test(device.name) ? Tablet01Icon : SmartPhone01Icon}
                              className="shrink-0 text-muted-foreground @max-[280px]:hidden" />
                            <div className="flex min-w-0 flex-1 flex-col @min-[390px]:flex-row @min-[390px]:items-baseline @min-[390px]:gap-2">
                              <span className="truncate text-[13px]" title={device.name}>{device.name}</span>
                              <span className="shrink-0 text-xs text-muted-foreground">{version}</span>
                              {device.inputBlocked && <span className="text-xs text-(--attention)">Input blocked</span>}
                              {device.state === "unknown" && <span className="text-xs text-muted-foreground">Unknown</span>}
                            </div>
                            {running && <Badge variant="success" className="min-h-5 py-0 @max-[280px]:sr-only">Running</Badge>}
                            <Button type="button" variant={running ? "default" : "ghost"} size="xs"
                              className={running ? "min-w-16" : "min-w-16 text-muted-foreground hover:text-foreground"}
                              aria-label={`${action} ${device.name}, ${version}`}
                              disabled={Boolean(bootingDeviceKey) || booting || stopping} onClick={() => onSelectDevice(device)}>
                              {booting || stopping ? <Spinner className="size-3" /> : !running && <Icon icon={PlayIcon} />}
                              {action}
                            </Button>
                          </li>
                        })}
                      </ul>
                    )}
                    {(!host.ios.available || !host.android.available) && (
                      <div className="flex flex-col gap-0.5 px-1">
                        <PlatformUnavailable label="iOS" capability={host.ios} />
                        <PlatformUnavailable label="Android" capability={host.android} />
                      </div>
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
