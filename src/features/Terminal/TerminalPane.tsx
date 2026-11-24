import { useWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import { Channel } from "@tauri-apps/api/core"
import { FitAddon } from "@xterm/addon-fit"
import { Terminal } from "@xterm/xterm"
import type { ITheme } from "@xterm/xterm"
import { Add01Icon, Alert02Icon, Cancel01Icon, ReloadIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { DeviceIcon } from "@/components/DeviceIcon"
import { usePreferences } from "@/shared/PreferencesProvider"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { projectName, uid } from "@/features/Sessions"
import { terminalKey } from "./terminalKey"

type TerminalSize = { cols: number; rows: number }
type TerminalEvent = { type: "data"; bytes: number[]; replay: boolean } | { type: "exit"; code?: number | null }
type TerminalAction =
  | { kind: "write"; bytes: number[] }
  | { kind: "resize"; size: TerminalSize }
  | { kind: "detach" | "close" }

const ansi = {
  light: {
    black: "#171717", red: "#a4232e", green: "#146438", yellow: "#754607",
    blue: "#0056a3", magenta: "#713da1", cyan: "#006377", white: "#e5e5e5",
    brightBlack: "#626262", brightRed: "#b52e3b", brightGreen: "#176e43", brightYellow: "#846014",
    brightBlue: "#165fbd", brightMagenta: "#8242a4", brightCyan: "#006d82", brightWhite: "#ffffff",
  },
  dark: {
    black: "#171717", red: "#f47a84", green: "#83d9a2", yellow: "#e7b658",
    blue: "#80b8f6", magenta: "#c095eb", cyan: "#73cad8", white: "#d8d8d8",
    brightBlack: "#808080", brightRed: "#ffa0a0", brightGreen: "#a5e9b8", brightYellow: "#ffd287",
    brightBlue: "#acd3ff", brightMagenta: "#e0b7ff", brightCyan: "#a6e6ef", brightWhite: "#f5f5f5",
  },
} satisfies Record<"light" | "dark", ITheme>

let previousOwner = 0

function nextOwner() {
  const clock = Math.floor((performance.timeOrigin + performance.now()) * 1_000)
  previousOwner = Math.max(clock, previousOwner + 1)
  return previousOwner
}

type Shell = { id: string; cwd?: string; close?: () => Promise<void> }
type TerminalGroup = { shells: Shell[]; active: string }
export type TerminalRoutes = Map<string, TerminalGroup>

export default function TerminalPane({ sessionId, directory, checkout, hide, routes }: {
  sessionId: string; directory: string; checkout: string; hide: () => void; routes: TerminalRoutes
}) {
  const route = JSON.stringify([useWorkspaceAccess().id, directory])
  return <TerminalDock key={route} route={route} sessionId={sessionId} directory={directory} checkout={checkout} hide={hide} routes={routes} />
}

function TerminalDock({ sessionId, directory, checkout, hide, route, routes }: {
  sessionId: string; directory: string; checkout: string; hide: () => void; route: string; routes: TerminalRoutes
}) {
  const { label, remote } = useWorkspaceAccess()
  const [group, setGroup] = useState<TerminalGroup>(() => routes.get(route) ?? {
    shells: [{ id: sessionId }], active: sessionId,
  })
  const [closing, setClosing] = useState(false)
  const [error, setError] = useState("")
  const active = group.shells.find(shell => shell.id === group.active)!
  useEffect(() => { routes.set(route, group) }, [group, route, routes])
  function update(next: TerminalGroup) {
    routes.set(route, next)
    setGroup(next)
  }
  async function close(shell: Shell) {
    setClosing(true)
    setError("")
    try {
      await shell.close?.()
      shell.close = undefined
      const index = group.shells.indexOf(shell)
      const shells = group.shells.filter(item => item !== shell)
      if (shells.length) update({ ...group, shells, active: shell === active ? shells[Math.min(index, shells.length - 1)].id : group.active })
      else {
        const id = uid()
        update({ shells: [{ id }], active: id })
        hide()
      }
    } catch (error) { setError(String(error)) }
    finally { setClosing(false) }
  }

  return <Tabs className="terminal-pane gap-0" data-slot="session-bottom-pane" aria-label="Terminal pane" value={active.id}
    onValueChange={id => { if (!closing) update({ ...group, active: id }) }}>
    <header className="pane-heading terminal-heading">
      <div className="flex min-w-0 items-center gap-1">
        <TabsList aria-label="Terminal tabs" className="min-w-0 overflow-x-auto">
          {group.shells.map((shell, index) => {
            const cwd = shell.cwd ?? checkout
            const name = projectName(cwd)
            return <div key={shell.id} className="terminal-tab" data-active={shell === active || undefined}>
              <TabsTrigger value={shell.id} title={cwd} disabled={closing}><span className="truncate">{name}</span></TabsTrigger>
              <IconButton label={`Close terminal ${index + 1} in ${name}`} disabled={closing} onClick={() => void close(shell)}><Icon icon={Cancel01Icon} /></IconButton>
            </div>
          })}
        </TabsList>
        <IconButton label="New terminal tab" disabled={closing} onClick={() => {
          const shell = { id: uid() }
          update({ shells: [...group.shells, shell], active: shell.id })
        }}><Icon icon={Add01Icon} /></IconButton>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <span className="terminal-device" role="img" aria-label={label(directory)} title={label(directory)} tabIndex={0}><DeviceIcon kind={remote(directory) ? "server" : "computer"} /></span>
        <Button size="xs" variant="ghost" disabled={closing} onClick={hide}>Hide</Button>
      </div>
    </header>
    {error && <p role="alert" className="px-3 text-destructive">{error}</p>}
    <TabsContent key={active.id} value={active.id} className="relative flex min-h-0 flex-col">
      <TerminalShell shell={active} directory={directory} onDirectoryChange={cwd => {
        if (active.cwd === cwd) return
        active.cwd = cwd
        setGroup(current => ({ ...current }))
      }} />
    </TabsContent>
  </Tabs>
}

function TerminalShell({ shell, directory, onDirectoryChange }: { shell: Shell; directory: string; onDirectoryChange: (cwd?: string) => void }) {
  const sessionId = shell.id
  const { invoke } = useWorkspaceAccess()
  const control = (sessionId: string, owner: number, action: TerminalAction) => invoke<void>("terminal_control", {sessionId, owner, action})
  const { preferences, dark } = usePreferences()
  const { terminalFont, terminalScrollback, terminalCursor, terminalBlink } = preferences
  const options = useRef<Pick<Terminal["options"], "theme" | "fontSize" | "scrollback" | "cursorStyle" | "cursorBlink">>({})
  const live = useRef<{ terminal: Terminal; fit: () => void }>(undefined)
  const host = useRef<HTMLDivElement>(null)
  const owner = useRef(0)
  const [revision, setRevision] = useState(0)
  const [status, setStatus] = useState("Opening terminal…")
  const [error, setError] = useState("")
  const [ended, setEnded] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const reportDirectory = useEffectEvent(onDirectoryChange)

  useEffect(() => {
    const style = getComputedStyle(document.documentElement)
    const surface = style.getPropertyValue("--terminal-surface").trim()
    options.current = {
      theme: {
        ...ansi[dark ? "dark" : "light"],
        background: surface,
        foreground: style.getPropertyValue("--foreground").trim(),
        cursor: style.getPropertyValue("--primary").trim(),
        cursorAccent: surface,
        selectionBackground: style.getPropertyValue("--terminal-selection").trim(),
      },
      fontSize: terminalFont, scrollback: terminalScrollback, cursorStyle: terminalCursor, cursorBlink: terminalBlink,
    }
    if (!live.current) return
    Object.assign(live.current.terminal.options, options.current)
    live.current.fit()
  }, [dark, terminalFont, terminalScrollback, terminalCursor, terminalBlink])

  useEffect(() => {
    const element = host.current
    if (!element) return

    const id = nextOwner()
    owner.current = id

    const terminal = new Terminal({ ...options.current, fontFamily: '"Geist Mono Variable", monospace', minimumContrastRatio: 4.5 })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(element)
    terminal.attachCustomKeyEventHandler(event => terminalKey(event, terminal))
    terminal.parser.registerOscHandler(7, data => {
      try {
        const uri = new URL(data)
        if (uri.protocol === "file:") reportDirectory(decodeURIComponent(uri.pathname))
      } catch { /* Keep the last directory when the shell reports an invalid URI. */ }
      return true
    })

    let disposed = false
    let attached = false
    let ready = false
    let exited = false
    let replaying = false
    let frame = 0
    let attachment: Promise<void> | undefined
    let writes = Promise.resolve()
    const report = (error: unknown) => { if (!disposed) setError(String(error)) }

    const output = new Channel<TerminalEvent>((event) => {
      if (disposed) return
      if (event.type === "data") {
        if (event.replay) replaying = true
        terminal.write(Uint8Array.from(event.bytes), event.replay ? () => { replaying = false } : undefined)
        return
      }
      exited = true
      setEnded(true)
      setStatus(event.code == null ? "Shell exited" : `Shell exited (${event.code})`)
      terminal.options.disableStdin = true
    })

    function send(bytes: number[]) {
      const target = attachment
      if (!target || exited || replaying) return
      writes = writes.then(() => target)
        .then(() => disposed || !ready ? undefined : control(sessionId, id, { kind: "write", bytes }))
        .catch(report)
    }

    const encoder = new TextEncoder()
    const input = terminal.onData((data) => send(Array.from(encoder.encode(data))))
    const binary = terminal.onBinary((data) => send(Array.from(data, (byte) => byte.charCodeAt(0))))
    const resize = terminal.onResize((size) => {
      if (ready && !exited) void control(sessionId, id, { kind: "resize", size }).catch(report)
    })

    function scheduleFit() {
      if (disposed || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const size = fit.proposeDimensions()
        if (!size || !Number.isFinite(size.cols) || !Number.isFinite(size.rows)) return
        fit.fit()
        if (attachment) return
        attachment = invoke<void>("terminal_attach", { sessionId, directory, owner: id, size, output })
          .then(() => {
            attached = true
            if (disposed) return
            ready = true
            if (!exited) {
              setStatus("")
              void control(sessionId, id, { kind: "resize", size: { cols: terminal.cols, rows: terminal.rows } }).catch(report)
            }
          })
          .catch((error: unknown) => {
            report(error)
            if (!disposed) setStatus("")
          })
        shell.close = () => attachment!.then(() => attached ? control(sessionId, id, { kind: "close" }) : undefined)
      })
    }

    const observer = new ResizeObserver(scheduleFit)
    observer.observe(element)
    scheduleFit()
    void document.fonts.ready.then(scheduleFit)
    live.current = { terminal, fit: scheduleFit }

    return () => {
      disposed = true
      observer.disconnect()
      cancelAnimationFrame(frame)
      live.current = undefined
      input.dispose()
      binary.dispose()
      resize.dispose()
      terminal.dispose()
      if (attachment) void attachment.then(() => control(sessionId, id, { kind: "detach" })).catch(() => {})
    }
  }, [shell, sessionId, directory, revision, invoke])

  async function restart() {
    setRestarting(true)
    try {
      await control(sessionId, owner.current, { kind: "close" })
      onDirectoryChange(undefined)
      setStatus("Opening terminal…")
      setEnded(false)
      setError("")
      setRevision((value) => value + 1)
    } catch (error) {
      setError(String(error))
    } finally {
      setRestarting(false)
    }
  }

  return (
    <>
      {(status || ended || error) && <div className={status && !ended && !error ? "absolute top-1 end-3 z-10 rounded bg-muted px-2" : "flex min-w-0 items-center gap-1 px-2"}>
        {status && <span className="truncate px-1 text-xs text-muted-foreground" role="status">{status}</span>}
        {(ended || error) && <Button variant="ghost" size="sm" type="button" onClick={restart} disabled={restarting}><Icon icon={ReloadIcon} data-icon="inline-start" /> Restart</Button>}
      </div>}
      {error && <Alert variant="destructive" className="pane-alert"><Icon icon={Alert02Icon} /><AlertTitle>Terminal error</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      <div ref={host} className="terminal-host" aria-label="Project shell" />
    </>
  )
}
