import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { useState, type ReactNode, type RefObject } from "react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export function ViewerMenu({ label, options, index, onChange }: {
  label: string; options: string[]; index: number; onChange: (index: number) => void
}) {
  return <Select value={String(index)} onValueChange={value => onChange(Number(value))}>
    <SelectTrigger size="sm" aria-label={label} className="max-w-44 min-w-0 gap-1 border-0 bg-transparent data-[size=sm]:h-6 data-[size=sm]:px-1.5 data-[size=sm]:text-xs focus-visible:bg-background">
      <SelectValue />
    </SelectTrigger>
    <SelectContent align="center">
      {options.map((option, i) => <SelectItem key={i} value={String(i)} className="text-xs">{option}</SelectItem>)}
    </SelectContent>
  </Select>
}

export function PageControls({ unit, page, total, displayed, onChange, viewport, children }: {
  unit: "page" | "slide"; page: number; total: number; displayed?: number; onChange: (page: number) => void
  viewport: RefObject<HTMLElement | null>; children?: ReactNode
}) {
  const [draft, setDraft] = useState<string>()
  const name = unit === "slide" ? "Slide" : "Page"
  const digits = String(total).length
  function go(next: number) {
    if (next >= 1 && next <= total && next !== page) onChange(next)
  }
  return <div role="group" aria-label={name + " controls"} className="mb-2 flex max-w-full shrink-0 flex-wrap items-center justify-center self-center rounded-full border border-border/30 bg-sidebar-accent px-1.5 py-1 text-xs tabular-nums [&>button:focus-visible]:bg-accent [&>button[aria-disabled=true]]:opacity-40">
    <Button type="button" size="icon-xs" variant="ghost" aria-label={`Previous ${unit}`} title={`Previous ${unit} (Left arrow)`} aria-disabled={page === 1} onClick={() => go(page - 1)}>
      <Icon icon={ArrowLeft01Icon} />
    </Button>
    <form className="flex items-center gap-0.5" onSubmit={event => {
      event.preventDefault()
      if (draft && /^\d+$/.test(draft)) go(Number(draft))
      setDraft(undefined)
      viewport.current?.focus({ preventScroll: true })
    }}>
      <input type="text" inputMode="numeric" aria-label={`${name} number, ${total} ${unit}s total`}
        title={`Enter a ${unit} number and press Enter`} maxLength={digits}
        style={{ width: `${Math.max(2, digits) + 1}ch` }} value={draft ?? page}
        onChange={event => setDraft(event.target.value)} onFocus={event => event.target.select()}
        onBlur={() => setDraft(undefined)} onKeyDown={event => {
          if (event.key !== "Escape") return
          event.preventDefault()
          event.stopPropagation()
          viewport.current?.focus({ preventScroll: true })
        }} className="rounded-sm bg-transparent text-center focus-visible:bg-background" />
      <span className="whitespace-nowrap text-muted-foreground" aria-hidden="true">/ {total}</span>
    </form>
    <span className="sr-only" aria-live="polite">{displayed && `${name} ${displayed} of ${total}`}</span>
    <Button type="button" size="icon-xs" variant="ghost" aria-label={`Next ${unit}`} title={`Next ${unit} (Right arrow)`} aria-disabled={page === total} onClick={() => go(page + 1)}>
      <Icon icon={ArrowRight01Icon} />
    </Button>
    {children}
  </div>
}
