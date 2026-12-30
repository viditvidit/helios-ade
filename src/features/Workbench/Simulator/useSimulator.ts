import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import type {
  SimulatorChatBinding,
  SimulatorClient,
  SimulatorDevice,
  SimulatorHostCapabilities,
  SimulatorInputAction,
  SimulatorPlatform,
  SimulatorStreamInfo,
} from "@/shared/simulator"

export type SimulatorSelection = {
  computerId: string
  platform: SimulatorPlatform
  deviceId: string
  deviceName?: string
}

const FRAME_POLL_INTERVAL_MS = 500

export function simulatorVersion({ platform, osVersion }: SimulatorDevice) {
  if (osVersion && !/^\d/.test(osVersion)) return osVersion
  return [platform === "ios" ? "iOS" : "Android", osVersion].filter(Boolean).join(" ")
}

export function selectionFor(device: SimulatorDevice): SimulatorSelection {
  return { computerId: device.computerId, platform: device.platform, deviceId: device.id, deviceName: device.name }
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message.trim() ? error.message : fallback
}

function withCacheBust(url: string, nonce: number) {
  if (url.startsWith("data:") || url.startsWith("blob:")) return url
  return `${url}${url.includes("?") ? "&" : "?"}t=${nonce}`
}

function patchHost(hosts: SimulatorHostCapabilities[], next: SimulatorHostCapabilities) {
  const index = hosts.findIndex(host => host.computerId === next.computerId)
  if (index === -1) return [...hosts, next]
  return hosts.map((host, i) => (i === index ? next : host))
}

function patchDevice(hosts: SimulatorHostCapabilities[], computerId: string, deviceId: string, update: (device: SimulatorDevice) => SimulatorDevice) {
  return hosts.map(host => host.computerId !== computerId
    ? host
    : { ...host, devices: host.devices.map(device => device.id === deviceId ? update(device) : device) })
}

export function useSimulator({
  visible,
  threadId,
  client,
  selection,
  binding,
  onSelect,
}: {
  visible: boolean
  threadId: string
  client?: SimulatorClient
  selection?: SimulatorSelection
  binding?: SimulatorChatBinding
  onSelect: (device: SimulatorSelection | undefined) => void
}) {
  const [hosts, setHosts] = useState<SimulatorHostCapabilities[]>([])
  const [hostsLoading, setHostsLoading] = useState(false)
  const [hostsError, setHostsError] = useState<string>()
  const [enablingHostId, setEnablingHostId] = useState<string>()
  const [installingHostId, setInstallingHostId] = useState<string>()
  const [bootingDeviceKey, setBootingDeviceKey] = useState<string>()
  const [stream, setStream] = useState<SimulatorStreamInfo>()
  const [streamPhase, setStreamPhase] = useState<"idle" | "booting" | "connecting" | "ready" | "error">("idle")
  const [streamError, setStreamError] = useState<string>()
  const [actionError, setActionError] = useState<string>()
  const [mjpegFailed, setMjpegFailed] = useState(false)
  const [frameSrc, setFrameSrc] = useState<string>()
  const [documentHidden, setDocumentHidden] = useState(() => typeof document !== "undefined" && document.hidden)
  const [streamRetry, setStreamRetry] = useState(0)
  const [orientation, setOrientation] = useState<"portrait" | "landscape-left">("portrait")
  const [shuttingDown, setShuttingDown] = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [updatingAgentControl, setUpdatingAgentControl] = useState(false)
  const [takingControl, setTakingControl] = useState(false)
  const [userTookControl, setUserTookControl] = useState(false)
  const [localBinding, setLocalBinding] = useState<SimulatorChatBinding>()

  const hostsRef = useRef(hosts)
  hostsRef.current = hosts
  const selectionKey = selection ? `${selection.computerId}:${selection.platform}:${selection.deviceId}` : ""

  useEffect(() => {
    setLocalBinding(undefined)
  }, [binding])

  useEffect(() => {
    setUserTookControl(false)
  }, [threadId, selectionKey])

  const effectiveBinding = localBinding ?? binding

  useEffect(() => {
    if (typeof document === "undefined") return
    const onVisibility = () => setDocumentHidden(document.hidden)
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])

  const refreshHosts = useCallback(async () => {
    if (!client) return
    setHostsLoading(true)
    setHostsError(undefined)
    try {
      const next = await client.list()
      setHosts(next)
    } catch (error) {
      setHostsError(errorMessage(error, "Could not load simulators."))
    } finally {
      setHostsLoading(false)
    }
  }, [client])

  useEffect(() => {
    if (!visible || !client) return
    void refreshHosts()
  }, [visible, client, refreshHosts])

  const selectedHost = useMemo(
    () => selection ? hosts.find(host => host.computerId === selection.computerId) : undefined,
    [hosts, selection],
  )
  const selectedDevice = useMemo(
    () => selectedHost && selection ? selectedHost.devices.find(device => device.id === selection.deviceId) : undefined,
    [selectedHost, selection],
  )
  const hostOffline = Boolean(selectedHost && !selectedHost.online)
  const selectBootedDevice = useEffectEvent((device: SimulatorDevice) => onSelect(selectionFor(device)))

  // Open stream when a device is selected (booting first if needed), and close it on unmount/switch without powering off.
  useEffect(() => {
    if (!client || !selection || hostOffline || !visible || documentHidden) {
      setStream(undefined)
      setStreamPhase("idle")
      setStreamError(undefined)
      setFrameSrc(undefined)
      setMjpegFailed(false)
      return
    }

    let cancelled = false
    let ticketId: string | undefined
    let renew: number | undefined
    const { computerId, deviceId, platform } = selection
    setStream(undefined)
    setStreamError(undefined)
    setActionError(undefined)
    setFrameSrc(undefined)
    setMjpegFailed(false)
    setOrientation("portrait")

    const start = async () => {
      const known = hostsRef.current
        .find(host => host.computerId === computerId)
        ?.devices.find(device => device.id === deviceId)
      if (!known || known.state !== "booted") {
        setStreamPhase("booting")
        try {
          const booted = await client.boot(computerId, deviceId, platform)
          if (cancelled) return
          setHosts(current => patchDevice(current, computerId, deviceId, () => booted))
          // A stopped Android virtual device gets a new serial when it starts.
          if (booted.id !== deviceId) return selectBootedDevice(booted)
        } catch (error) {
          if (cancelled) return
          setStreamPhase("error")
          setStreamError(errorMessage(error, "Could not boot simulator."))
          return
        }
      }
      setStreamPhase("connecting")
      try {
        const opened = await client.openStream(computerId, deviceId, platform, threadId)
        if (cancelled) {
          void client.closeStream(opened.ticketId).catch(() => {})
          return
        }
        ticketId = opened.ticketId
        // Continuous video makes no further HTTP requests to refresh the ticket.
        renew = window.setTimeout(() => setStreamRetry(count => count + 1), 25 * 60_000)
        setStream(opened)
        setStreamPhase("ready")
      } catch (error) {
        if (cancelled) return
        setStreamPhase("error")
        setStreamError(errorMessage(error, "Could not connect to simulator stream."))
      }
    }

    void start()
    return () => {
      cancelled = true
      window.clearTimeout(renew)
      if (ticketId) void client.closeStream(ticketId).catch(() => {})
    }
  }, [client, selection?.computerId, selection?.deviceId, selection?.platform, threadId, streamRetry, hostOffline, visible, documentHidden])

  const useMjpeg = Boolean(stream?.helperRunning && stream.mjpegUrl && !mjpegFailed)
  const shouldPollFrames = Boolean(visible && !documentHidden && stream?.frameUrl && !useMjpeg && streamPhase === "ready")

  // WebKit-safe PNG polling: preload each frame offscreen before swapping to avoid blank flashes.
  useEffect(() => {
    if (!shouldPollFrames || !stream?.frameUrl) return
    let active = true
    let timer: number | undefined
    const url = stream.frameUrl

    let failures = 0
    const tick = () => {
      if (!active) return
      const nextUrl = withCacheBust(url, Date.now())
      const img = new Image()
      img.onload = () => {
        if (!active) return
        failures = 0
        setFrameSrc(nextUrl)
        timer = window.setTimeout(tick, FRAME_POLL_INTERVAL_MS)
      }
      img.onerror = () => {
        if (!active) return
        if (++failures >= 3) {
          setStreamError("The simulator stopped sending frames. Retry to reconnect.")
          setStreamPhase("error")
          return
        }
        timer = window.setTimeout(tick, FRAME_POLL_INTERVAL_MS)
      }
      img.src = nextUrl
    }

    tick()
    return () => {
      active = false
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [shouldPollFrames, stream?.frameUrl])

  const enableHost = useCallback(async (computerId: string) => {
    if (!client) return
    setEnablingHostId(computerId)
    setHostsError(undefined)
    try {
      const updated = await client.setEnabled(true, computerId)
      setHosts(current => patchHost(current, updated))
    } catch (error) {
      setHostsError(errorMessage(error, "Could not enable simulators."))
    } finally {
      setEnablingHostId(undefined)
    }
  }, [client])

  const installDeviceHub = useCallback(async (computerId: string) => {
    if (!client) return
    setInstallingHostId(computerId)
    setActionError(undefined)
    try {
      const updated = await client.installTools(computerId, "expo-device-hub")
      setHosts(current => patchHost(current, updated))
      // Re-open the stream so the pane upgrades to MJPEG once the helper is installed.
      if (selection?.computerId === computerId) setStreamRetry(count => count + 1)
    } catch (error) {
      setActionError(errorMessage(error, "Could not install live stream helper."))
    } finally {
      setInstallingHostId(undefined)
    }
  }, [client, selection?.computerId])

  const selectDevice = useCallback(async (next?: SimulatorSelection) => {
    if (!client) return
    try {
      if (next) await client.setAgentControl(threadId, false, next)
      else if (effectiveBinding) await client.takeControl(threadId)
      setLocalBinding(undefined)
      onSelect(next)
    } catch (error) {
      setActionError(errorMessage(error, "Could not change simulator."))
    }
  }, [client, effectiveBinding, threadId, onSelect])

  const bootAndOpen = useCallback(async (device: SimulatorDevice) => {
    if (!client) return
    const key = `${device.computerId}:${device.id}`
    setBootingDeviceKey(key)
    setHostsError(undefined)
    try {
      const booted = device.state === "booted"
        ? device
        : await client.boot(device.computerId, device.id, device.platform)
      setHosts(current => patchDevice(current, device.computerId, device.id, () => booted))
      await client.setAgentControl(threadId, false, selectionFor(booted))
      onSelect(selectionFor(booted))
    } catch (error) {
      setHostsError(errorMessage(error, `Could not boot ${device.name}.`))
    } finally {
      setBootingDeviceKey(undefined)
    }
  }, [client, onSelect, threadId])

  const shutdown = useCallback(async () => {
    if (!client || !selection) return
    setShuttingDown(true)
    setActionError(undefined)
    try {
      await client.shutdown(selection.computerId, selection.deviceId, selection.platform)
      setHosts(current => patchDevice(current, selection.computerId, selection.deviceId, device => ({ ...device, state: "shutdown" })))
      onSelect(undefined)
      if (selection.platform === "android") void refreshHosts()
    } catch (error) {
      setActionError(errorMessage(error, "Could not power off simulator."))
    } finally {
      setShuttingDown(false)
    }
  }, [client, selection, onSelect, refreshHosts])

  const sendInput = useCallback(async (action: SimulatorInputAction) => {
    if (!client || !selection) return
    setActionError(undefined)
    try {
      await client.sendInput(selection.computerId, selection.deviceId, selection.platform, action)
    } catch (error) {
      setActionError(errorMessage(error, "Input failed."))
    }
  }, [client, selection])

  const rotate = useCallback(async () => {
    const next = orientation === "portrait" ? "landscape-left" : "portrait"
    setOrientation(next)
    await sendInput({ kind: "rotate", orientation: next })
  }, [orientation, sendInput])

  const repairInput = useCallback(async () => {
    if (!client || !selection) return
    setRepairing(true)
    setActionError(undefined)
    try {
      await client.repairIosInput(selection.computerId, selection.deviceId)
      setStream(current => current ? { ...current, inputBlocked: false } : current)
      setHosts(current => patchDevice(current, selection.computerId, selection.deviceId, device => ({ ...device, inputBlocked: false })))
      setStreamRetry(count => count + 1)
    } catch (error) {
      setActionError(errorMessage(error, "Could not repair simulator input."))
    } finally {
      setRepairing(false)
    }
  }, [client, selection])

  const setAgentControl = useCallback(async (allowed: boolean) => {
    if (!client) return
    setUpdatingAgentControl(true)
    setActionError(undefined)
    try {
      const updated = await client.setAgentControl(threadId, allowed, selection)
      setLocalBinding(updated)
      if (allowed) setUserTookControl(false)
    } catch (error) {
      setActionError(errorMessage(error, "Could not update agent control setting."))
    } finally {
      setUpdatingAgentControl(false)
    }
  }, [client, threadId, selection])

  const takeControl = useCallback(async () => {
    if (!client) return
    setTakingControl(true)
    setActionError(undefined)
    try {
      const updated = await client.takeControl(threadId)
      setLocalBinding(updated)
      setUserTookControl(true)
    } catch (error) {
      setActionError(errorMessage(error, "Could not take control from agent."))
    } finally {
      setTakingControl(false)
    }
  }, [client, threadId])

  const captureScreenshot = useCallback(async () => {
    if (!client || !selection) return undefined
    setActionError(undefined)
    try {
      const blob = await client.screenshot(selection.computerId, selection.deviceId, selection.platform)
      const slug = (selection.deviceName ?? selection.deviceId).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "simulator"
      return new File([blob], `${slug}-${Date.now()}.png`, { type: blob.type || "image/png" })
    } catch (error) {
      setActionError(errorMessage(error, "Could not capture screenshot."))
      return undefined
    }
  }, [client, selection])

  const retryStream = useCallback(() => {
    setMjpegFailed(false)
    setStreamRetry(count => count + 1)
  }, [])

  return {
    hosts,
    hostsLoading,
    hostsError,
    enablingHostId,
    installingHostId,
    bootingDeviceKey,
    selectedHost,
    selectedDevice,
    stream,
    streamPhase,
    streamError,
    actionError,
    useMjpeg,
    activeImageSrc: useMjpeg ? stream?.mjpegUrl : frameSrc,
    markMjpegFailed: () => setMjpegFailed(true),
    orientation,
    shuttingDown,
    repairing,
    updatingAgentControl,
    takingControl,
    userTookControl,
    effectiveBinding,
    refreshHosts,
    enableHost,
    installDeviceHub,
    bootAndOpen,
    selectDevice,
    shutdown,
    sendInput,
    rotate,
    repairInput,
    setAgentControl,
    takeControl,
    captureScreenshot,
    retryStream,
    clearActionError: () => {
      setActionError(undefined)
      setStream(current => current && ({ ...current, helperError: undefined }))
    },
  }
}
