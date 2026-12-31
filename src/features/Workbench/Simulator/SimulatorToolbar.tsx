import { useId } from "react"
import {
  ArrowLeft01Icon, Camera01Icon, Home01Icon, PhoneShakeIcon, RotateRightIcon, ShutDownIcon,
} from "@hugeicons/core-free-icons"
import { ActionIconButton } from "@/components/ActionIconButton"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import type { SimulatorDevice, SimulatorHostCapabilities, SimulatorInputAction } from "@/shared/simulator"
import { selectionFor, simulatorGroups, simulatorVersion, type SimulatorSelection } from "./useSimulator"

export function SimulatorToolbar({
  selection, hosts, agentControlAllowed, agentDriving, onTakeControl, updatingAgentControl, shuttingDown, controlsDisabled, inputDisabled, rotating,
  onBackToDevices, onSelectDevice, onAction, onRotate, onAttachScreenshot, onToggleAgentControl, onShutdown,
}: {
  selection: SimulatorSelection
  hosts: SimulatorHostCapabilities[]
  agentControlAllowed: boolean
  agentDriving: boolean
  onTakeControl: () => void
  updatingAgentControl: boolean
  shuttingDown: boolean
  controlsDisabled: boolean
  inputDisabled: boolean
  rotating: boolean
  onBackToDevices: () => void
  onSelectDevice: (device: SimulatorSelection) => void
  onAction: (action: SimulatorInputAction) => void
  onRotate: () => void
  onAttachScreenshot?: () => Promise<void>
  onToggleAgentControl: (allowed: boolean) => void
  onShutdown: () => void
}) {
  const switchId = useId()
  const available = hosts.filter(host => host.online && host.enabled)
  const devices = available.flatMap(host => host.devices)
  const current = devices.find(device => device.id === selection.deviceId && device.computerId === selection.computerId)
  const key = (device: SimulatorDevice) => `${device.computerId}:${device.platform}:${device.id}`
  const android = selection.platform === "android"
  const platformAction = android ? "Back" : "Shake device"

  return <div role="group" aria-label="Simulator toolbar"
    className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border/30 px-2 py-1 text-xs text-muted-foreground [&_button:not([role=switch]):focus-visible]:bg-accent [&_button:hover]:text-foreground [&_button:disabled:not([role=switch])]:bg-transparent [&_button:disabled:not([role=switch])]:opacity-45">
    <div className="flex min-w-0 max-w-full items-center">
      <IconButton label="All simulators" title="All simulators" onClick={onBackToDevices}>
        <Icon icon={ArrowLeft01Icon} />
      </IconButton>
      {current ? <Select value={key(current)} onValueChange={value => {
        const device = devices.find(entry => key(entry) === value)
        if (device) onSelectDevice(selectionFor(device))
      }}>
        <SelectTrigger size="sm" aria-label="Switch simulator" title={current.name}
          className="min-w-0 max-w-44 gap-1 border-transparent bg-transparent data-[size=sm]:px-1.5 data-[size=sm]:text-xs">
          <SelectValue><span className="truncate">{simulatorVersion(current)}{current.computerId !== "local" && ` · ${current.computerName}`}</span></SelectValue>
        </SelectTrigger>
        <SelectContent align="start" className="max-h-80">
          {available.flatMap(host => simulatorGroups(host.devices).map(({ label, devices }) => {
            const title = available.length > 1 ? `${host.computerName} · ${label}` : label
            return <SelectGroup key={`${host.computerId}:${label}`} aria-label={title} className="not-first:mt-1 not-first:border-t not-first:border-border/30">
              <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{title}</div>
              {devices.map(device => <SelectItem key={key(device)} value={key(device)} textValue={device.name}
                disabled={device.state === "shutting-down" || device.state === "booting"}>
                <span className="truncate">{device.name}</span>
                <span className="text-xs text-muted-foreground">{simulatorVersion(device)}</span>
              </SelectItem>)}
            </SelectGroup>
          }))}
        </SelectContent>
      </Select> : <span className="truncate">{selection.deviceName ?? selection.deviceId}</span>}
    </div>

    <div className="flex items-center gap-0.5 @max-[400px]:order-last @max-[400px]:w-full @max-[400px]:justify-center [&_[data-size=icon-xs]]:size-7 [&_svg]:size-4">
      <IconButton label="Home" title="Home" disabled={inputDisabled} onClick={() => onAction({ kind: "button", button: "home" })}>
        <Icon icon={Home01Icon} />
      </IconButton>
      <IconButton label={platformAction} title={platformAction} disabled={android ? inputDisabled : controlsDisabled}
        onClick={() => onAction({ kind: "button", button: android ? "back" : "shake" })}>
        <Icon icon={android ? ArrowLeft01Icon : PhoneShakeIcon} />
      </IconButton>
      <IconButton label="Rotate" title="Rotate" disabled={inputDisabled || rotating} onClick={onRotate}>
        {rotating ? <Spinner className="size-4" /> : <Icon icon={RotateRightIcon} />}
      </IconButton>
      {onAttachScreenshot && !controlsDisabled && <ActionIconButton icon={Camera01Icon} label="Attach screenshot to chat"
        done="Screenshot attached" failed="Could not attach screenshot" action={onAttachScreenshot} />}
    </div>

    <div className="ms-auto flex items-center gap-3 @max-[260px]:mx-auto">
      {agentDriving ? (
        <Button type="button" variant="ghost" size="xs" className="text-(--running)" title="Agent is driving this simulator"
          disabled={updatingAgentControl} onClick={onTakeControl}>
          <span role="status" className="sr-only">Agent is driving this simulator</span>
          {updatingAgentControl ? <Spinner className="size-3" /> : <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
          Take control
        </Button>
      ) : (
        <label htmlFor={switchId} className="flex cursor-pointer items-center gap-2 select-none" title="Allow agent control in this chat">
          <span className="whitespace-nowrap first-letter:uppercase"><span className="@max-[420px]:hidden">Allow </span>agent control</span>
          <Switch id={switchId} size="sm" aria-label="Allow agent control" checked={agentControlAllowed}
            className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring after:inset-x-0"
            disabled={updatingAgentControl} onCheckedChange={onToggleAgentControl} />
        </label>
      )}
      <IconButton label="Power off simulator" title="Power off simulator" disabled={shuttingDown}
        className="hover:text-destructive!" onClick={onShutdown}>
        {shuttingDown ? <Spinner className="size-3" /> : <Icon icon={ShutDownIcon} />}
      </IconButton>
    </div>
  </div>
}
