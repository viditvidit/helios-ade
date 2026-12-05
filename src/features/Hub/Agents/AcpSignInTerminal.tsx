import "@xterm/xterm/css/xterm.css"
import { FitAddon } from "@xterm/addon-fit"
import { Terminal } from "@xterm/xterm"
import { useEffect, useRef, useState } from "react"
import type { HubClient } from "../client"

export default function AcpSignInTerminal({ client, accountId }: { client: HubClient; accountId: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    const element = host.current
    if (!element) return
    const controller = new AbortController()
    const terminal = new Terminal({ fontFamily: '"Geist Mono Variable", monospace', fontSize: 13, scrollback: 1000 })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(element)
    const report = (cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
    }
    const send = (input: object) => client.api("/login/terminal", { id: accountId, input },
      AbortSignal.any([controller.signal, AbortSignal.timeout(35_000)]))
    const encoder = new TextEncoder()
    let writing = false
    let queued: number[] = []
    async function flush() {
      if (writing) return
      writing = true
      try {
        while (queued.length && !controller.signal.aborted) {
          await send({ action: "write", bytes: queued.splice(0, 65536) })
        }
      } catch (cause) {
        queued = []
        report(cause)
      } finally { writing = false }
    }
    const input = terminal.onData(data => {
      const bytes = encoder.encode(data)
      for (const byte of bytes) queued.push(byte)
      void flush()
    })
    const resize = terminal.onResize(({ cols, rows }) => {
      void send({ action: "resize", size: { cols: Math.min(cols, 500), rows: Math.min(rows, 500) } }).catch(report)
    })
    const observer = new ResizeObserver(() => fit.fit())
    observer.observe(element)
    fit.fit()
    type Event = { sequence: number; type: "data" | "exit"; bytes?: number[] }
    void (async () => {
      let after = 0
      while (!controller.signal.aborted) {
        const { events } = await send({ action: "read", after }) as { events: Event[] }
        if (controller.signal.aborted) return
        for (const event of events) {
          after = event.sequence
          if (event.type === "exit") { terminal.options.disableStdin = true; return }
          if (event.bytes) terminal.write(Uint8Array.from(event.bytes))
        }
      }
    })().catch(report)
    return () => {
      controller.abort()
      observer.disconnect()
      input.dispose()
      resize.dispose()
      terminal.dispose()
    }
  }, [client, accountId])

  return <>
    <div ref={host} aria-label="Agent sign-in terminal" className="h-56 min-w-0 overflow-hidden rounded-lg bg-black p-2" />
    {error && <p role="alert" className="wrap-anywhere text-destructive">{error}</p>}
  </>
}
