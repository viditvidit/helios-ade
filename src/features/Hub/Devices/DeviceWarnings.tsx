import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Alert02Icon } from "@hugeicons/core-free-icons"
import { DropdownMenu } from "radix-ui"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Icon } from "@/components/ui/icon"
import { projectName } from "@/features/Sessions"
import type { HubClient } from "../client"
import type { DeviceCatalog } from "@/shared/devices"
import {
  DEVICE_HEALTH_POLL_MS,
  evaluateHealthSnapshot,
  formatBytes,
  formatReadingAge,
  hiddenWarningKey,
  isDiskAlmostFull,
  isWarningHidden,
  type DeviceHealthSnapshot,
  type DeviceWarning,
  type HiddenDeviceWarnings,
} from "@/shared/deviceWarnings"
import { saveShared, watchShared } from "@/shared/sharedStorage"
import { cn } from "@/lib/utils"

export type WarningChatTarget = {
  title: string
  project?: string
  active: boolean
  open: () => void
  stop: () => Promise<void>
}

export type WarningTerminalTarget = {
  label: string
  open: () => void
  stop: () => Promise<void>
}

type DeviceWarningsContextValue = {
  visibleWarningsFor: (hostId: string) => DeviceWarning[]
  openWarning: (hostId: string, name?: string) => void
}

const DeviceWarningsContext = createContext<DeviceWarningsContextValue | undefined>(undefined)

const hiddenStorageKey = "helios.hidden-device-warnings.v1"

function readHidden(): HiddenDeviceWarnings {
  try {
    const parsed = JSON.parse(localStorage.getItem(hiddenStorageKey) ?? "{}")
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    const out: HiddenDeviceWarnings = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value)) out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

type Readings = Record<string, DeviceHealthSnapshot>
function catalogReadings(catalog?: DeviceCatalog): Readings {
  return Object.fromEntries(catalog?.devices.flatMap(device => device.health ? [[device.hostId, device.health]] : []) ?? [])
}

export function DeviceWarningsProvider({
  devices,
  client,
  computerName,
  resolveChat,
  resolveTerminal,
  openWorktrees,
  children,
}: {
  devices?: DeviceCatalog
  client?: Pick<HubClient, "api">
  computerName: (hostId: string) => string
  resolveChat: (threadId: string) => WarningChatTarget | undefined
  resolveTerminal: (sessionId: string) => WarningTerminalTarget | undefined
  openWorktrees: () => void
  children: ReactNode
}) {
  const [hidden, setHidden] = useState<HiddenDeviceWarnings>(readHidden)
  const savedHidden = useRef<HiddenDeviceWarnings | undefined>(undefined)
  const initial = useMemo(() => ({ health: catalogReadings(devices), now: Date.now() }), [devices])
  const [sample, setSample] = useState<{ source: DeviceCatalog; health: Readings; now: number }>()
  const latest = useRef<{ source: DeviceCatalog; health: Readings } | undefined>(undefined)
  const [opened, setOpened] = useState<{ hostId: string; name?: string }>()
  const [stopping, setStopping] = useState<string>()
  const [actionError, setActionError] = useState("")

  useLayoutEffect(() => {
    if (savedHidden.current === hidden) return
    try {
      savedHidden.current = saveShared(hiddenStorageKey, savedHidden.current, hidden, readHidden)
      if (savedHidden.current !== hidden) setHidden(savedHidden.current)
    } catch { /* Keep in-memory hidden state if storage is unavailable. */ }
  }, [hidden])

  useEffect(() => watchShared(hiddenStorageKey, () => {
    savedHidden.current = readHidden()
    setHidden(savedHidden.current)
  }), [])

  useEffect(() => {
    if (!devices?.devices.length || !client) return
    let cancelled = false, pending = false
    const tick = async () => {
      if (document.hidden || pending) return
      pending = true
      const fresh = await client.api<Readings>("/devices/health").catch(() => undefined)
      pending = false
      if (cancelled || document.hidden) return
      const now = Date.now()
      if (fresh) latest.current = { source: devices, health: fresh }
      const health = latest.current?.source === devices ? latest.current.health : initial.health
      setSample(previous => {
        const last = previous?.source === devices ? previous : initial
        if (!opened && devices.devices.every(({ hostId }) => {
          const before = evaluateHealthSnapshot(last.health[hostId], last.now).warnings
          const after = evaluateHealthSnapshot(health[hostId], now).warnings
          return JSON.stringify(before) === JSON.stringify(after)
        })) return previous
        return { source: devices, health, now }
      })
    }
    if (opened) void tick()
    const timer = setInterval(tick, DEVICE_HEALTH_POLL_MS)
    document.addEventListener("visibilitychange", tick)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [devices, client, opened, initial])

  const { now, health } = sample && sample.source === devices ? sample : initial
  const healthFor = useCallback((hostId: string) => evaluateHealthSnapshot(health[hostId], now), [health, now])

  const visibleWarningsFor = useCallback((hostId: string): DeviceWarning[] => {
    if (hostId === "local") return []
    return healthFor(hostId).warnings.filter(warning => !isWarningHidden(hidden, hostId, warning))
  }, [healthFor, hidden])

  const openWarning = useCallback((hostId: string, name?: string) => {
    setActionError("")
    setOpened({ hostId, name })
  }, [])

  const hideWarning = useCallback((hostId: string, warning: DeviceWarning) => {
    const next = { ...hidden, [hiddenWarningKey(hostId, warning.kind)]: warning.since }
    setHidden(next)
    const remaining = healthFor(hostId).warnings.filter(item => !isWarningHidden(next, hostId, item))
    if (!remaining.length) setOpened(current => current?.hostId === hostId ? undefined : current)
  }, [healthFor, hidden])

  const value = useMemo<DeviceWarningsContextValue>(() => ({
    visibleWarningsFor,
    openWarning,
  }), [visibleWarningsFor, openWarning])

  const activeHostId = opened?.hostId
  const activeDevice = devices?.devices.find(device => device.hostId === activeHostId)
  const activeName = activeHostId ? (opened?.name || computerName(activeHostId)) : ""
  const activeHealth = activeHostId ? healthFor(activeHostId) : undefined
  const activeWarnings = activeHostId ? visibleWarningsFor(activeHostId) : []

  async function runStop(key: string, fn: () => Promise<void>) {
    if (stopping) return
    setStopping(key)
    setActionError("")
    try {
      await fn()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error))
    } finally {
      setStopping(undefined)
    }
  }

  return <DeviceWarningsContext.Provider value={value}>
    {children}
    <Dialog open={Boolean(activeHostId)} onOpenChange={open => { if (!open) { setOpened(undefined); setActionError("") } }}>
      <DialogContent className="max-w-lg">
        {activeHostId && activeHealth && <DeviceWarningDetails
          stopShell={client && devices && activeDevice?.status === "connected" ? async (sessionId, owner) => {
            const catalog = await client.api<DeviceCatalog>("/devices/terminal/stop", { hostId: activeHostId, sessionId, owner })
            const health = catalogReadings(catalog)
            latest.current = { source: devices, health }
            setSample({ source: devices, health, now: Date.now() })
          } : undefined}
          name={activeName}
          health={activeHealth}
          warnings={activeWarnings}
          now={now}
          stopping={stopping}
          error={actionError}
          onHide={warning => hideWarning(activeHostId, warning)}
          onStop={runStop}
          onClose={() => setOpened(undefined)}
          resolveChat={resolveChat}
          resolveTerminal={resolveTerminal}
          openWorktrees={() => { setOpened(undefined); openWorktrees() }}
        />}
      </DialogContent>
    </Dialog>
  </DeviceWarningsContext.Provider>
}

function DeviceWarningDetails({
  stopShell,
  name,
  health,
  warnings,
  now,
  stopping,
  error,
  onHide,
  onStop,
  onClose,
  resolveChat,
  resolveTerminal,
  openWorktrees,
}: {
  stopShell?: (sessionId: string, owner: number) => Promise<void>
  name: string
  health: DeviceHealthSnapshot
  warnings: DeviceWarning[]
  now: number
  stopping?: string
  error: string
  onHide: (warning: DeviceWarning) => void
  onStop: (key: string, fn: () => Promise<void>) => Promise<void>
  onClose: () => void
  resolveChat: (threadId: string) => WarningChatTarget | undefined
  resolveTerminal: (sessionId: string) => WarningTerminalTarget | undefined
  openWorktrees: () => void
}) {
  const reading = health.reading
  const stale = health.freshness === "stale"
  const missing = health.freshness === "missing" || !reading
  const readingTime = health.receivedAt !== undefined ? new Date(health.receivedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" }) : undefined
  const readingAge = health.receivedAt !== undefined ? formatReadingAge(health.receivedAt, now) : undefined
  const hasDiskWarning = warnings.some(warning => warning.kind === "disk") || Boolean(reading?.disks?.some(isDiskAlmostFull))
  const processes = reading?.processes

  return <>
    <DialogHeader>
      <DialogTitle>{name}</DialogTitle>
      <DialogDescription className="flex flex-wrap items-center gap-2">
        {missing ? "Readings unknown." : stale ? <>
          <Badge variant="neutral">Old reading</Badge>
          <span>Last reading at {readingTime} ({readingAge}) — not current.</span>
        </> : <span>Reading at {readingTime} ({readingAge})</span>}
      </DialogDescription>
    </DialogHeader>

    <div className="flex flex-col gap-4 text-sm">
      {warnings.length > 0 && <ul className="flex flex-col gap-1.5" aria-label={`Active warnings for ${name}`}>
        {warnings.map(warning => <li key={warning.kind} className="flex items-center justify-between gap-2">
          <Badge variant={warning.stale ? "neutral" : "warning"}>
            <Icon icon={Alert02Icon} className={warning.stale ? "text-(--attention)" : undefined} />
            <span>{warning.label}{warning.stale ? " (old)" : ""}</span>
          </Badge>
          <Button type="button" size="xs" variant="ghost" aria-label={`Hide ${warning.label} warning for ${name}`}
            onClick={() => onHide(warning)}>Hide</Button>
        </li>)}
      </ul>}

      <div className="rounded-lg border bg-(--settings-surface) divide-y divide-border" aria-label="Device readings">
        <div className="flex items-baseline justify-between gap-3 px-3 py-2">
          <span className="text-muted-foreground">Memory</span>
          <span className="text-right tabular-nums">
            {reading?.memory ? <>
              {formatBytes(reading.memory.availableBytes)} available of {formatBytes(reading.memory.totalBytes)} ({Math.round((reading.memory.availableBytes / reading.memory.totalBytes) * 100)}%)
              {reading.memory.cgroupLimited && <span className="text-xs text-muted-foreground"> · cgroup limit</span>}
              {stale && <span className="text-xs text-muted-foreground"> · old</span>}
            </> : <span className="text-muted-foreground">Unknown</span>}
          </span>
        </div>

        <div className="flex flex-col gap-1.5 px-3 py-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-muted-foreground">Disk</span>
            {!reading?.disks?.length && <span className="text-muted-foreground">Unknown</span>}
          </div>
          {reading?.disks && reading.disks.length > 0 && <ul className="flex flex-col gap-1">
            {reading.disks.map(disk => {
              const full = isDiskAlmostFull(disk)
              const locations = [
                ...disk.paths.map(path => projectName(path)),
                ...(disk.includesHeliosData ? ["Helios data"] : []),
              ]
              return <li key={disk.mount} className="flex items-baseline justify-between gap-3 text-xs">
                <span className="min-w-0 truncate text-muted-foreground" title={[disk.mount, ...disk.paths].join(" · ")}>
                  <span className="text-foreground">{disk.mount}</span>
                  {locations.length > 0 && ` · ${locations.join(", ")}`}
                </span>
                <span className={cn("shrink-0 tabular-nums", full && !stale && "font-medium text-(--attention)")}>
                  {formatBytes(disk.freeBytes)} free of {formatBytes(disk.totalBytes)} ({Math.round((disk.freeBytes / disk.totalBytes) * 100)}%)
                  {stale && " · old"}
                </span>
              </li>
            })}
          </ul>}
          {hasDiskWarning && <div className="pt-1">
            <Button type="button" size="xs" variant="outline" aria-label="Open Settings → Worktrees" onClick={openWorktrees}>
              Settings → Worktrees
            </Button>
          </div>}
        </div>

        <div className="flex items-baseline justify-between gap-3 px-3 py-2">
          <span className="text-muted-foreground">Load</span>
          <span className="text-right tabular-nums">
            {reading?.load ? <>
              {(reading.load.load1 / reading.load.cpus).toFixed(2)}× ({reading.load.load1.toFixed(2)} across {reading.load.cpus} {reading.load.cpus === 1 ? "CPU" : "CPUs"})
              {stale && <span className="text-xs text-muted-foreground"> · old</span>}
            </> : <span className="text-muted-foreground">Unknown</span>}
          </span>
        </div>
      </div>

      <section className="flex flex-col gap-2" aria-label="Memory by Helios chat and terminal">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-xs font-medium text-muted-foreground">
            Helios chats and terminals using the most memory{stale ? " (old reading)" : ""}
          </h4>
        </div>
        {!reading || processes === undefined ? <p className="text-xs text-muted-foreground">Unknown</p>
          : !processes.length ? <p className="text-xs text-muted-foreground">No active Helios chats or terminals in this reading.</p>
          : <ul className="max-h-56 divide-y divide-border overflow-auto rounded-lg border bg-(--settings-surface)">
            {processes.map(item => {
              const key = `${item.kind}:${item.id}`
              const chat = item.kind === "run" && item.threadId ? resolveChat(item.threadId) : undefined
              const terminal = item.kind === "terminal" ? resolveTerminal(item.id) : undefined
              const stop = terminal?.stop ?? (item.kind === "terminal" && item.owner !== undefined && !stale && stopShell
                ? () => stopShell(item.id, item.owner!) : undefined)
              const title = item.kind === "run"
                ? (chat?.title || projectName(item.directory))
                : (terminal?.label || projectName(item.directory))
              const subtitle = item.kind === "run"
                ? ["Chat", chat?.project, item.shared ? "shared process" : undefined].filter(Boolean).join(" · ")
                : `Terminal · ${item.directory}`
              const busy = stopping === key
              return <li key={key} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{title}</span>
                  <span className="truncate text-xs text-muted-foreground" title={subtitle}>{subtitle}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatBytes(item.rssBytes)}</span>
                <div className="flex shrink-0 items-center gap-1">
                  {chat && <Button type="button" size="xs" variant="outline" aria-label={`Open chat ${title}`}
                    onClick={() => { onClose(); chat.open() }}>Open</Button>}
                  {chat?.active && <Button type="button" size="xs" variant="ghost" disabled={Boolean(stopping)}
                    aria-label={`Stop chat ${title}`} onClick={() => void onStop(key, chat.stop)}>{busy ? "Stopping…" : "Stop"}</Button>}
                  {terminal && <Button type="button" size="xs" variant="outline" aria-label={`Open terminal ${title}`}
                    onClick={() => { onClose(); terminal.open() }}>Open</Button>}
                  {stop && <Button type="button" size="xs" variant="ghost" disabled={Boolean(stopping)}
                    aria-label={`Stop terminal ${title}`} onClick={() => void onStop(key, stop)}>{busy ? "Stopping…" : "Stop"}</Button>}
                </div>
              </li>
            })}
          </ul>}
      </section>

      {error && <p role="alert" className="wrap-anywhere text-xs text-destructive">{error}</p>}
    </div>
  </>
}

export function DeviceWarnings({
  hostId,
  computerName,
  layout = "inline",
  className,
}: {
  hostId: string
  computerName: string
  layout?: "inline" | "menu"
  className?: string
}) {
  const context = useContext(DeviceWarningsContext)
  if (!context || !hostId || hostId === "local") return null
  const warnings = context.visibleWarningsFor(hostId)
  if (!warnings.length) return null

  if (layout === "menu") {
    return <>
      {warnings.map(warning => <DropdownMenu.Item
        key={warning.kind}
        className={cn("text-xs", className)}
        aria-label={`${computerName} · ${warning.label}${warning.stale ? " (old reading)" : ""} — view details`}
        onSelect={() => context.openWarning(hostId, computerName)}
      >
        <Icon icon={Alert02Icon} className="size-3.5 shrink-0 text-(--attention)" />
        <span className="min-w-0 flex-1 truncate text-(--attention)">{warning.label}{warning.stale ? " (old)" : ""}</span>
        <span className="shrink-0 text-[11px] text-muted-foreground in-[[data-highlighted]]:text-inherit">Details</span>
      </DropdownMenu.Item>)}
    </>
  }

  return <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
    {warnings.map(warning => <button
      key={warning.kind}
      type="button"
      onClick={() => context.openWarning(hostId, computerName)}
      aria-label={`${warning.label} on ${computerName}${warning.stale ? " (old reading)" : ""} — view details`}
      className={cn(
        "inline-flex min-h-6 shrink-0 cursor-pointer items-center gap-1 rounded-[var(--radius-pill)] px-2 py-0.5 text-[11px]/[16px] font-medium whitespace-nowrap transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
        warning.stale ? "bg-secondary text-muted-foreground" : "bg-(--attention-background) text-(--attention)",
      )}
    >
      <Icon icon={Alert02Icon} className={cn("size-3 shrink-0", warning.stale && "text-(--attention)")} />
      <span>{warning.label}{warning.stale ? " (old)" : ""}</span>
    </button>)}
  </span>
}
