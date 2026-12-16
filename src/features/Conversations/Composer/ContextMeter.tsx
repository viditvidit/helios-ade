import { useState } from "react"
import { Popover } from "radix-ui"
import { Ring, usageTone } from "@/features/Usage"
import type { Model, SendPrompt } from "@/shared/runner"
import type { RunView } from "@/shared/runtime"

export function ContextMeter({ model, reading, send }: { model?: Model; reading?: RunView; send?: SendPrompt }) {
  const [open, setOpen] = useState(false)
  const usage = reading?.contextUsage
  const percent = usage?.maxTokens ? usage.usedTokens / usage.maxTokens * 100 : undefined
  const warning = percent !== undefined && percent >= 80
  const short = (tokens: number) => tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens)
  const tokens = usage ? `${[usage.usedTokens, usage.maxTokens].filter(n => n !== undefined).map(n => short(n!)).join(" / ")} tokens used` : "No usage yet"
  const used = percent === undefined ? undefined : Math.round(percent)
  const summary = used === undefined ? tokens : `${used}% used (${100 - used}% left), ${tokens}`
  const action = "rounded-md px-2 py-1 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <span className="flex shrink-0" onPointerEnter={() => setOpen(true)}
      onPointerLeave={event => { if (!event.currentTarget.contains(document.activeElement)) setOpen(false) }}
      onFocus={() => setOpen(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
      <Popover.Anchor asChild>
        <button type="button" aria-label={`Context window, ${summary}`} aria-expanded={open} onClick={() => setOpen(true)}
          className="grid h-6 min-w-6 place-items-center rounded-full text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
          {percent === undefined ? usage ? short(usage.usedTokens) : "—" :
            <Ring remaining={percent} className={usageTone[percent >= 95 ? "low" : warning ? "warning" : "ok"]} />}
        </button>
      </Popover.Anchor>
      <Popover.Content side="top" align="center" aria-label="Context window" onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()} className="z-50 grid h-fit w-max max-w-64 gap-0.5 rounded-lg border border-border/30 bg-popover px-2.5 py-1.5 text-center text-xs leading-tight text-popover-foreground shadow-md">
        <span className="text-muted-foreground">Context window:</span>
        {used !== undefined && <span className="tabular-nums">{used}% used ({100 - used}% left)</span>}
        <span className="tabular-nums">{tokens}</span>
        {warning && send && <>
          {model?.providerKind === "codex" && <button type="button" className={action} onClick={() => void send("Compact context", "plan", { kind: "compact" }, true)}>Compact</button>}
          <button type="button" className={action} onClick={() => void send("Start a fresh session. Acknowledge the handoff and wait for my next message.", undefined, { kind: "fresh" }, true)}>Start fresh session</button>
        </>}
      </Popover.Content>
    </span>
  </Popover.Root>
}
