import { useCallback, useEffect, useState } from "react"
import type { KeyboardEvent } from "react"
import {
  Alert02Icon,
  StopIcon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Spinner } from "@/components/ui/spinner"
import type {
  SimulatorActionMarker,
  SimulatorChatBinding,
  SimulatorClient,
  SimulatorPlatform,
} from "@/shared/simulator"
import { simulatorGestures } from "./simulatorGestures"
import { SimulatorDevicePicker } from "./SimulatorDevicePicker"
import { SimulatorToolbar } from "./SimulatorToolbar"
import { useSimulator, type SimulatorSelection } from "./useSimulator"

export type SimulatorPaneProps = {
  visible: boolean
  threadId: string
  client?: SimulatorClient
  binding?: SimulatorChatBinding
  selection?: SimulatorSelection
  onSelect: (device: { computerId: string; platform: SimulatorPlatform; deviceId: string; deviceName?: string } | undefined) => void
  attachScreenshot?: (file: File) => Promise<void>
}

const KEY_MAP = new Set(["Backspace", "Enter", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] as const)
type SpecialKey = "Backspace" | "Enter" | "Escape" | "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight"

const RIPPLE_DURATION_MS = 900

export function SimulatorPane({
  visible,
  threadId,
  client,
  binding,
  selection,
  onSelect,
  attachScreenshot,
}: SimulatorPaneProps) {
  const sim = useSimulator({ visible, threadId, client, selection, binding, onSelect })
  const [activeMarker, setActiveMarker] = useState<SimulatorActionMarker>()

  const bindingForDevice = sim.effectiveBinding?.computerId === selection?.computerId &&
    sim.effectiveBinding?.deviceId === selection?.deviceId ? sim.effectiveBinding : undefined
  const lastAction = bindingForDevice?.agentDriving ? bindingForDevice.lastAction : undefined
  useEffect(() => {
    const remaining = lastAction ? lastAction.at + RIPPLE_DURATION_MS - Date.now() : 0
    setActiveMarker(remaining > 0 ? lastAction : undefined)
    if (remaining <= 0) return
    const timer = window.setTimeout(() => setActiveMarker(undefined), remaining)
    return () => window.clearTimeout(timer)
  }, [lastAction])

  const inputBlocked = Boolean(sim.stream?.inputBlocked ?? sim.selectedDevice?.inputBlocked)
  const controlsDisabled = sim.streamPhase !== "ready" || sim.shuttingDown
  const platform = selection?.platform
  const inputDisabled = controlsDisabled || inputBlocked || (platform === "ios" && !sim.input)
  const rotation = sim.screen?.rotation ?? 0
  const displaySize = Math.abs(rotation) === 90 ? "block h-auto w-auto max-h-[100cqw] max-w-[100cqh]" : "block h-auto w-auto max-h-[100cqh] max-w-[100cqw]"
  const gestures = useCallback((element: HTMLDivElement | null) => {
    if (element && platform && !inputDisabled) {
      return simulatorGestures(element, platform, rotation, Boolean(sim.input), sim.sendInput)
    }
  }, [inputDisabled, platform, rotation, sim.input, sim.sendInput])

  const disconnectedHost = selection && sim.selectedHost && !sim.selectedHost.online ? sim.selectedHost : undefined
  if (!client || !selection || disconnectedHost) {
    return (
      <SimulatorDevicePicker
        hosts={sim.hosts}
        loading={sim.hostsLoading}
        error={sim.hostsError ?? (disconnectedHost ? `${disconnectedHost.computerName} is offline.` : undefined)}
        enablingHostId={sim.enablingHostId}
        bootingDeviceKey={sim.bootingDeviceKey}
        onRefresh={() => void sim.refreshHosts()}
        onEnableHost={computerId => void sim.enableHost(computerId)}
        onSelectDevice={device => void sim.bootAndOpen(device)}
        hasClient={Boolean(client)}
      />
    )
  }

  const agentDriving = Boolean(bindingForDevice?.agentDriving)
  const agentControlAllowed = Boolean(bindingForDevice?.agentControlAllowed)
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (inputDisabled || event.key === "Tab" || event.metaKey || event.ctrlKey || event.altKey) return
    if (KEY_MAP.has(event.key as SpecialKey)) {
      event.preventDefault()
      void sim.sendInput({ kind: "key", key: event.key as SpecialKey })
      return
    }
    if (event.key.length === 1) {
      event.preventDefault()
      void sim.sendInput({ kind: "type", text: event.key })
    }
  }

  const handleAttachScreenshot = attachScreenshot
    ? async () => {
        const file = await sim.captureScreenshot()
        if (!file) throw new Error("Screenshot unavailable.")
        await attachScreenshot(file)
      }
    : undefined

  return (
    <div className="@container flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <SimulatorToolbar
        selection={selection}
        hosts={sim.hosts}
        agentControlAllowed={agentControlAllowed}
        updatingAgentControl={sim.updatingAgentControl}
        shuttingDown={sim.shuttingDown}
        controlsDisabled={controlsDisabled}
        inputDisabled={inputDisabled}
        onBackToDevices={() => void sim.selectDevice()}
        onSelectDevice={device => void sim.selectDevice(device)}
        onAction={action => void sim.sendInput(action)}
        rotating={sim.rotating}
        onRotate={sim.rotate}
        onAttachScreenshot={handleAttachScreenshot}
        onToggleAgentControl={allowed => void sim.setAgentControl(allowed)}
        onShutdown={() => void sim.shutdown()}
      />

      <div className="flex max-h-[45%] flex-col gap-1.5 overflow-y-auto px-2 pt-2 empty:hidden [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-ring">
        {agentDriving ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border/30 bg-(--running-background) px-3 py-1.5 text-xs text-(--running)"
          >
            <span className="flex min-w-0 items-center gap-2 font-medium">
              <span className="size-2 shrink-0 rounded-full bg-current animate-pulse motion-reduce:animate-none" aria-hidden="true" />
              <span className="truncate">
                Agent is driving
                {lastAction?.label ? ` · ${lastAction.label}` : ""}
              </span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={sim.takingControl}
              onClick={() => void sim.takeControl()}
            >
              {sim.takingControl ? <Spinner className="size-3" /> : <Icon icon={StopIcon} size={12} />}
              Take control
            </Button>
          </div>
        ) : sim.userTookControl && !agentControlAllowed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border/30 bg-(--settings-surface) px-3 py-1.5 text-[12px] text-muted-foreground">
            <span>You took control of this simulator.</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={sim.updatingAgentControl}
              onClick={() => void sim.setAgentControl(true)}
            >
              Let agent continue
            </Button>
          </div>
        ) : null}

        {inputBlocked && (
          <Alert variant="warning" className="items-center py-2">
            <Icon icon={Alert02Icon} size={15} />
            <div className="col-start-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <AlertTitle className="text-[13px]/[18px]">Input blocked</AlertTitle>
                <AlertDescription>Repair touch and keyboard input on this computer.</AlertDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={sim.repairing}
                onClick={() => void sim.repairInput()}
              >
                {sim.repairing ? <Spinner className="size-3" /> : <Icon icon={Wrench01Icon} size={12} />}
                Repair input
              </Button>
            </div>
          </Alert>
        )}

        {sim.inputDisconnected && (
          <Alert variant="warning" className="items-center py-2">
            <Icon icon={Alert02Icon} size={15} />
            <div className="col-start-2 flex items-center justify-between gap-2">
              <AlertDescription>Simulator input disconnected.</AlertDescription>
              <Button type="button" variant="outline" size="xs" onClick={sim.retryStream}>Reconnect</Button>
            </div>
          </Alert>
        )}

        {(sim.actionError || sim.stream?.helperError) && (
          <Alert variant="destructive" className="py-2">
            <Icon icon={Alert02Icon} size={15} />
            <div className="col-start-2 flex flex-wrap items-center justify-between gap-2">
              <AlertDescription>{sim.actionError || sim.stream?.helperError}</AlertDescription>
              {sim.actionError ? (
                <Button type="button" variant="ghost" size="xs" onClick={sim.clearActionError}>Dismiss</Button>
              ) : (
                <Button type="button" variant="outline" size="xs" onClick={sim.retryStream}>Retry</Button>
              )}
            </div>
          </Alert>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 [container-type:size]">
        {sim.streamPhase === "error" ? (
          <div className="flex max-h-full min-w-0 max-w-sm flex-col items-center gap-3 overflow-y-auto text-center [&_button:focus-visible]:outline-2 [&_button:focus-visible]:-outline-offset-2 [&_button:focus-visible]:outline-ring">
            <Alert variant="destructive">
              <Icon icon={Alert02Icon} size={16} />
              <AlertTitle>Connection failed</AlertTitle>
              <AlertDescription>{sim.streamError ?? "Could not connect to simulator."}</AlertDescription>
            </Alert>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" size="sm" onClick={sim.retryStream}>Retry</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => onSelect(undefined)}>Devices</Button>
            </div>
          </div>
        ) : sim.streamPhase === "booting" || sim.streamPhase === "connecting" || (!sim.videoUrl && !sim.activeImageSrc) ? (
          <div role="status" className="flex flex-col items-center gap-2 text-[13px] text-muted-foreground">
            <Spinner className="size-5" />
            <span>
              {sim.streamPhase === "booting" ? "Starting simulator…" : sim.streamPhase === "connecting" ? "Preparing simulator…" : "Waiting for a frame…"}
            </span>
          </div>
        ) : (
          <div
            role={inputDisabled ? "group" : "application"}
            tabIndex={inputDisabled ? undefined : 0}
            aria-label={`${selection.deviceName ?? selection.deviceId} simulator screen. ${inputDisabled ? "View only." : "Click to tap, scroll, drag to swipe, or type when focused."}`}
            ref={gestures}
            onKeyDown={handleKeyDown}
            style={{ transform: `rotate(${rotation}deg)` }}
            className={`relative shrink-0 overflow-hidden select-none outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&[role=application]]:cursor-pointer [&[role=application]]:touch-none ${/ipad|tablet/i.test(selection.deviceName ?? "") ? "rounded-[min(3cqw,3cqh)]" : "rounded-[min(8cqw,5cqh)]"}`}
          >
            {sim.videoUrl ? (
              <canvas ref={sim.canvasRef} width={0} height={0} className={displaySize} role="img" aria-label={`${selection.deviceName ?? selection.deviceId} display`} />
            ) : (
              <img
                ref={sim.imgRef}
                src={sim.activeImageSrc}
                alt={`${selection.deviceName ?? selection.deviceId} display`}
                draggable={false}
                onError={sim.useMjpeg ? sim.markMjpegFailed : undefined}
                className={displaySize}
              />
            )}

            {activeMarker && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                {activeMarker.kind === "swipe" &&
                activeMarker.x !== undefined &&
                activeMarker.y !== undefined &&
                activeMarker.endX !== undefined &&
                activeMarker.endY !== undefined ? (
                  <svg className="h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                    <line
                      x1={activeMarker.x * 100}
                      y1={activeMarker.y * 100}
                      x2={activeMarker.endX * 100}
                      y2={activeMarker.endY * 100}
                      stroke="var(--primary)"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeOpacity="0.85"
                    />
                    <circle
                      cx={activeMarker.endX * 100}
                      cy={activeMarker.endY * 100}
                      r="3"
                      fill="var(--primary)"
                      fillOpacity="0.7"
                    />
                  </svg>
                ) : activeMarker.x !== undefined && activeMarker.y !== undefined ? (
                  <span
                    key={activeMarker.id}
                    style={{ left: `${activeMarker.x * 100}%`, top: `${activeMarker.y * 100}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2"
                  >
                    <span className="absolute inset-0 size-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-(--running) bg-(--running)/20 animate-ping motion-reduce:animate-none" />
                    <span className="block size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-(--running) shadow-sm" />
                  </span>
                ) : null}
              </div>
            )}
          </div>
        )}
        {activeMarker?.label && (
          <span aria-hidden="true" className="pointer-events-none absolute bottom-5 left-1/2 max-w-[90%] -translate-x-1/2 truncate rounded-full bg-background/90 px-2.5 py-0.5 text-[11px] font-medium text-foreground shadow-sm">
            {activeMarker.label}
          </span>
        )}
      </div>
    </div>
  )
}
