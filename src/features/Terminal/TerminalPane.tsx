import "@xterm/xterm/css/xterm.css"
import styles from "./TerminalPane.module.css"
import { localWorkspaceAccess, useWorkspaceAccess } from "@/features/Hub"
import { Channel, isTauri } from "@tauri-apps/api/core"
import { FitAddon } from "@xterm/addon-fit"
import { Terminal } from "@xterm/xterm"
import type { ITheme } from "@xterm/xterm"
import { Alert02Icon, Cancel01Icon, ReloadIcon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { DeviceIcon } from "@/components/DeviceIcon"
import { useWorkspacePreferences } from "@/shared/PreferencesProvider"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { projectName, uid } from "@/features/Sessions"
import type { FileRoot } from "@/features/Sessions"
import { ProjectRoots, sameFileRoot } from "@/features/Workbench"
import { closeShell, type ShellTab, type TerminalTabs } from "./terminalTabs"
import type { WorkspaceAccess } from "@/shared/hosts"
import { terminalKey } from "./terminalKey"
import { TerminalSourceChoices, TerminalSourceMenu, type TerminalSource, type TerminalSourceOption } from "./TerminalSourceMenu"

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

function nextOwner(saved = 0) {
  const clock = Math.floor((performance.timeOrigin + performance.now()) * 1_000)
  previousOwner = Math.max(clock, previousOwner + 1, saved + 1)
  return previousOwner
}

export default function TerminalPane({ setup, activeRoot, activeAvailable, hide, tabs, edit, closeAccess }: {
  closeAccess: (root: FileRoot) => WorkspaceAccess | undefined
  setup?: import("@/shared/runtime").SetupView
  activeRoot?: FileRoot; activeAvailable: boolean; hide: () => void; tabs: TerminalTabs
  edit: (update: (current: TerminalTabs) => TerminalTabs) => void
}) {
  const workspace = useWorkspaceAccess()
  const project = useContext(ProjectRoots)
  const options = (project?.roots ?? []).map((root): TerminalSourceOption => {
    const current = sameFileRoot(root, activeRoot)
    const computer = project?.nameFor(root) ?? root.computerId
    const access = isTauri() && root.computerId === "local" ? localWorkspaceAccess : project?.accessFor(root) ?? (current ? workspace : undefined)
    const available = access && (!current || activeAvailable) && !project?.offline(root)
    return { root, computer, source: available ? { root, computer, access, directory: root.directory } : undefined }
  })
  // A multi-folder project asks which folder to open instead of guessing from the selected checkout.
  const choosing = options.length > 1
  const initialSource = choosing ? undefined : options.find(option => sameFileRoot(option.root, activeRoot))?.source
  const [error, setError] = useState("")
  const shells = tabs.shells ?? []
  const [backgroundSetup, setBackgroundSetup] = useState<string>()
  const selected = setup && backgroundSetup !== setup.attempt ? setup : undefined
  const active = selected ? undefined : shells.find(shell => shell.id === tabs.active)
  const accessFor = (tab: ShellTab) => options.find(option => sameFileRoot(tab.root, option.root))?.source?.access
  const attachments = useRef(new Map<string, Promise<number>>())
  const closingTabs = useRef(new Set<string>())
  const pane = useRef<HTMLDivElement>(null)
  const focusSelectedTab = useRef(false)
  const activeAccess = active && accessFor(active)
  useEffect(() => {
    if (!tabs.visible || tabs.shells?.length || !initialSource) return
    const tab = { id: uid(), root: initialSource.root, computer: initialSource.computer }
    edit(current => current.shells?.length || !current.visible ? current : { ...current, shells: [tab], active: tab.id })
  }, [edit, initialSource, tabs.shells, tabs.visible])

  function open(source: TerminalSource) {
    const tab = { id: uid(), root: source.root, computer: source.computer }
    edit(current => ({ ...current, shells: [...current.shells ?? [], tab], active: tab.id }))
  }
  function changeTab(id: string, patch: Partial<ShellTab>) {
    edit(current => current.shells?.some(tab => tab.id === id) ? { ...current,
      shells: current.shells.map(tab => tab.id === id && (patch.owner === undefined || patch.owner >= (tab.owner ?? 0)) ? { ...tab, ...patch } : tab),
    } : current)
  }
  async function close(tab: ShellTab, restoreFocus = false) {
    if (closingTabs.current.has(tab.id)) return
    closingTabs.current.add(tab.id)
    setError("")
    const pending = attachments.current.get(tab.id)
    attachments.current.delete(tab.id)
    const access = closeAccess(tab.root)
    const previousIndex = shells.findIndex(shell => shell.id === tab.id)
    focusSelectedTab.current = restoreFocus && Boolean(pane.current?.contains(document.activeElement))
    edit(current => {
      const previous = current.shells ?? []
      const index = previous.findIndex(shell => shell.id === tab.id)
      if (index < 0) return current
      const remaining = previous.filter(shell => shell.id !== tab.id)
      const next = remaining[Math.min(index, remaining.length - 1)]
      return { ...current, shells: remaining, active: current.active === tab.id ? next?.id : current.active, visible: Boolean(remaining.length) }
    })
    let owner = tab.owner
    try {
      owner = await pending ?? tab.owner
      await closeShell({ ...tab, owner }, access)
    } catch (error) {
      // Restore the tab so a shell that failed to close isn't silently lost.
      closingTabs.current.delete(tab.id)
      edit(current => {
        const previous = current.shells ?? []
        if (previous.some(shell => shell.id === tab.id)) return current
        const next = [...previous]
        next.splice(Math.min(Math.max(previousIndex, 0), next.length), 0, { ...tab, owner })
        return { ...current, shells: next, active: current.active ?? tab.id, visible: true }
      })
      setError(String(error))
    } finally {
      closingTabs.current.delete(tab.id)
    }
  }

  useLayoutEffect(() => {
    if (!focusSelectedTab.current) return
    focusSelectedTab.current = false
    pane.current?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')?.focus()
  }, [active?.id])

  const closeFromMenu = useEffectEvent((event: Event) => {
    if (event.defaultPrevented || (event as CustomEvent<boolean>).detail || !pane.current?.contains(document.activeElement)) return
    event.preventDefault()
    if (active) void close(active, true)
    else hide()
  })
  useEffect(() => {
    window.addEventListener("helios-close-workbench", closeFromMenu)
    return () => window.removeEventListener("helios-close-workbench", closeFromMenu)
  }, [])

  function shortcut(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.altKey || event.nativeEvent.isComposing || !event.currentTarget.contains(event.target as Node)) return
    const key = event.key.toLowerCase()
    const control = event.ctrlKey && !event.metaKey
    const command = event.metaKey && !event.ctrlKey
    const cycle = control && key === "tab"
    const closeActive = !event.shiftKey && (control && key === "d" || command && key === "w")
    if (!cycle && !closeActive) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (closeActive) {
      if (active) void close(active, true)
      else hide()
    } else if (active && shells.length > 1) {
      const index = shells.indexOf(active)
      const offset = event.shiftKey ? -1 : 1
      focusSelectedTab.current = true
      edit(current => ({ ...current, active: shells[(index + offset + shells.length) % shells.length].id }))
    }
  }

  return <Tabs ref={pane} data-workspace-focus tabIndex={-1} className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-sidebar gap-0" data-slot="session-bottom-pane" aria-label="Terminal pane" value={selected?.attempt ?? active?.id ?? ""}
    onKeyDownCapture={shortcut}
    // Clicking the pane's header or empty space moves no focus, so Command+W would reach the window. Keep focus in the pane.
    onPointerDownCapture={event => { if (event.currentTarget.contains(event.target as Node) && !pane.current?.contains(document.activeElement)) pane.current?.focus({ preventScroll: true }) }}
    onValueChange={id => { if (id === setup?.attempt) return setBackgroundSetup(undefined); setBackgroundSetup(setup?.attempt); edit(current => ({ ...current, active: id })) }}>
    <header className="flex min-h-(--header-height) shrink-0 items-center justify-between gap-[7px] px-2">
      <div className="flex min-w-0 items-center gap-1">
        <TabsList aria-label="Terminal tabs" className="min-w-0 overflow-x-auto">
          {setup && <TabsTrigger value={setup.attempt} title={setup.directory}>Setup · {setup.computerId}</TabsTrigger>}
          {shells.map((shell, index) => {
            const cwd = shell.cwd ?? shell.root.directory
            const name = projectName(cwd)
            const computer = shell.computer
            return <div key={shell.id} className="flex max-w-64 shrink-0 items-center rounded-full hover:bg-muted data-active:bg-accent data-active:text-accent-foreground" data-active={shell === active || undefined}>
              <TabsTrigger className="min-w-0 flex-1 bg-transparent! pe-1 focus-visible:underline focus-visible:underline-offset-[3px]"
                value={shell.id} aria-label={`${name} on ${computer}`} title={`${cwd} · ${computer}`}>
                <span className="truncate">{name}</span>
                <span className="max-w-1/2 shrink-0 truncate text-muted-foreground">{computer}</span>
              </TabsTrigger>
              <IconButton className="me-[3px] size-6 rounded-full [&>svg]:size-3.5" label={`Close terminal ${index + 1} in ${name} on ${computer}`} onClick={() => void close(shell)}><Icon icon={Cancel01Icon} /></IconButton>
            </div>
          })}
        </TabsList>
        <TerminalSourceMenu options={options} open={open} />
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {active && <span className="grid size-7 place-items-center text-muted-foreground" role="img" aria-label={active.computer} title={active.computer} tabIndex={0}><DeviceIcon computerId={active.root.computerId} kind={active.root.computerId === "local" ? "computer" : "server"} /></span>}
        <Button size="xs" variant="ghost" onClick={hide}>Hide</Button>
      </div>
    </header>
    {error && <p role="alert" className="px-3 text-destructive">{error}</p>}
    {selected ? <TabsContent value={selected.attempt} className="min-h-0 overflow-auto bg-(--terminal-surface) p-2">
      <pre className="whitespace-pre-wrap text-xs">{selected.directory} $ {selected.setup}{"\n"}{selected.output}</pre>
    </TabsContent> : active ? <TabsContent key={active.id} value={active.id} className="relative flex min-h-0 flex-col">
      {activeAccess ? <TerminalShell tab={active} access={activeAccess} update={patch => changeTab(active.id, patch)}
        canAttach={id => !closingTabs.current.has(id)} onAttach={ready => { attachments.current.set(active.id, ready) }} /> : <p role="status">Reconnect {active.computer} to use this terminal.</p>}

    </TabsContent> : choosing ? <TerminalSourceChoices options={options} open={open} />
      : <p className="px-3 py-2 text-sm text-muted-foreground" role="status">
        {initialSource ? "Opening terminal…" : options.some(option => option.source) ? "Choose a folder for the terminal." : "No terminal folders are available."}
      </p>}
  </Tabs>
}

function TerminalShell({ tab, access: { invoke }, update, onAttach, canAttach }: {
  tab: ShellTab; access: WorkspaceAccess; update: (patch: Partial<ShellTab>) => void; onAttach: (ready: Promise<number>) => void; canAttach: (id: string) => boolean
}) {
  const sessionId = tab.id
  const directory = tab.root.directory
  const control = (sessionId: string, owner: number, action: TerminalAction) => invoke<void>("terminal_control", {sessionId, pinned: true, owner, action})
  const { preferences, dark, colorThemeId } = useWorkspacePreferences()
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
  const reportDirectory = useEffectEvent((cwd: string) => { if (cwd !== tab.cwd) update({ cwd }) })
  const attachmentState = useEffectEvent(() => ({ resumeOnly: Boolean(tab.attached), previousOwner: tab.owner, command: tab.command }))
  const mayAttach = useEffectEvent(canAttach)
  const record = useEffectEvent(update)
  const connecting = useEffectEvent(onAttach)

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
  }, [dark, colorThemeId, terminalFont, terminalScrollback, terminalCursor, terminalBlink])

  useEffect(() => {
    const element = host.current
    if (!element) return

    const id = nextOwner(attachmentState().previousOwner)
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
    let ready = false
    let exited = false
    let replaying = 0
    let frame = 0
    let attachment: Promise<void> | undefined
    const report = (error: unknown) => { if (!disposed) setError(String(error)) }

    const onmessage = (event: TerminalEvent) => {
      if (disposed) return
      if (event.type === "data") {
        if (event.replay) replaying++
        terminal.write(Uint8Array.from(event.bytes), event.replay ? () => { replaying-- } : undefined)
        return
      }
      exited = true
      record({ owner: id, unavailable: true })
      setEnded(true)
      setStatus(event.code == null ? "Shell exited" : `Shell exited (${event.code})`)
      terminal.options.disableStdin = true
    }
    const output = isTauri() ? new Channel<TerminalEvent>(onmessage) : { onmessage }

    // Keystrokes typed while a write is in flight go out together, so a slow link does not queue one request per key.
    let queued: number[] = []
    let flushing = false
    function send(bytes: number[]) {
      if (!attachment || exited || replaying) return
      queued.push(...bytes)
      if (flushing) return
      flushing = true
      void (async () => {
        try {
          await attachment
          while (queued.length && !disposed && ready && !exited) {
            await control(sessionId, id, { kind: "write", bytes: queued.splice(0, 65_536) })
          }
        } catch (error) {
          queued = []
          report(error)
        } finally { flushing = false }
      })()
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
        if (attachment || !mayAttach(sessionId)) return
        const { resumeOnly, previousOwner } = attachmentState()
        if (!previousOwner || (!resumeOnly && tab.root.computerId !== "local")) record({ owner: id, attached: true })
        attachment = invoke<void>("terminal_attach", { sessionId, pinned: true, previousOwner, resumeOnly, directory, owner: id, size, output })
          .then(() => {
            record({ owner: id, attached: true, unavailable: exited || undefined })
            if (disposed) return
            ready = true
            if (!exited) {
              setStatus("")
              const { command } = attachmentState()
              if (command) {
                // Clear at dispatch. A disposed attachment leaves the command pending, and an uncertain write is never replayed.
                record({ command: undefined })
                void control(sessionId, id, { kind: "write", bytes: Array.from(encoder.encode(command + "\r")) }).catch(report)
              }
              void control(sessionId, id, { kind: "resize", size: { cols: terminal.cols, rows: terminal.rows } }).catch(report)
            }
          })
          .catch((error: unknown) => {
            owner.current = previousOwner ?? id
            report(error)
            if (!disposed) {
              record({ unavailable: true })
              setStatus("")
            }
          })
        connecting(attachment.then(() => owner.current))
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
      if (attachment && mayAttach(sessionId)) void attachment.then(() => control(sessionId, id, { kind: "detach" })).catch(() => {})
    }
  }, [sessionId, directory, revision, invoke])

  async function restart() {
    setRestarting(true)
    try {
      await control(sessionId, owner.current, { kind: "close" })
      update({ cwd: undefined, attached: false })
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
      {error && <Alert variant="destructive" className="mx-1.5 my-1 w-auto"><Icon icon={Alert02Icon} /><AlertTitle>Terminal error</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      <div ref={host} className={`${styles.terminalHost} isolate mx-2 mb-2 min-h-0 min-w-0 flex-1 overflow-hidden rounded-md bg-(--terminal-surface) [clip-path:inset(0_round_var(--radius-md))]`} aria-label="Project shell" />
    </>
  )
}
