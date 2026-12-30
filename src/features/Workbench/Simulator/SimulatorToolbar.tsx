import { useEffect, useId, useRef, useState } from "react"
import {
  ArrowLeft01Icon,
  Camera01Icon,
  CheckmarkCircle02Icon,
  Home01Icon,
  RotateRightIcon,
  ShutDownIcon,
  SmartPhone01Icon,
} from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { IconButton } from "@/components/IconButton"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import type { SimulatorHostCapabilities, SimulatorInputAction } from "@/shared/simulator"
import type { SimulatorSelection } from "./useSimulator"

const DEVICES_VALUE = "__devices__"

export function SimulatorToolbar({
  selection,
  hosts,
  agentControlAllowed,
  updatingAgentControl,
  shuttingDown,
  controlsDisabled,
  onBackToDevices,
  onSelectDevice,
  onAction,
  onRotate,
  onAttachScreenshot,
  onToggleAgentControl,
  onShutdown,
}: {
  selection: SimulatorSelection
  hosts: SimulatorHostCapabilities[]
  agentControlAllowed: boolean
  updatingAgentControl: boolean
  shuttingDown: boolean
  controlsDisabled: boolean
  onBackToDevices: () => void
  onSelectDevice: (device: SimulatorSelection) => void
  onAction: (action: SimulatorInputAction) => void
  onRotate: () => void
  onAttachScreenshot?: () => Promise<void>
  onToggleAgentControl: (allowed: boolean) => void
  onShutdown: () => void
}) {
  const switchId = useId()
  const [attaching, setAttaching] = useState(false)
  const [attached, setAttached] = useState(false)
  const attachedTimer = useRef<number | undefined>(undefined)

  useEffect(() => () => {
    if (attachedTimer.current !== undefined) window.clearTimeout(attachedTimer.current)
  }, [])

  const selectableDevices = hosts
    .filter(host => host.online && host.enabled)
    .flatMap(host => host.devices.map(device => ({
      key: `${host.computerId}:${device.platform}:${device.id}`,
      selection: {
        computerId: host.computerId,
        platform: device.platform,
        deviceId: device.id,
        deviceName: device.name,
      },
      label: device.name,
      meta: device.osVersion
        ? (device.osVersion.toLowerCase().startsWith(device.platform) ? device.osVersion : `${device.platform === "ios" ? "iOS" : "Android"} ${device.osVersion}`)
        : (device.platform === "ios" ? "iOS" : "Android"),
      computerName: host.computerName,
    })))

  const currentKey = `${selection.computerId}:${selection.platform}:${selection.deviceId}`
  const displayName = selection.deviceName ?? selection.deviceId

  async function handleAttach() {
    if (!onAttachScreenshot || attaching) return
    setAttaching(true)
    try {
      await onAttachScreenshot()
      setAttached(true)
      if (attachedTimer.current !== undefined) window.clearTimeout(attachedTimer.current)
      attachedTimer.current = window.setTimeout(() => setAttached(false), 2000)
    } catch {
      // Screenshot errors are surfaced by the parent pane.
    } finally {
      setAttaching(false)
    }
  }

  return (
    <div
      role="group"
      aria-label="Simulator toolbar"
      className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border/30 bg-(--settings-surface) px-2 py-1.5 text-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="px-1.5 text-muted-foreground hover:text-foreground"
          title="All simulators"
          onClick={onBackToDevices}
        >
          <Icon icon={ArrowLeft01Icon} size={13} />
          <span className="hidden sm:inline">Devices</span>
        </Button>

        {selectableDevices.length > 0 ? (
          <Select
            value={currentKey}
            onValueChange={value => {
              if (value === DEVICES_VALUE) {
                onBackToDevices()
                return
              }
              const match = selectableDevices.find(entry => entry.key === value)
              if (match) onSelectDevice(match.selection)
            }}
          >
            <SelectTrigger size="sm" aria-label="Switch simulator" className="h-6 max-w-44 gap-1 px-2 text-xs">
              <SelectValue>{displayName}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {selectableDevices.map(entry => (
                  <SelectItem key={entry.key} value={entry.key} textValue={entry.label}>
                    <span className="truncate">{entry.label}</span>
                    <span className="text-muted-foreground">
                      · {entry.meta}
                      {hosts.length > 1 ? ` · ${entry.computerName}` : ""}
                    </span>
                  </SelectItem>
                ))}
                <SelectItem value={DEVICES_VALUE}>All simulators…</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        ) : (
          <span className="truncate px-1 font-medium">{displayName}</span>
        )}

        <div className="mx-0.5 h-4 w-px bg-border/50" aria-hidden="true" />

        <IconButton
          size="icon-xs"
          label="Home"
          title="Home"
          disabled={controlsDisabled}
          onClick={() => onAction({ kind: "button", button: "home" })}
        >
          <Icon icon={Home01Icon} size={14} />
        </IconButton>

        {selection.platform === "android" && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="px-1.5"
            aria-label="Back"
            title="Back"
            disabled={controlsDisabled}
            onClick={() => onAction({ kind: "button", button: "back" })}
          >
            <Icon icon={ArrowLeft01Icon} size={13} />
            <span>Back</span>
          </Button>
        )}

        <IconButton
          size="icon-xs"
          label="Rotate"
          title="Rotate"
          disabled={controlsDisabled}
          onClick={onRotate}
        >
          <Icon icon={RotateRightIcon} size={14} />
        </IconButton>

        {selection.platform === "ios" && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="px-1.5"
            aria-label="Shake"
            title="Shake device"
            disabled={controlsDisabled}
            onClick={() => onAction({ kind: "button", button: "shake" })}
          >
            <Icon icon={SmartPhone01Icon} size={13} />
            <span>Shake</span>
          </Button>
        )}

        {onAttachScreenshot && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="px-1.5"
            disabled={controlsDisabled || attaching}
            title="Attach screenshot to chat"
            onClick={() => void handleAttach()}
          >
            {attaching ? (
              <Spinner className="size-3" />
            ) : (
              <Icon icon={attached ? CheckmarkCircle02Icon : Camera01Icon} size={13} className={attached ? "text-(--success)" : undefined} />
            )}
            <span>{attached ? "Attached" : "Screenshot"}</span>
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div className="flex items-center gap-1.5">
          <label htmlFor={switchId} className="cursor-pointer text-[11px] whitespace-nowrap text-muted-foreground select-none">
            Allow agent control
          </label>
          <Switch
            id={switchId}
            size="sm"
            checked={agentControlAllowed}
            disabled={updatingAgentControl}
            onCheckedChange={onToggleAgentControl}
          />
        </div>

        <IconButton
          size="icon-xs"
          label="Power off simulator"
          title="Power off simulator"
          disabled={shuttingDown}
          className="text-muted-foreground hover:text-destructive"
          onClick={onShutdown}
        >
          {shuttingDown ? <Spinner className="size-3" /> : <Icon icon={ShutDownIcon} size={14} />}
        </IconButton>
      </div>
    </div>
  )
}
