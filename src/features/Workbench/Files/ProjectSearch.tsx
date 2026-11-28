import { Search01Icon } from "@hugeicons/core-free-icons"
import { useWorkspaceAccess } from "@/features/Hub"
import { useEffect, useRef, useState } from "react"
import { Icon } from "@/components/ui/icon"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"

type SearchScope = "names" | "contents"
const contentsCommand = "/contents"

export function parseProjectSearch(query: string): { scope: SearchScope; term: string } {
  const value = query.trim()
  const prefix = /^\/contents(?:\s+|$)/i.exec(value)
  return prefix ? { scope: "contents", term: value.slice(prefix[0].length) } : { scope: "names", term: value }
}
type ProjectHit = { path: string; line: number | null; excerpt: string | null }
type SearchResult = { entries: ProjectHit[]; limited: boolean }
type Response = { key: string; data?: SearchResult; error?: string }

export function useProjectSearch(directory: string, query: string, scope: SearchScope, revision: number, paths?: readonly string[]) {
  const { invoke } = useWorkspaceAccess()
  const [response, setResponse] = useState<Response>()
  const term = query.trim()
  const key = JSON.stringify([directory, term, scope, revision, paths])
  const current = response?.key === key ? response : undefined

  useEffect(() => {
    if (!term || paths?.length === 0) return
    let cancelled = false
    const timeout = window.setTimeout(() => {
      invoke<SearchResult>("project_search", { directory, query: term, contents: scope === "contents", paths })
        .then((data) => { if (!cancelled) setResponse({ key, data }) })
        .catch((error: unknown) => { if (!cancelled) setResponse({ key, error: String(error) }) })
    }, 180)
    return () => { cancelled = true; window.clearTimeout(timeout) }
  }, [directory, term, scope, paths, key, invoke])

  return { ...current, pending: Boolean(term && paths?.length !== 0 && !current) }
}

export function ProjectSearchInput({ target, query, setQuery }: {
  target: "changed files" | "project files"
  query: string
  setQuery: (query: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const { scope } = parseProjectSearch(query)
  const label = scope === "names" ? `Search ${target}` : `Search contents of ${target}`
  return <div className="px-3">
    <InputGroup className="h-[30px] border-border/30 bg-card transition-none dark:bg-card">
      <InputGroupAddon><Icon icon={Search01Icon} size={14} /></InputGroupAddon>
      <InputGroupInput data-project-file-search={target === "project files" ? "" : undefined} className="appearance-none text-[length:12px] text-foreground shadow-none transition-none" ref={input} type="search" aria-label={label} placeholder={`Search ${target}…`}
        value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      {scope === "names" && <InputGroupAddon align="inline-end">
        <InputGroupButton className="font-mono text-[length:11px]/[1.4] text-muted-foreground" aria-label="Search file contents" onClick={() => {
          setQuery(contentsCommand + " " + query.trimStart())
          input.current?.focus()
        }}>{contentsCommand}</InputGroupButton>
      </InputGroupAddon>}
    </InputGroup>
  </div>
}
