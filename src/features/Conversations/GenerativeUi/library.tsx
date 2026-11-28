import { useContext, useId, useRef, useState, type FormEvent, type ReactNode } from "react"
import { createLibrary, defineComponent, type ComponentRenderProps } from "@openuidev/react-lang"
import { AlertCircleIcon, Alert02Icon, CheckmarkCircle02Icon, CircleIcon, InformationCircleIcon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { scaleLinear } from "d3-scale"
import { cn } from "cn"
import type { z } from "zod"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { generativeUiRoot, generativeUiSchemas as schemas } from "./schemas"
import { GenerativeUiSend } from "./send"

type Props<S extends { props: z.ZodObject }> = ComponentRenderProps<z.infer<S["props"]>>
type Tone = "neutral" | "success" | "warning" | "error" | undefined

// Surfaces sit on the settings surface in the reply, and on the page background inside a card for a visible step.
const surface = "rounded-lg border border-border/30 bg-(--settings-surface) in-data-gui-card:bg-background"
// The shared Button has no focus style of its own, so controls here draw the ring token.
const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring"
const toneText: Record<NonNullable<Tone>, string> = {
  neutral: "text-muted-foreground", success: "text-(--success)", warning: "text-(--attention)", error: "text-destructive",
}
const toneSurface: Record<NonNullable<Tone>, string> = {
  neutral: "", success: "border-transparent bg-(--success-background) in-data-gui-card:bg-(--success-background)",
  warning: "border-transparent bg-(--attention-background) in-data-gui-card:bg-(--attention-background)",
  error: "border-transparent bg-(--destructive-background) in-data-gui-card:bg-(--destructive-background)",
}
const toneIcon = { neutral: InformationCircleIcon, success: CheckmarkCircle02Icon, warning: Alert02Icon, error: AlertCircleIcon }
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

// Top-level groups sit 16px apart and items within a group 8px apart.
function Children({ items, render, loose }: { items: unknown[]; render: (value: unknown) => ReactNode; loose?: boolean }) {
  return <div className={cn("flex min-w-0 flex-col", loose ? "gap-4" : "gap-2")}>{items.map((item, index) => <div key={index} className="min-w-0">{render(item)}</div>)}</div>
}

function StackView({ props, renderNode }: Props<typeof schemas.stack>) {
  return <Children items={props.children ?? []} render={renderNode} loose />
}

function TabsView({ props, renderNode }: Props<typeof schemas.tabs>) {
  const items = props.items ?? []
  if (!items.length) return null
  // A shorter panel would clamp the transcript's scroll position and shift the tab list, so keep the previous height.
  const panels = useRef<HTMLDivElement>(null)
  const [value, setValue] = useState("0")
  const [held, setHeld] = useState<number>()
  return <Tabs value={value} onValueChange={next => {
    setHeld((panels.current?.firstElementChild as HTMLElement | null)?.offsetHeight)
    setValue(next)
  }} className="min-w-0 gap-2">
    <TabsList className="max-w-full overflow-x-auto">
      {items.map((item, index) => <TabsTrigger key={index} value={String(index)}>{item.label}</TabsTrigger>)}
    </TabsList>
    <div ref={panels} style={{ minHeight: held }}>
      {items.map((item, index) => <TabsContent key={index} value={String(index)} className="min-w-0">
        <Children items={item.children ?? []} render={renderNode} />
      </TabsContent>)}
    </div>
  </Tabs>
}

function CardView({ props, renderNode }: Props<typeof schemas.card>) {
  // 20px outer radius = 8px inner surface radius + 12px padding.
  return <section data-gui-card className="min-w-0 rounded-[20px] border border-border/30 bg-(--settings-surface) p-3 text-card-foreground" aria-label={props.title}>
    <header className="mb-3 min-w-0 px-1">
      <h3 className="text-sm font-semibold text-pretty">{props.title}</h3>
      {props.description && <p className="mt-0.5 text-xs text-muted-foreground text-pretty">{props.description}</p>}
    </header>
    <Children items={props.children ?? []} render={renderNode} />
  </section>
}

function TextView({ props }: Props<typeof schemas.text>) {
  return <p className={cn("whitespace-pre-wrap text-pretty in-data-gui-card:px-1", props.muted && "text-muted-foreground")}>{props.text}</p>
}

function CalloutView({ props }: Props<typeof schemas.callout>) {
  const tone = props.tone ?? "neutral"
  return <div className={cn(surface, toneSurface[tone], "flex gap-2.5 px-3 py-2.5")}>
    <Icon icon={toneIcon[tone]} size={16} className={cn("mt-0.5 shrink-0", toneText[tone])} />
    <div className="min-w-0">
      <p className="font-medium text-pretty">{props.title}</p>
      {props.text && <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground text-pretty">{props.text}</p>}
    </div>
  </div>
}

function StatsView({ props }: Props<typeof schemas.stats>) {
  return <dl className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
    {(props.items ?? []).map((item, index) => <div key={index} className={cn(surface, "min-w-0 px-3 py-2.5")}>
      <dt className="text-xs text-muted-foreground wrap-anywhere">{item.label}</dt>
      <dd className="mt-0.5 text-lg/6 font-semibold tabular-nums wrap-anywhere">{item.value}</dd>
      {item.detail && <dd className={cn("mt-0.5 text-xs tabular-nums wrap-anywhere", toneText[item.tone ?? "neutral"])}>{item.detail}</dd>}
    </div>)}
  </dl>
}

function TableView({ props }: Props<typeof schemas.table>) {
  const columns = props.columns ?? []
  return <div role="region" className={cn(surface, focusRing, "min-w-0 overflow-x-auto overscroll-x-contain")} tabIndex={0} aria-label={props.caption ?? "Table"}>
    <table className="w-full border-collapse text-left text-[length:13px]">
      {props.caption && <caption className="px-3 pt-2.5 text-left text-xs text-muted-foreground">{props.caption}</caption>}
      <thead><tr>{columns.map((column, index) => <th key={index} scope="col" className="border-b border-border/30 px-3 py-2 text-xs font-medium whitespace-nowrap text-muted-foreground">{column}</th>)}</tr></thead>
      <tbody>{(props.rows ?? []).map((row, rowIndex) => <tr key={rowIndex} className="border-b border-border/30 last:border-0">
        {columns.map((_, index) => {
          const cell = row?.[index]
          return <td key={index} className={cn("px-3 py-2 align-top", typeof cell === "number" && "text-right tabular-nums")}>{typeof cell === "number" ? number.format(cell) : cell}</td>
        })}
      </tr>)}</tbody>
    </table>
  </div>
}

function BarChartView({ props }: Props<typeof schemas.barChart>) {
  const data = (props.data ?? []).filter(item => Number.isFinite(item?.value)).slice(0, 12)
  const max = Math.max(0, ...data.map(item => item.value))
  const width = scaleLinear().domain([0, max || 1]).range([0, 100]).clamp(true)
  const unit = props.unit ? ` ${props.unit}`.replace(/^ (%)$/, "$1") : ""
  return <ul className={cn(surface, "grid min-w-0 grid-cols-[minmax(4rem,max-content)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 text-[length:13px]")}>
    {data.map((item, index) => <li key={index} className="col-span-full grid grid-cols-subgrid items-center">
      <span className="text-muted-foreground wrap-anywhere">{item.label}</span>
      <svg aria-hidden="true" height="6" width="100%" className="block min-w-0">
        <rect width="100%" height="6" rx="3" className="fill-accent" />
        {item.value > 0 && <rect width={`${width(item.value)}%`} height="6" rx="3" className="fill-(--syntax-name)" />}
      </svg>
      <span className="text-right font-medium tabular-nums">{number.format(item.value)}{unit}</span>
    </li>)}
  </ul>
}

function ChecklistView({ props }: Props<typeof schemas.checklist>) {
  return <ul className={cn(surface, "flex min-w-0 flex-col gap-2 px-3 py-2.5")}>
    {(props.items ?? []).map((item, index) => <li key={index} className="flex min-w-0 gap-2">
      <Icon icon={item.done ? CheckmarkCircle02Icon : CircleIcon} size={16} className={cn("mt-0.5 shrink-0", item.done ? "text-(--success)" : "text-muted-foreground")} />
      <span className="sr-only">{item.done ? "Done: " : "Not done: "}</span>
      <div className="min-w-0">
        <p className={cn("text-pretty", item.done && "text-muted-foreground")}>{item.label}</p>
        {item.detail && <p className="text-xs text-muted-foreground text-pretty">{item.detail}</p>}
      </div>
    </li>)}
  </ul>
}

function ChoicesView({ props }: Props<typeof schemas.choices>) {
  const send = useContext(GenerativeUiSend)
  const [sent, setSent] = useState<number>()
  const options = props.options ?? []
  const described = options.some(option => option.description)
  return <div className="min-w-0" role="group" aria-label={props.prompt ?? "Choices"}>
    {props.prompt && <p className="mb-2 font-medium text-pretty">{props.prompt}</p>}
    <div className={described ? "grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-2" : "flex flex-wrap gap-1.5"}>
      {options.map((option, index) => described
        ? <button key={index} type="button" disabled={!send} aria-pressed={sent === index} onClick={() => { setSent(index); send?.(option.message || option.label) }}
          className={cn(surface, focusRing, "group/choice flex min-w-0 items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:border-ring")}>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-pretty">{option.label}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground text-pretty">{option.description}</span>
          </span>
          <Icon icon={sent === index ? CheckmarkCircle02Icon : ArrowRight01Icon} size={16} className={cn("mt-0.5 shrink-0", sent === index ? "text-(--success)" : "text-muted-foreground group-hover/choice:text-foreground")} />
        </button>
        : <Button key={index} type="button" variant="outline" size="sm" disabled={!send} aria-pressed={sent === index}
          className={cn(focusRing, "aria-pressed:border-ring")} onClick={() => { setSent(index); send?.(option.message || option.label) }}>
          {sent === index && <Icon icon={CheckmarkCircle02Icon} size={14} className="text-(--success)" />}{option.label}</Button>)}
    </div>
    {!send && <p className="mt-1.5 text-xs text-muted-foreground">Choices can be sent from chats that Helios runs.</p>}
  </div>
}

function FormView({ props }: Props<typeof schemas.form>) {
  const send = useContext(GenerativeUiSend)
  const id = useId()
  const [values, setValues] = useState<Record<string, string>>({})
  const fields = props.fields ?? []
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!send) return
    const lines = fields.map(field => `- ${field.label}: ${values[field.name]?.trim() || "(blank)"}`)
    send(`${props.submitLabel}\n\n${lines.join("\n")}`)
  }
  return <form onSubmit={submit} className={cn(surface, "flex min-w-0 flex-col gap-2.5 px-3 py-2.5")}>
    {fields.map(field => {
      const control = `${id}-${field.name}`
      const value = values[field.name] ?? ""
      const change = (next: string) => setValues(current => ({ ...current, [field.name]: next }))
      return <div key={field.name} className="flex min-w-0 flex-col gap-1">
        <label htmlFor={control} className="text-xs font-medium">{field.label}</label>
        {field.kind === "textarea" ? <Textarea id={control} value={value} required={field.required} placeholder={field.placeholder} onChange={event => change(event.target.value)} />
          : field.kind === "select" ? <select id={control} value={value} required={field.required} onChange={event => change(event.target.value)}
            className={cn(focusRing, "h-8 rounded-md border border-input bg-transparent px-2 text-[length:13px]")}>
            <option value="">{field.placeholder ?? "Choose…"}</option>
            {(field.options ?? []).map(option => <option key={option} value={option}>{option}</option>)}
          </select>
          : <Input id={control} value={value} required={field.required} placeholder={field.placeholder} onChange={event => change(event.target.value)} />}
      </div>
    })}
    <div><Button type="submit" size="sm" className={focusRing} disabled={!send}>{props.submitLabel}</Button></div>
  </form>
}

export const generativeUiLibrary = createLibrary({
  root: generativeUiRoot,
  components: [
    defineComponent({ ...schemas.stack, component: StackView }), defineComponent({ ...schemas.tabs, component: TabsView }),
    defineComponent({ ...schemas.card, component: CardView }), defineComponent({ ...schemas.text, component: TextView }),
    defineComponent({ ...schemas.callout, component: CalloutView }), defineComponent({ ...schemas.stats, component: StatsView }),
    defineComponent({ ...schemas.table, component: TableView }), defineComponent({ ...schemas.barChart, component: BarChartView }),
    defineComponent({ ...schemas.checklist, component: ChecklistView }), defineComponent({ ...schemas.choices, component: ChoicesView }),
    defineComponent({ ...schemas.form, component: FormView }),
  ],
})
