import { createPortal } from "react-dom"
import { useCallback, useContext, useId, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { createLibrary, defineComponent, useStateField, type ComponentRenderProps } from "@openuidev/react-lang"
import { GitPullRequestIcon, AlertCircleIcon, Alert02Icon, CheckmarkCircle02Icon, CircleIcon, InformationCircleIcon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { scaleLinear, scalePoint } from "d3-scale"
import { area, curveMonotoneX, line } from "d3-shape"
import { cn } from "cn"
import type { z } from "zod"
import { SideScroll } from "@/components/SideScroll"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DiffCounts, FileTypeIcon, fileName } from "@/features/Workbench"
import { ChatGitHubLinks } from "@/shared/githubLinks"
import { PreviewLinkRun } from "@/shared/previewLinks"
import { gitHubRefFromUrl, type GitHubRef } from "@/shared/github"
import { GitHubLink } from "../Transcript/GitHubLink"
import { FileMention } from "../Transcript/MessageText"
import { readTicks, saveTick } from "./checklistTicks"
import { accent, focusRing, Inline, number, surface, type Accent } from "./parts"
import { ChecksView, CompareView, FindingsView } from "./ReviewViews"
import { accents, generativeUiRoot, generativeUiSchemas as schemas } from "./schemas"
import { GenerativeUiChoicesSlot, GenerativeUiSend } from "./send"
import { numberColumns } from "./tableNumbers"

type Props<S extends { props: z.ZodObject }> = ComponentRenderProps<z.infer<S["props"]>>
type Tone = "neutral" | "success" | "warning" | "error" | undefined

const toneText: Record<NonNullable<Tone>, string> = {
  neutral: "text-muted-foreground", success: "text-(--success)", warning: "text-(--attention)", error: "text-destructive",
}
const toneSurface: Record<NonNullable<Tone>, string> = {
  neutral: "", success: "border-transparent bg-(--success-background) in-data-gui-card:bg-(--success-background)",
  warning: "border-transparent bg-(--attention-background) in-data-gui-card:bg-(--attention-background)",
  error: "border-transparent bg-(--destructive-background) in-data-gui-card:bg-(--destructive-background)",
}
const toneIcon = { neutral: InformationCircleIcon, success: CheckmarkCircle02Icon, warning: Alert02Icon, error: AlertCircleIcon }
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 })

const tint = "bg-[color-mix(in_oklab,var(--gui-accent)_14%,transparent)]"
const withUnit = (unit?: string) => unit ? ` ${unit}`.replace(/^ (%)$/, "$1") : ""
const finite = (values: unknown[] | undefined) => (values ?? []).filter((value): value is number => typeof value === "number" && Number.isFinite(value))

// A callback ref, so a chart that first renders empty while streaming still starts measuring once its box appears.
function useWidth() {
  const [width, setWidth] = useState(0)
  const observer = useRef<ResizeObserver>(null)
  const ref = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect()
    if (!element) return
    observer.current = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.current.observe(element)
  }, [])
  return [ref, width] as const
}

// A tag is a short colored label: no pill, dot or fill. It never wraps, so table columns widen instead.
function Tag({ label, color, index = 0 }: { label: string; color?: Accent; index?: number }) {
  return <span style={accent(color, index)} className="inline-block max-w-full text-xs font-semibold whitespace-nowrap text-[color-mix(in_oklab,var(--gui-accent)_75%,var(--foreground))]">{label}</span>
}

// Top-level groups sit 16px apart and items within a group 8px apart.
function Children({ items, render, loose }: { items: unknown[]; render: (value: unknown) => ReactNode; loose?: boolean }) {
  return <div className={cn("flex min-w-0 flex-col", loose ? "gap-4" : "gap-2")}>{items.map((item, index) => <div key={index} className="min-w-0 empty:hidden">{render(item)}</div>)}</div>
}

function StackView({ props, renderNode }: Props<typeof schemas.stack>) {
  return <Children items={props.children ?? []} render={renderNode} loose />
}

function TabsView({ props, renderNode }: Props<typeof schemas.tabs>) {
  const items = props.items ?? []
  if (!items.length) return null
  return <Tabs defaultValue="0" className="min-w-0 gap-2">
    <SideScroll>
      <TabsList className="w-max">
        {items.map((item, index) => <TabsTrigger key={index} value={String(index)}>{item.label}</TabsTrigger>)}
      </TabsList>
    </SideScroll>
    {items.map((item, index) => <TabsContent key={index} value={String(index)} className="min-w-0">
      <Children items={item.children ?? []} render={renderNode} />
    </TabsContent>)}
  </Tabs>
}

function CardView({ props, renderNode }: Props<typeof schemas.card>) {
  // The outer radius is the inner surface radius plus the 12px padding.
  // A colored card colors its title; the surface stays flat.
  return <section data-gui-card style={props.color ? accent(props.color) : undefined} aria-label={props.title} className="min-w-0 rounded-[calc(var(--radius)+12px)] border border-border/30 bg-(--settings-surface) p-3 text-card-foreground">
    <header className="mb-3 min-w-0 px-1">
      <h3 className={cn("text-sm font-semibold text-pretty", props.color && "text-[color-mix(in_oklab,var(--gui-accent)_75%,var(--foreground))]")}>{props.title}</h3>
      {props.description && <p className="mt-0.5 text-xs text-muted-foreground text-pretty">{props.description}</p>}
    </header>
    <Children items={props.children ?? []} render={renderNode} />
  </section>
}

function TextView({ props }: Props<typeof schemas.text>) {
  return <p className={cn("whitespace-pre-wrap text-pretty in-data-gui-card:px-1", props.muted && "text-muted-foreground")}><Inline text={props.text} /></p>
}

function CalloutView({ props }: Props<typeof schemas.callout>) {
  const tone = props.tone ?? "neutral"
  return <div className={cn(surface, toneSurface[tone], "flex gap-2.5 px-3 py-2.5")}>
    <Icon icon={toneIcon[tone]} size={16} className={cn("mt-0.5 shrink-0", toneText[tone])} />
    <div className="min-w-0">
      <p className="font-medium text-pretty">{props.title}</p>
      {props.text && <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground text-pretty"><Inline text={props.text} /></p>}
    </div>
  </div>
}

function StatsView({ props }: Props<typeof schemas.stats>) {
  return <dl className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
    {(props.items ?? []).map((item, index) => <div key={index} style={accent(item.color, index)} className={cn(surface, "flex min-w-0 flex-col px-3 py-2.5")}>
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground wrap-anywhere">
        {item.color && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-(--gui-accent)" />}{item.label}</dt>
      <dd className="mt-0.5 text-lg/6 font-semibold tabular-nums wrap-anywhere">{item.value}</dd>
      {item.detail && <dd className={cn("mt-0.5 text-xs tabular-nums wrap-anywhere", toneText[item.tone ?? "neutral"])}>{item.detail}</dd>}
      {finite(item.trend).length > 1 && <dd className="mt-auto pt-2"><Sparkline values={finite(item.trend)} /></dd>}
    </div>)}
  </dl>
}

function Sparkline({ values }: { values: number[] }) {
  const gradient = useId()
  const [min, max] = [Math.min(...values), Math.max(...values)]
  const x = scaleLinear().domain([0, values.length - 1]).range([1, 99])
  const y = scaleLinear().domain(min === max ? [min - 1, max + 1] : [min, max]).range([26, 3])
  const path = line<number>().x((_, i) => x(i)).y(value => y(value)).curve(curveMonotoneX)(values) ?? ""
  const fill = area<number>().x((_, i) => x(i)).y0(28).y1(value => y(value)).curve(curveMonotoneX)(values) ?? ""
  return <svg aria-hidden="true" viewBox="0 0 100 28" preserveAspectRatio="none" className="block h-7 w-full overflow-visible">
    <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stopColor="var(--gui-accent)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--gui-accent)" stopOpacity="0" />
    </linearGradient></defs>
    <path d={fill} fill={`url(#${CSS.escape(gradient)})`} />
    <path d={path} fill="none" stroke="var(--gui-accent)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
  </svg>
}

function TableView({ props }: Props<typeof schemas.table>) {
  const columns = props.columns ?? []
  const rows = props.rows ?? []
  const numbers = numberColumns(columns, rows)
  return <div style={accent("indigo")} className={cn(surface, "min-w-0 has-[>:focus-visible]:ring-2 has-[>:focus-visible]:ring-ring")}>
    <SideScroll role="region" className="rounded-[inherit] outline-none" tabIndex={0} aria-label={props.caption ?? "Table"}>
      <table className="w-full border-collapse text-left text-[length:13px]">
        {props.caption && <caption className="px-3 pt-2.5 text-left text-xs text-muted-foreground">{props.caption}</caption>}
        <thead><tr>{columns.map((column, index) => <th key={index} scope="col" className={cn("border-b border-border/30 px-3 py-2 text-xs font-medium whitespace-nowrap text-muted-foreground", numbers[index].numeric && "text-right")}>
          {column}{numbers[index].shares && <span className="ms-2 inline-block w-12" />}</th>)}</tr></thead>
        <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className="border-b border-border/30 last:border-0">
          {columns.map((_, index) => {
            const cell = row?.[index]
            const { numeric, shares } = numbers[index]
            const share = shares?.[rowIndex]
            const text = typeof cell === "number" ? number.format(cell) : typeof cell === "object" && cell ? cell.tag && <Tag label={cell.tag} color={cell.color} index={index} /> : typeof cell === "string" ? <Inline text={cell} /> : cell
            // Words never break mid-word; short labels stay on one line and long prose wraps between words.
            return <td key={index} className={cn("px-3 py-2 align-top wrap-normal", numeric ? "text-right whitespace-nowrap tabular-nums"
              : typeof cell === "string" && (cell.length <= 28 ? "whitespace-nowrap" : "min-w-56"))}>
              {text}{shares && <span aria-hidden="true" className="ms-2 inline-block w-12 align-middle">
                {!!share && <span className="block h-1 rounded-full bg-(--gui-accent)" style={{ width: `${share * 100}%` }} />}</span>}</td>
          })}
        </tr>)}</tbody>
      </table>
    </SideScroll>
  </div>
}

function BarChartView({ props }: Props<typeof schemas.barChart>) {
  const [all, setAll] = useState(false)
  const valid = (props.data ?? []).filter(item => Number.isFinite(item?.value))
  const data = all ? valid : valid.slice(0, 12)
  const max = Math.max(0, ...data.map(item => item.value))
  const width = scaleLinear().domain([0, max || 1]).range([0, 100]).clamp(true)
  const unit = withUnit(props.unit)
  return <ul style={accent(props.color)} className={cn(surface, "grid min-w-0 grid-cols-[minmax(4rem,max-content)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-2.5 text-[length:13px]")}>
    {data.map((item, index) => <li key={index} className="col-span-full grid grid-cols-subgrid items-center">
      <span className="text-muted-foreground wrap-anywhere">{item.label}</span>
      <svg aria-hidden="true" height="6" width="100%" className="block min-w-0">
        <rect width="100%" height="6" rx="3" className="fill-accent" />
        {item.value > 0 && <rect width={`${width(item.value)}%`} height="6" rx="3" className="fill-(--gui-accent)" />}
      </svg>
      <span className="text-right font-medium tabular-nums">{number.format(item.value)}{unit}</span>
    </li>)}
    {valid.length > 12 && <li className="col-span-full"><Button type="button" variant="ghost" size="xs" className={cn(focusRing, "-ms-2 text-muted-foreground")} aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? "Show fewer" : `Show ${valid.length - 12} more`}</Button></li>}
  </ul>
}

function LineChartView({ props }: Props<typeof schemas.lineChart>) {
  const labels = props.labels ?? []
  const valid = (props.series ?? []).filter(item => item?.name && finite(item.values).length)
  const series = valid.slice(0, accents.length)
  const [box, width] = useWidth()
  const [active, setActive] = useState<number>()
  const label = useId()
  const unit = withUnit(props.unit)
  if (!labels.length || !series.length) return null
  const all = series.flatMap(item => finite(item.values))
  const height = 176, top = 8, bottom = 22, left = 40, right = 12
  const x = scalePoint<number>().domain(labels.map((_, i) => i)).range([left, Math.max(left + 1, width - right)]).padding(0.15)
  const y = scaleLinear().domain([Math.min(0, ...all), Math.max(0, ...all)]).nice(4).range([height - bottom, top])
  const step = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor(width / 72))))
  const pointer = (clientX: number, bounds: DOMRect) => {
    const offset = clientX - bounds.left
    setActive(labels.reduce((best, _, i) => Math.abs((x(i) ?? 0) - offset) < Math.abs((x(best) ?? 0) - offset) ? i : best, 0))
  }
  function key(event: KeyboardEvent) {
    const next = event.key === "ArrowRight" ? (active ?? -1) + 1 : event.key === "ArrowLeft" ? (active ?? labels.length) - 1 : undefined
    if (next === undefined) return
    event.preventDefault()
    setActive(Math.min(labels.length - 1, Math.max(0, next)))
  }
  const tip = active === undefined ? undefined : x(active)
  return <figure className={cn(surface, "min-w-0 px-3 pt-2.5 pb-2")} aria-labelledby={label}>
    <figcaption id={label} className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {series.map((item, index) => <span key={index} style={accent(undefined, index)} className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="h-0.5 w-3 rounded-full bg-(--gui-accent)" />{item.name}</span>)}
      {valid.length > series.length && <span title={valid.slice(series.length).map(item => item.name).join(", ")}>+{valid.length - series.length} more not shown</span>}
      {props.unit && <span className="ms-auto">{props.unit}</span>}
    </figcaption>
    <div ref={box} tabIndex={0} role="group" aria-label="Chart values. Use the left and right arrow keys to read each point."
      className={cn(focusRing, "relative rounded-md")} onKeyDown={key} onBlur={() => setActive(undefined)}
      onPointerMove={event => pointer(event.clientX, event.currentTarget.getBoundingClientRect())} onPointerLeave={() => setActive(undefined)}>
      {width > 0 && <svg aria-hidden="true" width={width} height={height} className="block overflow-visible text-[length:11px]">
        <defs>{series.length === 1 && <linearGradient id={`${label}-fill`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--chart-indigo)" stopOpacity="0.22" /><stop offset="1" stopColor="var(--chart-indigo)" stopOpacity="0" />
        </linearGradient>}</defs>
        {y.ticks(4).map(tick => <g key={tick} transform={`translate(0 ${y(tick)})`}>
          <line x1={left} x2={width - right} className="stroke-border" strokeDasharray={tick === 0 ? undefined : "2 3"} />
          <text x={left - 6} dy="0.32em" textAnchor="end" className="fill-muted-foreground tabular-nums">{number.format(tick)}</text>
        </g>)}
        {labels.map((text, i) => i % step === 0 && <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="fill-muted-foreground">{text}</text>)}
        {series.length === 1 && <path fill={`url(#${CSS.escape(`${label}-fill`)})`} d={area<number>().defined(Number.isFinite).x((_, i) => x(i) ?? 0).y0(y(0)).y1(value => y(value)).curve(curveMonotoneX)(series[0].values.slice(0, labels.length)) ?? ""} />}
        {tip !== undefined && <line x1={tip} x2={tip} y1={top} y2={height - bottom} className="stroke-muted-foreground/40" />}
        {series.map((item, index) => {
          const values = item.values.slice(0, labels.length)
          const last = values.length - 1
          return <g key={index} style={accent(undefined, index)}>
            <path fill="none" stroke="var(--gui-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              d={line<number>().defined(Number.isFinite).x((_, i) => x(i) ?? 0).y(value => y(value)).curve(curveMonotoneX)(values) ?? ""} />
            {[active ?? last].map(i => Number.isFinite(values[i]) && <circle key={i} cx={x(i)} cy={y(values[i])} r="3.5" fill="var(--gui-accent)" className="stroke-(--settings-surface) in-data-gui-card:stroke-background" strokeWidth="2" />)}
          </g>
        })}
      </svg>}
      {tip !== undefined && active !== undefined && <div role="status" style={{ left: tip }}
        className={cn("pointer-events-none absolute top-0 z-10 min-w-28 rounded-md border border-border/30 bg-popover px-2 py-1.5 text-xs shadow-sm", tip > width / 2 ? "-translate-x-[calc(100%+8px)]" : "translate-x-2")}>
        <p className="mb-1 font-medium">{labels[active]}</p>
        {series.map((item, index) => <p key={index} style={accent(undefined, index)} className="flex items-center gap-1.5 tabular-nums">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-(--gui-accent)" /><span className="text-muted-foreground">{item.name}</span>
          <span className="ms-auto ps-2 font-medium">{Number.isFinite(item.values[active]) ? `${number.format(item.values[active])}${unit}` : "–"}</span></p>)}
      </div>}
    </div>
  </figure>
}

function BreakdownView({ props }: Props<typeof schemas.breakdown>) {
  const items = (props.items ?? []).filter(item => item?.label && Number.isFinite(item.value) && item.value > 0).sort((a, b) => b.value - a.value)
  // Five colors stay distinct; the rest merge into a neutral Other.
  const shown = items.length > accents.length ? items.slice(0, accents.length - 1) : items
  const rest = items.slice(shown.length).reduce((sum, item) => sum + item.value, 0)
  const parts = [...shown.map((item, index) => ({ ...item, color: index as number | undefined })), ...(rest ? [{ label: "Other", value: rest, color: undefined }] : [])]
  const total = parts.reduce((sum, item) => sum + item.value, 0)
  const unit = withUnit(props.unit)
  if (!total) return null
  return <div className={cn(surface, "min-w-0 px-3 py-2.5")}>
    <div aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
      {parts.map((item, index) => <span key={index} style={{ ...(item.color === undefined ? {} : accent(undefined, item.color)), flexGrow: item.value / total }}
        className={cn("min-w-1 basis-0 first:rounded-s-full last:rounded-e-full", item.color === undefined ? "bg-muted-foreground/40" : "bg-(--gui-accent)")} />)}
    </div>
    <ul className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-x-4 gap-y-1.5 text-[length:13px]">
      {parts.map((item, index) => <li key={index} style={item.color === undefined ? undefined : accent(undefined, item.color)} className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", item.color === undefined ? "bg-muted-foreground/40" : "bg-(--gui-accent)")} />
        <span className="min-w-0 flex-1 wrap-anywhere text-muted-foreground">{item.label}</span>
        <span className="text-right tabular-nums"><span className="font-medium">{percent.format(item.value / total)}</span>
          {/* Values that already add up to 100% would only repeat the percentage. */}
          {!(unit === "%" && Math.round(total) === 100) && <span className="text-muted-foreground"> · {number.format(item.value)}{unit}</span>}</span>
      </li>)}
    </ul>
  </div>
}

function StepsView({ props }: Props<typeof schemas.steps>) {
  const items = props.items ?? []
  const status = { done: "Done: ", current: "In progress: ", pending: "Not started: " }
  return <ol style={accent("indigo")} className={cn(surface, "flex min-w-0 flex-col px-3 py-2.5")}>
    {items.map((item, index) => <li key={index} className="relative flex min-w-0 gap-3 pb-3 last:pb-0">
      {index < items.length - 1 && <span aria-hidden="true" className={cn("absolute start-[11px] top-6 bottom-0 w-px", item.status === "done" ? "bg-(--success)/50" : "bg-border")} />}
      <span aria-hidden="true" className={cn("relative grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
        item.status === "done" ? "bg-(--success-background) text-(--success)" : item.status === "current" ? "bg-(--gui-accent) text-background"
          : item.status === "pending" ? "border border-border text-muted-foreground" : cn(tint, "text-foreground"))}>
        {item.status === "done" ? <Icon icon={CheckmarkCircle02Icon} size={14} /> : index + 1}
      </span>
      <div className="min-w-0 pt-0.5">
        <p className={cn("font-medium text-pretty", item.status === "pending" && "text-muted-foreground")}>
          {item.status && <span className="sr-only">{status[item.status]}</span>}<Inline text={item.title} /></p>
        {item.detail && <p className="mt-0.5 text-xs text-muted-foreground text-pretty"><Inline text={item.detail} /></p>}
      </div>
    </li>)}
  </ol>
}

function TagsView({ props }: Props<typeof schemas.tags>) {
  return <ul className="flex min-w-0 flex-wrap gap-1.5">
    {(props.items ?? []).map((item, index) => item?.label && <li key={index} className="min-w-0"><Tag label={item.label} color={item.color} index={index} /></li>)}
  </ul>
}

// Items toggle locally so the user can tick them off; nothing is sent to the agent. A label's clicks skip links inside it.
function ChecklistView({ props }: Props<typeof schemas.checklist>) {
  const runId = useContext(PreviewLinkRun)
  const [saved] = useState(readTicks)
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  return <ul className={cn(surface, "flex min-w-0 flex-col px-1 py-1")}>
    {(props.items ?? []).filter(item => item?.label).map((item, index) => {
      const id = `${runId}:${item.label}`
      const done = toggled[id] ?? saved[id] ?? !!item.done
      // Selecting text in a row must not tick it.
      const keepSelection = (event: MouseEvent) => { if (!(event.target instanceof HTMLInputElement) && getSelection()?.toString()) event.preventDefault() }
      return <li key={index}><label onClick={keepSelection} className="relative flex min-w-0 cursor-pointer gap-2 rounded-md px-2 py-1.5 hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring">
        <input type="checkbox" checked={done} className="sr-only" onChange={() => {
          setToggled(current => ({ ...current, [id]: !done }))
          // Plans and imported replies have no run to tell their ticks apart, so theirs last only while the view is open.
          if (runId) saveTick(id, !done)
        }} />
        <Icon icon={done ? CheckmarkCircle02Icon : CircleIcon} size={16} className={cn("mt-0.5 shrink-0", done ? "text-(--success)" : "text-muted-foreground")} />
        <span className="min-w-0">
          <span className={cn("block text-pretty", done && "text-muted-foreground")}><Inline text={item.label} /></span>
          {item.detail && <span className="block text-xs text-muted-foreground text-pretty"><Inline text={item.detail} /></span>}
        </span>
      </label></li>
    })}
  </ul>
}

function ChoicesView({ props }: Props<typeof schemas.choices>) {
  const send = useContext(GenerativeUiSend)
  // Choices are next steps, so a reply shows them after its prose and other visuals.
  const slot = useContext(GenerativeUiChoicesSlot)
  const [sent, setSent] = useState<number>()
  const options = props.options ?? []
  const described = options.some(option => option.description)
  const group = <div className="min-w-0 text-[length:13px]/5" role="group" aria-label={props.prompt ?? "Choices"}>
    {props.prompt && <p className="mb-2 font-medium text-pretty">{props.prompt}</p>}
    <div className={described ? "grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-2" : "flex flex-wrap gap-1.5"}>
      {options.map((option, index) => described
        ? <button key={index} type="button" disabled={!send} aria-pressed={sent === index} onClick={() => { setSent(index); send?.(option.message || option.label) }}
          className={cn(surface, focusRing, "group/choice flex min-w-0 items-start gap-2 px-3 py-2.5 text-left transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:bg-muted")}>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-pretty">{option.label}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground text-pretty">{option.description}</span>
          </span>
          <Icon icon={sent === index ? CheckmarkCircle02Icon : ArrowRight01Icon} size={16} className={cn("mt-0.5 shrink-0", sent === index ? "text-(--success)" : "text-muted-foreground group-hover/choice:text-foreground")} />
        </button>
        : <Button key={index} type="button" variant="outline" size="sm" disabled={!send} aria-pressed={sent === index}
          className={cn(focusRing, "aria-pressed:bg-muted aria-pressed:text-foreground")} onClick={() => { setSent(index); send?.(option.message || option.label) }}>
          {sent === index && <Icon icon={CheckmarkCircle02Icon} size={14} className="text-(--success)" />}{option.label}</Button>)}
    </div>
    {!send && <p className="mt-1.5 text-xs text-muted-foreground">Choices can be sent from chats that Helios runs.</p>}
  </div>
  return slot ? createPortal(group, slot) : group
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
          : field.kind === "select" ? <Select value={value} required={field.required} onValueChange={change}>
            <SelectTrigger id={control} className="w-full"><SelectValue placeholder={field.placeholder ?? "Choose…"} /></SelectTrigger>
            <SelectContent>{(field.options ?? []).map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent>
          </Select>
            : <Input id={control} value={value} required={field.required} placeholder={field.placeholder} onChange={event => change(event.target.value)} />}
      </div>
    })}
    <div className="flex justify-end"><Button type="submit" size="sm" className={focusRing} disabled={!send}>{props.submitLabel}</Button></div>
  </form>
}

function PickerView({ props }: Props<typeof schemas.picker>) {
  const field = useStateField("value", props.value)
  const options = (props.options ?? []).filter((option): option is string => typeof option === "string" && !!option)
  const label = useId()
  if (!options.length) return null
  const current = typeof field.value === "string" && options.includes(field.value) ? field.value : options[0]
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    {props.label && <span id={label} className="text-xs font-medium text-muted-foreground">{props.label}</span>}
    <div role="radiogroup" aria-labelledby={props.label ? label : undefined} aria-label={props.label ? undefined : "Options"} className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-muted p-0.5">
      {options.map(option => <button key={option} type="button" role="radio" aria-checked={option === current} onClick={() => field.setValue(option)}
        className={cn(focusRing, "rounded-md px-2.5 py-1 text-xs font-medium transition-colors", option === current ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}>{option}</button>)}
    </div>
  </div>
}

function gitHubRef(value: string): GitHubRef | undefined {
  const short = /^([\w.-]+\/[\w.-]+)#([1-9]\d{0,9})$/.exec(value.trim())
  return short ? { repo: short[1].toLowerCase(), number: Number(short[2]) } : gitHubRefFromUrl(value.trim())
}

function GitHubItemView({ props }: Props<typeof schemas.gitHubItem>) {
  const reference = typeof props.ref === "string" ? gitHubRef(props.ref) : undefined
  const label = props.ref?.replace(/^https:\/\/github\.com\//, "").replace(/\/(?:pull|issues)\//, "#")
  return <div className={cn(surface, "flex min-w-0 items-start gap-2.5 px-3 py-2.5")}>
    <Icon icon={GitPullRequestIcon} size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
    <div className="min-w-0">
      <p className="min-w-0 text-pretty">{reference ? <GitHubLink reference={reference}>{label}</GitHubLink> : <span>{label}</span>}{props.title && <span className="font-medium"> · {props.title}</span>}</p>
      {props.detail && <p className="mt-0.5 text-xs text-muted-foreground text-pretty">{props.detail}</p>}
    </div>
  </div>
}

function DiffSummaryView({ props }: Props<typeof schemas.diffSummary>) {
  const openGitHub = useContext(ChatGitHubLinks)
  const runId = useContext(PreviewLinkRun)
  const reference = typeof props.ref === "string" ? gitHubRef(props.ref) : undefined
  const rows = (props.files ?? []).filter(file => typeof file?.path === "string" && file.path)
  if (!rows.length) return null
  return <div className={cn(surface, "min-w-0 px-1 py-1")}>
    {props.title && <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{props.title}</p>}
    <ul className="flex min-w-0 flex-col">
      {rows.map((file, index) => {
        // Without a PR or commit to open, each row links to the file itself.
        if (!reference) return <li key={index} className="flex min-w-0 items-center gap-2 px-2 py-1.5">
          <span className="min-w-0 flex-1 truncate" title={file.path}><FileMention path={file.path} />{file.note && <span className="ms-1.5 text-xs text-muted-foreground">{file.note}</span>}</span>
          <DiffCounts additions={file.additions} deletions={file.deletions} compact />
        </li>
        const content = <>
          <FileTypeIcon path={file.path} />
          <span className="min-w-0 flex-1 truncate text-left" title={file.path}>{fileName(file.path)}<span className="ms-1.5 text-xs text-muted-foreground">{file.note ?? file.path.slice(0, Math.max(0, file.path.length - fileName(file.path).length - 1))}</span></span>
          <DiffCounts additions={file.additions} deletions={file.deletions} compact />
        </>
        return <li key={index} className="min-w-0">{openGitHub
          ? <button type="button" aria-label={`Open ${file.path} in ${props.ref}`} onClick={() => openGitHub(reference, runId)}
            className={cn(focusRing, "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted")}>{content}</button>
          : <div className="flex min-w-0 items-center gap-2 px-2 py-1.5">{content}</div>}</li>
      })}
    </ul>
  </div>
}

export const generativeUiLibrary = createLibrary({
  root: generativeUiRoot,
  components: [
    defineComponent({ ...schemas.stack, component: StackView }), defineComponent({ ...schemas.tabs, component: TabsView }),
    defineComponent({ ...schemas.card, component: CardView }), defineComponent({ ...schemas.text, component: TextView }),
    defineComponent({ ...schemas.callout, component: CalloutView }), defineComponent({ ...schemas.stats, component: StatsView }),
    defineComponent({ ...schemas.table, component: TableView }), defineComponent({ ...schemas.barChart, component: BarChartView }),
    defineComponent({ ...schemas.lineChart, component: LineChartView }), defineComponent({ ...schemas.breakdown, component: BreakdownView }),
    defineComponent({ ...schemas.steps, component: StepsView }), defineComponent({ ...schemas.tags, component: TagsView }),
    defineComponent({ ...schemas.findings, component: FindingsView }), defineComponent({ ...schemas.checks, component: ChecksView }),
    defineComponent({ ...schemas.compare, component: CompareView }),
    defineComponent({ ...schemas.checklist, component: ChecklistView }), defineComponent({ ...schemas.choices, component: ChoicesView }),
    defineComponent({ ...schemas.form, component: FormView }), defineComponent({ ...schemas.picker, component: PickerView }),
    defineComponent({ ...schemas.gitHubItem, component: GitHubItemView }), defineComponent({ ...schemas.diffSummary, component: DiffSummaryView }),
  ],
})
