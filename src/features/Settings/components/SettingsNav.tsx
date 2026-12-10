import { useEffect, useRef, useState, type ReactNode, type Ref } from "react"
import { Search01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"
import { settingsSections, type SettingsSection } from "../sections"
import { settingsIndex } from "../settingsIndex"

type IndexedSetting = typeof settingsIndex[number]

const pillClass = "w-full group-data-[variant=navigation]/tabs-list:data-[state=active]:bg-[color-mix(in_srgb,#4f7bc8_13%,var(--background))] group-data-[variant=navigation]/tabs-list:data-[state=active]:text-[#315b99] dark:group-data-[variant=navigation]/tabs-list:data-[state=active]:text-[#a2c1f2] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"

/** Brings a found setting into view, briefly highlights its row, and focuses its control. */
function revealSetting(anchor: string) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const element = document.getElementById(anchor)
    if (!element) return
    const target = element.closest<HTMLElement>("[data-setting-row]") ?? element
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches
    target.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" })
    target.setAttribute("data-search-hit", "")
    window.setTimeout(() => target.removeAttribute("data-search-hit"), 1600)
    if (element.matches("input, button, select, textarea, [role=radiogroup]")) element.focus({ preventScroll: true })
  }))
}

/** The Settings heading, a search field, and the section pills; matching settings list beneath their section. */
export function SettingsNav({ header, headingRef, selectSection }: {
  header?: ReactNode
  headingRef: Ref<HTMLHeadingElement>
  selectSection: (section: SettingsSection) => void
}) {
  const [query, setQuery] = useState("")
  const searchRef = useRef<HTMLInputElement>(null)
  const needle = query.trim().toLowerCase()

  // "/" focuses the search field unless the user is already typing somewhere.
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox]")) return
      event.preventDefault()
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    window.addEventListener("keydown", focusSearch)
    return () => window.removeEventListener("keydown", focusSearch)
  }, [])
  const matches = (text: string) => text.toLowerCase().includes(needle)
  const results = needle ? settingsIndex.filter(item => matches(item.title) || matches(item.keywords ?? "")) : []
  const sections = needle
    ? settingsSections.filter(section => matches(section.title) || matches(section.description) || results.some(item => item.section === section.id))
    : settingsSections

  function open(item: IndexedSetting) {
    selectSection(item.section)
    revealSetting(item.anchor)
  }

  return <aside aria-label="Settings" className="box-content flex w-(--sidebar-width,256px) shrink-0 flex-col border-e border-border/30">
    {header}
    <h1 className="px-4 pt-1 pb-2.5 text-[length:15px] font-semibold tracking-tight outline-none" ref={headingRef} tabIndex={-1}>Settings</h1>
    <div className="relative mx-2.5 mb-2">
      <Icon icon={Search01Icon} size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input ref={searchRef} type="search" aria-label="Search settings" placeholder="Search settings" value={query}
        className="h-8 border-border/30 bg-muted/40 ps-8 pe-8 text-[13px] shadow-none placeholder:text-muted-foreground/70 focus:border-border focus:bg-card"
        onChange={event => setQuery(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key === "Escape" && query) { event.preventDefault(); setQuery("") }
          else if (event.key === "Enter" && results[0]) { event.preventDefault(); open(results[0]) }
        }} />
      {!query && <Kbd className="absolute end-2 top-1/2 -translate-y-1/2 h-4 min-w-4 bg-transparent px-1 text-[11px] text-muted-foreground/70">/</Kbd>}
    </div>
    <TabsList data-workspace-focus tabIndex={-1} aria-label="Settings sections" className="w-full min-h-0 overflow-y-auto px-2.5 pb-3" variant="navigation">
      {sections.map(({ id, title }) => {
        const index = settingsSections.findIndex(section => section.id === id)
        const found = results.filter(item => item.section === id)
        return <div key={id} className="flex flex-col gap-0.5" role="none">
          <TabsTrigger className={pillClass} value={id} aria-keyshortcuts={index < 9 ? `Meta+${index + 1} Control+${index + 1}` : undefined}>{title}</TabsTrigger>
          {found.length > 0 && <div role="group" aria-label={`Matching ${title} settings`} className="mb-1 flex flex-col">
            {found.map(item => <button key={item.anchor} type="button" onClick={() => open(item)}
              className="ms-3 truncate rounded-md border-s border-border/60 px-2.5 py-1 text-start text-[12.5px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
              {item.title}
            </button>)}
          </div>}
        </div>
      })}
      {needle && !sections.length && <p role="status" className="px-2.5 py-2 text-[13px] text-muted-foreground">No settings match “{query.trim()}”.</p>}
    </TabsList>
  </aside>
}
