import { useEffect, useRef, type KeyboardEvent, type ReactNode, type Ref } from "react"
import { Search01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"

export const navigationPillClass = "w-full group-data-[variant=navigation]/tabs-list:data-[state=active]:bg-[color-mix(in_srgb,#4f7bc8_13%,var(--background))] group-data-[variant=navigation]/tabs-list:data-[state=active]:text-[#315b99] dark:group-data-[variant=navigation]/tabs-list:data-[state=active]:text-[#a2c1f2] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"

export function NavigationSidebar({ title, header, headingRef, children }: {
  title: string
  header?: ReactNode
  headingRef?: Ref<HTMLHeadingElement>
  children: ReactNode
}) {
  return <aside aria-label={title} className="box-content flex w-(--sidebar-width,256px) max-w-[42%] shrink-0 flex-col border-e border-border/30">
    {header}
    <h1 ref={headingRef} tabIndex={-1} className="px-4 pt-1 pb-2.5 text-[length:15px] font-semibold tracking-tight outline-none">{title}</h1>
    {children}
  </aside>
}

export function NavigationSearch({ label, value, onChange, onEnter }: {
  label: string
  value: string
  onChange: (value: string) => void
  onEnter?: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    function focusSearch(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return
      if (!input.current?.getClientRects().length || input.current.closest("[inert]")) return
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=dialog], [role=menu], [role=listbox]")) return
      event.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener("keydown", focusSearch)
    return () => window.removeEventListener("keydown", focusSearch)
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" && value) {
      event.preventDefault()
      onChange("")
    } else if (event.key === "Enter" && onEnter) {
      event.preventDefault()
      onEnter()
    }
  }

  return <div className="relative mx-2.5 mb-2">
    <Icon icon={Search01Icon} size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
    <Input ref={input} type="search" aria-label={label} placeholder={label} value={value}
      className="h-8 border-border/30 bg-muted/40 ps-8 pe-8 text-[13px] shadow-none placeholder:text-muted-foreground/70 focus:border-border focus:bg-card"
      onChange={event => onChange(event.currentTarget.value)} onKeyDown={onKeyDown} />
    {!value && <Kbd aria-hidden="true" className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 h-4 min-w-4 bg-transparent px-1 text-[11px] text-muted-foreground/70">/</Kbd>}
  </div>
}
