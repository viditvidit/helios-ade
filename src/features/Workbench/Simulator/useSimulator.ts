import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import type {
  SimulatorChatBinding,
  SimulatorClient,
  SimulatorDevice,
  SimulatorHostCapabilities,
  SimulatorInputAction,
  SimulatorInputConnection,
  SimulatorPlatform,
  SimulatorScreen,
  SimulatorStreamInfo,
  SimulatorGesture,
} from "@/shared/simulator"
import { playSimulatorVideo } from "./simulatorVideo"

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

export function simulatorGroups(devices: SimulatorDevice[]) {
  const groups = new Map<string, SimulatorDevice[]>([["Running", []], ["iPhone", []], ["iPad", []], ["Android", []]])
  for (const device of devices) {
    const label = device.state === "booted" || device.state === "shutting-down" ? "Running"
      : device.platform === "android" ? "Android"
      : device.name.startsWith("iPhone") ? "iPhone"
      : device.name.startsWith("iPad") ? "iPad"
      : simulatorVersion(device).split(" ")[0]
    const group = groups.get(label)
    if (group) group.push(device)
    else groups.set(label, [device])
  }
  return [...groups].filter(([, devices]) => devices.length).map(([label, devices]) => ({
    label,
    devices: devices.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) ||
      simulatorVersion(b).localeCompare(simulatorVersion(a), undefined, { numeric: true })),
  }))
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

function matchesShutdown(device: SimulatorSelection, pending: SimulatorSelection) {
  if (device.computerId !== pending.computerId || device.platform !== pending.platform) return false
  if (device.deviceId === pending.deviceId) return true
  // Android replaces the emulator serial with its virtual device name when it stops.
  return device.platform === "android" && device.deviceId.startsWith("avd:") &&
    device.deviceId.slice(4).replaceAll("_", " ") === pending.deviceName?.replaceAll("_", " ")
}

function applyPendingShutdowns(hosts: SimulatorHostCapabilities[], pending: SimulatorSelection[]) {
  if (!pending.length) return hosts
  return hosts.map(host => ({
    ...host,
    devices: host.devices.map(device => pending.some(item => matchesShutdown(selectionFor(device), item))
      ? { ...device, state: "shutting-down" as const } : device),
  }))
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
  const [bootingDeviceKey, setBootingDeviceKey] = useState<string>()
  const [stream, setStream] = useState<SimulatorStreamInfo>()
  const [streamPhase, setStreamPhase] = useState<"idle" | "booting" | "connecting" | "ready" | "error">("idle")
  const [streamError, setStreamError] = useState<string>()
  const [actionError, setActionError] = useState<string>()
  const [mjpegFailed, setMjpegFailed] = useState(false)
  const [frameSrc, setFrameSrc] = useState<string>()
  const [documentHidden, setDocumentHidden] = useState(() => typeof document !== "undefined" && document.hidden)
  const [streamRetry, setStreamRetry] = useState(0)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failedVideo, setFailedVideo] = useState<string>()
  const [input, setInput] = useState<SimulatorInputConnection>()
  const [screen, setScreen] = useState<SimulatorScreen>()
  const [inputDisconnected, setInputDisconnected] = useState(false)
  const [rotateToLandscape, setRotateToLandscape] = useState<boolean>()
  const [pendingShutdowns, setPendingShutdowns] = useState<SimulatorSelection[]>([])
  const [shutdownError, setShutdownError] = useState<string>()
  const [repairing, setRepairing] = useState(false)
  const [updatingAgentControl, setUpdatingAgentControl] = useState(false)
  const [takingControl, setTakingControl] = useState(false)
  const [userTookControl, setUserTookControl] = useState(false)
  const [localBinding, setLocalBinding] = useState<SimulatorChatBinding>()

  const visibleHosts = useMemo(() => applyPendingShutdowns(hosts, pendingShutdowns), [hosts, pendingShutdowns])
  const hostsRef = useRef(visibleHosts)
  hostsRef.current = visibleHosts
  const clientRef = useRef(client)
  const refreshRequestIdRef = useRef(0)
  const refreshing = useRef(false)
  const selectionOpRef = useRef(0)
  const selectionKey = selection ? `${selection.computerId}:${selection.platform}:${selection.deviceId}` : ""
  const shuttingDown = Boolean(selection && pendingShutdowns.some(item => matchesShutdown(selection, item)))

  useEffect(() => {
    clientRef.current = client
    setPendingShutdowns([])
    return () => { clientRef.current = undefined }
  }, [client])

  useEffect(() => {
    setBootingDeviceKey(undefined)
    return () => { selectionOpRef.current++ }
  }, [client, threadId, selectionKey])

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

  const refreshHosts = useCallback(async (background = false) => {
    if (!client) return false
    const requestId = ++refreshRequestIdRef.current
    const current = () => clientRef.current === client && requestId === refreshRequestIdRef.current
    refreshing.current = true
    setHostsLoading(true)
    if (!background) {
      setHostsError(undefined)
      setShutdownError(undefined)
    }
    try {
      const next = await client.list()
      if (!current()) return false
      setHosts(next)
      return true
    } catch (error) {
      if (current()) setHostsError(errorMessage(error, "Could not load simulators."))
      return false
    } finally {
      if (current()) {
        refreshing.current = false
        setHostsLoading(false)
      }
    }
  }, [client])

  useEffect(() => {
    if (!visible || !client) return
    void refreshHosts()
  }, [visible, client, refreshHosts])

  const selectedHost = useMemo(
    () => selection ? visibleHosts.find(host => host.computerId === selection.computerId) : undefined,
    [visibleHosts, selection],
  )
  const selectedDevice = useMemo(
    () => selectedHost && selection ? selectedHost.devices.find(device => device.id === selection.deviceId) : undefined,
    [selectedHost, selection],
  )
  const hostOffline = Boolean(selectedHost && !selectedHost.online)
  const selectBootedDevice = useEffectEvent((device: SimulatorDevice) => onSelect(selectionFor(device)))

  // Open stream when a device is selected (booting first if needed), and close it on unmount/switch without powering off.
  useEffect(() => {
    setInput(undefined)
    setScreen(undefined)
    setInputDisconnected(false)
    setRotateToLandscape(undefined)
    if (!client || !selection || shuttingDown || hostOffline || !visible || documentHidden) {
      setStream(undefined)
      setStreamPhase("idle")
      setStreamError(undefined)
      setFrameSrc(undefined)
      setMjpegFailed(false)
      return
    }

    let cancelled = false
    let connection: SimulatorInputConnection | undefined
    let ticketId: string | undefined
    let renew: number | undefined
    const { computerId, deviceId, platform } = selection
    setStream(undefined)
    setStreamError(undefined)
    setActionError(undefined)
    setFrameSrc(undefined)
    setMjpegFailed(false)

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
        if (opened.helperRunning && !opened.inputBlocked) {
          connection = client.connectInput(ticketId, config => {
            setScreen(config)
            setInput(connection)
          }, setActionError, () => {
            setInput(undefined)
            setInputDisconnected(platform === "ios")
            setRotateToLandscape(undefined)
          })
        }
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
      connection?.close()
      if (ticketId) void client.closeStream(ticketId).catch(() => {})
    }
  }, [client, selection?.computerId, selection?.deviceId, selection?.platform, threadId, streamRetry, shuttingDown, hostOffline, visible, documentHidden])

  const videoUrl = typeof VideoDecoder === "function" && stream?.h264Url !== failedVideo ? stream?.h264Url : undefined
  useEffect(() => {
    if (videoUrl && canvasRef.current) return playSimulatorVideo(canvasRef.current, videoUrl, () => setFailedVideo(videoUrl))
  }, [videoUrl])
  const useMjpeg = Boolean(!videoUrl && stream?.mjpegUrl && !mjpegFailed)
  const shouldPollFrames = Boolean(visible && !documentHidden && stream?.frameUrl && !videoUrl && !useMjpeg && streamPhase === "ready")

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

  const selectDevice = useCallback(async (target?: SimulatorSelection, boot?: SimulatorDevice) => {
    if (!client || (target && pendingShutdowns.some(item => matchesShutdown(target, item)))) return
    let next = target
    const op = ++selectionOpRef.current
    if (boot) {
      setBootingDeviceKey(`${boot.computerId}:${boot.id}`)
      setHostsError(undefined)
    }
    setShutdownError(undefined)
    try {
      if (boot && boot.state !== "booted") {
        const booted = await client.boot(boot.computerId, boot.id, boot.platform)
        if (op !== selectionOpRef.current) return
        setHosts(current => patchDevice(current, boot.computerId, boot.id, () => booted))
        next = selectionFor(booted)
      }
      if (next) await client.setAgentControl(threadId, false, next)
      else if (effectiveBinding) await client.takeControl(threadId)
      if (op !== selectionOpRef.current) return
      setLocalBinding(undefined)
      onSelect(next)
    } catch (error) {
      if (op !== selectionOpRef.current) return
      if (boot) setHostsError(errorMessage(error, `Could not open ${boot.name}.`))
      else setActionError(errorMessage(error, "Could not change simulator."))
    } finally {
      if (boot && op === selectionOpRef.current) setBootingDeviceKey(undefined)
    }
  }, [client, pendingShutdowns, effectiveBinding, threadId, onSelect])

  const shutdown = useCallback(async () => {
    if (!client || !selection || shuttingDown) return
    const target = { ...selection, deviceName: selection.deviceName ?? selectedDevice?.name }
    selectionOpRef.current++
    setPendingShutdowns(current => [...current, target])
    setShutdownError(undefined)
    setHostsError(undefined)
    setLocalBinding(undefined)
    onSelect(undefined)

    try {
      await client.shutdown(target.computerId, target.deviceId, target.platform)
      if (clientRef.current !== client) return
      if (target.platform === "android") {
        // Refresh the serial-to-AVD mapping. Remove the defunct serial if discovery fails.
        if (!await refreshHosts(true) && clientRef.current === client) {
          setHosts(current => current.map(host => host.computerId !== target.computerId ? host
            : { ...host, devices: host.devices.filter(device => device.id !== target.deviceId) }))
        }
      } else {
        setHosts(current => patchDevice(current, target.computerId, target.deviceId, device => ({ ...device, state: "shutdown" })))
        if (refreshing.current) void refreshHosts(true)
      }
    } catch (error) {
      if (clientRef.current !== client) return
      setShutdownError(`Could not power off ${target.deviceName ?? target.deviceId}. ${errorMessage(error, "Refresh to check its state.")}`)
      void refreshHosts(true)
    } finally {
      setPendingShutdowns(current => current.filter(item => item !== target))
    }
  }, [client, selection, selectedDevice?.name, shuttingDown, onSelect, refreshHosts])

  const { computerId, deviceId, platform } = selection ?? {}
  const sendInput = useCallback(async (action: SimulatorInputAction | SimulatorGesture) => {
    if (!client || !computerId || !deviceId || !platform) return
    try {
      if (action.kind === "touch" || action.kind === "scroll") {
        input?.send(action)
        return
      }
      setActionError(undefined)
      if (platform === "android" && input && (action.kind === "key" || action.kind === "button" || action.kind === "type")) {
        input.send(action)
        return
      }
      if (platform === "ios" && !(action.kind === "button" && action.button === "shake")) {
        if (!input) throw new Error("Simulator input disconnected.")
        input.send(action)
        return
      }
      await client.sendInput(computerId, deviceId, platform, action)
    } catch (error) {
      if (action.kind === "rotate") setRotateToLandscape(undefined)
      setActionError(errorMessage(error, "Input failed."))
    }
  }, [client, computerId, deviceId, platform, input])

  function rotate() {
    const image = canvasRef.current ?? imgRef.current
    if (!screen && !image?.clientWidth) return
    const landscape = !(screen?.landscape ?? (image && image.clientWidth > image.clientHeight))
    setRotateToLandscape(landscape)
    void sendInput({ kind: "rotate", orientation: landscape ? "landscape-left" : "portrait" })
  }

  useEffect(() => {
    if (rotateToLandscape === undefined) return
    if (screen?.landscape === rotateToLandscape) {
      setRotateToLandscape(undefined)
      return
    }
    // Android sends upright frames. Observe the image since the stream URL stays the same.
    const image = canvasRef.current ?? imgRef.current
    const observer = !screen && image ? new ResizeObserver(() => {
      if (image.clientWidth && (image.clientWidth > image.clientHeight) === rotateToLandscape) setRotateToLandscape(undefined)
    }) : undefined
    if (image) observer?.observe(image)
    const timer = window.setTimeout(() => {
      setRotateToLandscape(undefined)
      setActionError("The display didn’t rotate. Check whether the app supports this orientation.")
    }, screen ? 2500 : 6000)
    return () => {
      observer?.disconnect()
      window.clearTimeout(timer)
    }
  }, [rotateToLandscape, screen?.landscape, videoUrl])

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
    hosts: visibleHosts,
    hostsLoading,
    hostsError: shutdownError ?? hostsError,
    enablingHostId,
    bootingDeviceKey,
    selectedHost,
    selectedDevice,
    stream,
    streamPhase,
    streamError,
    actionError: shutdownError ?? actionError,
    useMjpeg,
    activeImageSrc: useMjpeg ? stream?.mjpegUrl : frameSrc,
    markMjpegFailed: () => setMjpegFailed(true),
    imgRef,
    canvasRef,
    videoUrl,
    screen,
    input,
    inputDisconnected,
    rotating: rotateToLandscape !== undefined,
    shuttingDown,
    repairing,
    updatingAgentControl,
    takingControl,
    userTookControl,
    effectiveBinding,
    refreshHosts,
    enableHost,
    bootAndOpen: (device: SimulatorDevice) => selectDevice(selectionFor(device), device),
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
      setShutdownError(undefined)
      setActionError(undefined)
    },
  }
}
