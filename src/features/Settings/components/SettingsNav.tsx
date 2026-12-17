import { useState, type ReactNode, type Ref } from "react"
import { NavigationSearch, NavigationSidebar, navigationPillClass } from "@/components/NavigationSidebar"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"
import { settingsSections, type SettingsSection } from "../sections"
import { settingsIndex } from "../settingsIndex"

type IndexedSetting = typeof settingsIndex[number]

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
  selectSection: (section: SettingsSection, anchor?: string) => void
}) {
  const [query, setQuery] = useState("")
  const needle = query.trim().toLowerCase()

  const matches = (text: string) => text.toLowerCase().includes(needle)
  const results = needle ? settingsIndex.filter(item => matches(item.title) || matches(item.keywords ?? "")) : []
  const sections = needle
    ? settingsSections.filter(section => matches(section.title) || matches(section.description) || results.some(item => item.section === section.id))
    : settingsSections

  function open(item: IndexedSetting) {
    selectSection(item.section, item.anchor)
    revealSetting(item.anchor)
  }

  return <NavigationSidebar title="Settings" header={header} headingRef={headingRef}>
    <NavigationSearch label="Search settings" value={query} onChange={setQuery} onEnter={results[0] ? () => open(results[0]) : undefined} />
    <TabsList data-workspace-focus tabIndex={-1} aria-label="Settings sections" className="w-full min-h-0 overflow-y-auto px-2.5 pb-3" variant="navigation">
      {sections.map(({ id, title }) => {
        const index = settingsSections.findIndex(section => section.id === id)
        const found = results.filter(item => item.section === id)
        return <div key={id} className="flex flex-col gap-0.5" role="none">
          <TabsTrigger className={navigationPillClass} value={id} aria-keyshortcuts={index < 9 ? `Meta+${index + 1} Control+${index + 1}` : undefined}>{title}</TabsTrigger>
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
  </NavigationSidebar>
}
