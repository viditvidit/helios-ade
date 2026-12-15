import { useState } from "react"
import { Popover } from "radix-ui"
import { Ring } from "@/features/Usage/UsageRing"
import { usageTone } from "@/features/Usage/usageData"
import type { Model, SendPrompt } from "@/shared/runner"
import type { RunView } from "@/shared/runtime"

export function ContextMeter({ model, reading, send }: { model?: Model; reading?: RunView; send?: SendPrompt }) {
  const [open, setOpen] = useState(false)
  const usage = reading?.contextUsage
  const percent = usage?.maxTokens ? usage.usedTokens / usage.maxTokens * 100 : undefined
  const warning = percent !== undefined && percent >= 80
  const tokens = usage ? [usage.usedTokens.toLocaleString(), usage.maxTokens?.toLocaleString()].filter(Boolean).join(" / ") + " tokens" : "—"
  const summary = percent === undefined ? tokens : `${tokens} · ${Math.floor(percent)}%`
  const action = "rounded-md px-2 py-1 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
  return <Popover.Root open={open} onOpenChange={setOpen}>
    <span className="flex shrink-0" onPointerEnter={() => setOpen(true)}
      onPointerLeave={event => { if (!event.currentTarget.contains(document.activeElement)) setOpen(false) }}
      onFocus={() => setOpen(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
      <Popover.Anchor asChild>
        <button type="button" aria-label={`Session context, ${summary}`} aria-expanded={open} onClick={() => setOpen(true)}
          className="grid h-6 min-w-6 place-items-center rounded-full text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
          {percent === undefined ? usage?.usedTokens.toLocaleString() ?? "—" :
            <Ring remaining={percent} className={usageTone[percent >= 95 ? "low" : warning ? "warning" : "ok"]} />}
        </button>
      </Popover.Anchor>
      <Popover.Content side="top" align="end" aria-label="Session context" onOpenAutoFocus={event => event.preventDefault()}
        onCloseAutoFocus={event => event.preventDefault()} className="z-50 grid w-64 gap-1 rounded-lg border border-border/30 bg-popover p-3 text-xs text-popover-foreground shadow-md">
        <strong>Session context</strong>
        <span className="tabular-nums">{summary}</span>
        <span className="truncate text-muted-foreground">{reading?.modelId === model?.id ? model?.name : reading?.modelId?.split("/").slice(1).join("/") ?? model?.name}</span>
        {usage && <span className="text-muted-foreground">Updated {usage.updatedAt ? new Date(usage.updatedAt).toLocaleString() : "—"}</span>}
        {warning && send && <>
          {model?.providerKind === "codex" && <button type="button" className={action} onClick={() => void send("Compact context", "plan", { kind: "compact" }, true)}>Compact</button>}
          <button type="button" className={action} onClick={() => void send("Start a fresh session. Acknowledge the handoff and wait for my next message.", undefined, { kind: "fresh" }, true)}>Start fresh session</button>
        </>}
      </Popover.Content>
    </span>
  </Popover.Root>
}
