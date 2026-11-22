import { Slider } from "radix-ui"
import { resolveReasoningEffort, type Model } from "@/shared/runner"

export function effortLabel(effort?: string) {
  if (effort === "xhigh") return "Extra high"
  return effort ? effort.charAt(0).toUpperCase() + effort.slice(1) : "Default"
}

export function ReasoningEffortSlider({ model, preferred, choose }: {
  model: Model
  preferred?: string
  choose: (effort?: string) => void
}) {
  const supported = model.reasoningEfforts
  if (!supported?.length) return null

  const modelDefault = model.defaultReasoningEffort
  const options: readonly (string | undefined)[] = modelDefault && supported.includes(modelDefault) ? supported : [undefined, ...supported]
  const index = Math.max(0, options.indexOf(resolveReasoningEffort(model, preferred)))
  const label = effortLabel(options[index])
  return <div className="border-t px-3 py-2.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
      <span className="text-muted-foreground">Reasoning effort</span>
      <span className="font-medium">{label}</span>
    </div>
    {options.length > 1 && <Slider.Root value={[index]} max={options.length - 1} step={1}
      onValueChange={([next]) => choose(options[next])}
      className="effort-slider relative mt-1 flex h-8 w-full touch-none select-none items-center">
      <Slider.Track className="relative h-5 w-full grow rounded-md bg-muted">
        <Slider.Range className="effort-slider-fill absolute h-full rounded-md" />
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
