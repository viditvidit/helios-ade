import { useState } from "react"
import { Slider } from "radix-ui"
import { resolveReasoningEffort, type Model } from "@/shared/runner"

export function effortLabel(effort?: string, labels?: Model["reasoningEffortLabels"]) {
  if (effort && labels && Object.hasOwn(labels, effort)) return labels[effort]
  if (effort === "xhigh") return "Extra high"
  return effort ? effort.charAt(0).toUpperCase() + effort.slice(1) : "Default"
}

export function reasoningEffortOptions(model: Model): readonly (string | undefined)[] {
  const supported = model.reasoningEfforts
  if (!supported?.length) return []
  const modelDefault = model.defaultReasoningEffort
  return modelDefault && supported.includes(modelDefault) ? supported : [undefined, ...supported]
}

export function ReasoningEffortSlider({ model, preferred, choose }: {
  model: Model
  preferred?: string
  choose: (effort?: string) => void
}) {
  const [interacted, setInteracted] = useState(false)
  const supported = model.reasoningEfforts
  const options = reasoningEffortOptions(model)
  if (!supported?.length || !options.length) return null

  const index = Math.max(0, options.indexOf(resolveReasoningEffort(model, preferred)))
  const label = effortLabel(options[index], model.reasoningEffortLabels)
  const motion = interacted ? "motion-safe:transition-[left,right] motion-safe:duration-120 motion-safe:ease-[cubic-bezier(.2,0,0,1)]" : ""
  const thumbMotion = interacted ? "motion-safe:[&>span:has(>[role=slider])]:transition-[left,right] motion-safe:[&>span:has(>[role=slider])]:duration-120 motion-safe:[&>span:has(>[role=slider])]:ease-[cubic-bezier(.2,0,0,1)]" : ""
  return <div className="border-t px-3 py-2.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
      <span className="text-muted-foreground">Reasoning effort</span>
      <span className="font-medium">{label}</span>
    </div>
    {options.length > 1 && <Slider.Root value={[index]} max={options.length - 1} step={1}
      onPointerDown={() => setInteracted(true)}
      onKeyDown={() => setInteracted(true)}
      onValueChange={([next]) => { setInteracted(true); choose(options[next]) }}
      className={`${thumbMotion} relative mt-1 flex h-8 w-full touch-none select-none items-center`}>
      <Slider.Track className="relative h-5 w-full grow cursor-pointer rounded-md bg-muted">
        <Slider.Range className={`bg-[linear-gradient(90deg,var(--helios-mark-start),var(--helios-mark-middle)_52%,var(--helios-mark-end))] ${motion} absolute h-full rounded-md`} />
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-between px-2.5">
          {options.map((effort, stop) => <span key={effort ?? ""} className={`h-1.5 w-0.5 rounded-full ${stop <= index ? "bg-white" : "bg-muted-foreground"}`} />)}
        </span>
      </Slider.Track>
      <Slider.Thumb aria-label="Reasoning effort" aria-valuetext={label}
        className="block size-5 cursor-grab rounded-md border border-[var(--helios-mark-end)] bg-popover shadow-sm active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
    </Slider.Root>}
    {preferred && !supported.includes(preferred) && <p className="mt-1 text-xs text-muted-foreground">
      {effortLabel(preferred)} is saved for supported models.
    </p>}
  </div>
}
