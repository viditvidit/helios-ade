import { useContext, useId, useState } from "react"
import type { ComponentRenderProps } from "@openuidev/react-lang"
import { ArrowRight01Icon, CancelCircleIcon, CheckmarkCircle02Icon, MinusSignCircleIcon } from "@hugeicons/core-free-icons"
import { cn } from "cn"
import type { z } from "zod"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { CodeSource } from "../Transcript/MessageCode"
import { accent, focusRing, Inline, number, Panel, panelRow } from "./parts"
import { severities, type generativeUiSchemas as schemas } from "./schemas"
import { GenerativeUiSend } from "./send"
import { readNumber } from "./tableNumbers"

type Props<S extends { props: z.ZodObject }> = ComponentRenderProps<z.infer<S["props"]>>

const severityText = { high: "text-destructive", medium: "text-(--attention)", low: "text-muted-foreground" }
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const tally = (counts: [number, string][]) => counts.filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(", ")

export function FindingsView({ props }: Props<typeof schemas.findings>) {
  const send = useContext(GenerativeUiSend)
  const [asked, setAsked] = useState<Record<number, boolean>>({})
  const items = (props.items ?? []).filter(item => item?.title)
  if (!items.length) return null
  const fixed = items.filter(item => item.fixed).length
  const summary = tally(severities.map(severity => [items.filter(item => item.severity === severity).length, severity]))
  return <Panel title={props.title ?? `${items.length} ${items.length === 1 ? "finding" : "findings"}`}
    summary={[summary, fixed && `${fixed} fixed`].filter(Boolean).join(" · ")} className="grid-cols-[72px_minmax(0,1fr)_auto] gap-x-2">
    {items.map((item, index) => {
      const severity = severities.includes(item.severity) ? item.severity : "low"
      return <li key={index} className={panelRow}>
        <span className={cn("font-medium", item.fixed ? "text-(--success)" : severityText[severity])}>{item.fixed ? "Fixed" : capitalized(severity)}</span>
        <div className="min-w-0">
          <p className="font-medium text-pretty wrap-anywhere"><Inline text={item.title} /></p>
          {item.detail && <p className="mt-0.5 text-xs text-muted-foreground text-pretty wrap-anywhere"><Inline text={item.detail} /></p>}
          {item.file && <p className="mt-0.5 text-xs wrap-anywhere"><Inline text={`\`${item.file}\``} /></p>}
        </div>
        {item.fixed ? <span className="text-xs/5 text-muted-foreground">was {severity}</span>
          : send && <Button type="button" variant="outline" size="xs" className={cn(focusRing, "aria-pressed:bg-muted")} aria-pressed={!!asked[index]} aria-label={`Fix this: ${item.title}`}
            onClick={() => { setAsked(current => ({ ...current, [index]: true })); send(`Fix this finding: ${item.title}${item.file ? ` (${item.file})` : ""}`) }}>
            {asked[index] && <Icon icon={CheckmarkCircle02Icon} size={12} className="text-(--success)" />}Fix this</Button>}
      </li>
    })}
  </Panel>
}

const checkStatus = {
  passed: { icon: CheckmarkCircle02Icon, tone: "text-(--success)", label: "Passed" },
  failed: { icon: CancelCircleIcon, tone: "text-destructive", label: "Failed" },
  "not run": { icon: MinusSignCircleIcon, tone: "text-muted-foreground", label: "Not run" },
}

export function ChecksView({ props }: Props<typeof schemas.checks>) {
  const id = useId()
  const [open, setOpen] = useState<Record<number, boolean>>({})
  const items = (props.items ?? []).filter(item => item?.name && Object.hasOwn(checkStatus, item.status))
  if (!items.length) return null
  const count = (status: keyof typeof checkStatus) => items.filter(item => item.status === status).length
  return <Panel title={props.title ?? "Checks"} summary={tally([[count("passed"), "passed"], [count("failed"), "failed"], [count("not run"), "not run"]])}
    className="grid-cols-[30px_minmax(0,1fr)_auto] gap-x-2">
    {items.map((item, index) => {
      const { icon, tone, label } = checkStatus[item.status]
      const output = `${id}-${index}`
      return <li key={index} className={panelRow}>
        <Icon icon={icon} size={16} className={cn("mt-0.5", tone)} />
        <div className="min-w-0">
          <p className={cn("text-pretty wrap-anywhere", item.status === "not run" ? "text-muted-foreground" : "font-medium")}>
            {item.status === "passed" && <span className="sr-only">Passed: </span>}{item.name}</p>
          {item.detail && <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere"><Inline text={item.detail} /></p>}
        </div>
        <span className="flex items-center gap-2 self-start text-xs/5 text-muted-foreground tabular-nums">
          {item.status !== "passed" && <span className={tone}>{label}</span>}
          {item.status !== "not run" && item.duration}
          {item.output && <Button type="button" variant="outline" size="xs" className={focusRing} aria-expanded={!!open[index]} aria-controls={output}
            aria-label={`${open[index] ? "Hide" : "Show"} output of ${item.name}`} onClick={() => setOpen(current => ({ ...current, [index]: !current[index] }))}>
            {open[index] ? "Hide output" : "Show output"}</Button>}
        </span>
        {item.output && open[index] && <div id={output} className="col-span-full min-w-0"><CodeSource text={item.output} language="output" /></div>}
      </li>
    })}
  </Panel>
}

const change = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" })

export function CompareView({ props }: Props<typeof schemas.compare>) {
  const items = (props.items ?? []).filter(item => item?.label && item.before != null && item.after != null)
  if (!items.length) return null
  const show = (value: string | number) => typeof value === "number" ? number.format(value) : value
  return <Panel title={props.title ?? "Before and after"} summary={props.better && `${capitalized(props.better)} is better`}
    className="grid-cols-[minmax(0,1fr)_auto_minmax(68px,auto)] gap-x-3">
    {items.map((item, index) => {
      const before = readNumber(item.before), after = readNumber(item.after)
      const numbers = before && after && before.unit === after.unit ? [before.value, after.value] : undefined
      // Words have no size to draw, so they take the whole row instead of the number columns.
      if (!numbers) return <li key={index} className={panelRow}>
        <span className="col-span-full text-xs text-muted-foreground">{item.label}</span>
        <p className="col-span-full min-w-0 text-pretty wrap-anywhere">
          <span className="sr-only">Before: </span><span className="text-muted-foreground"><Inline text={show(item.before)} /></span>
          <Icon icon={ArrowRight01Icon} size={14} className="mx-1 inline-block align-[-0.15em] text-muted-foreground" />
          <span className="sr-only">After: </span><span className="font-medium"><Inline text={show(item.after)} /></span></p>
      </li>
      const [from, to] = numbers
      const delta = from ? (to - from) / Math.abs(from) : undefined
      const better = !props.better || to === from ? undefined : props.better === "lower" ? to < from : to > from
      const scale = Math.max(from, to)
      return <li key={index} className={panelRow}>
        <span className="min-w-0 text-pretty wrap-anywhere">{item.label}</span>
        <span className="text-right whitespace-nowrap tabular-nums"><span className="sr-only">from </span><span className="text-muted-foreground">{show(item.before)}<span aria-hidden="true"> → </span></span>
          <span className="sr-only"> to </span><span className="font-medium">{show(item.after)}</span></span>
        <span className={cn("text-right font-medium whitespace-nowrap tabular-nums", better === undefined ? "text-muted-foreground" : better ? "text-(--success)" : "text-(--attention)")}>
          {delta === undefined ? "–" : change.format(delta).replace("-", "−")}</span>
        {Math.min(from, to) >= 0 && scale > 0 && <span aria-hidden="true" style={accent("indigo")} className="col-span-full mt-0.5 flex flex-col gap-1">
          <span className="h-1 min-w-px rounded-full bg-muted-foreground/40" style={{ width: `${from / scale * 100}%` }} />
          <span className="h-1 min-w-px rounded-full bg-(--gui-accent)" style={{ width: `${to / scale * 100}%` }} />
        </span>}
      </li>
    })}
  </Panel>
}
