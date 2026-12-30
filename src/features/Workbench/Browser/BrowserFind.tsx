import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon } from "@hugeicons/core-free-icons"
import { invoke } from "@tauri-apps/api/core"
import { useEffect, useRef, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { Input } from "@/components/ui/input"

function find(sessionId: string, query: string, backwards = false) {
  return invoke<boolean | null>("browser_control", { sessionId, action: { kind: "find", query, backwards } })
}

export function BrowserFind({ tabId, close }: { tabId: string; close: () => void }) {
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("")
  const version = useRef(0)
  useEffect(() => () => {
    version.current++
    void find(tabId, "").catch(() => {})
  }, [tabId])

  async function search(value: string, backwards = false) {
    const request = ++version.current
    setStatus("")
    try {
      const found = await find(tabId, value, backwards)
      if (request === version.current && value && found === false) setStatus("No matches")
    } catch (error) {
      if (request === version.current) setStatus(String(error))
    }
  }

  return <div className="flex items-center gap-1 border-t border-border/30 px-2 py-1" data-slot="code-find"
    onKeyDown={event => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.stopPropagation(); close() } }}>
    <Input autoFocus className="h-7 min-w-0 flex-1 text-xs" aria-label="Find in page" placeholder="Find in page…" value={query}
      onChange={event => { setQuery(event.target.value); void search(event.target.value) }}
      onKeyDown={event => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing && query) {
          event.preventDefault()
          void search(query, event.shiftKey)
        }
      }} />
    <span className="max-w-[40%] text-xs text-muted-foreground" role="status">{status}</span>
    <IconButton size="icon-xs" label="Previous match" disabled={!query} onClick={() => void search(query, true)}><Icon icon={ArrowUp01Icon} /></IconButton>
    <IconButton size="icon-xs" label="Next match" disabled={!query} onClick={() => void search(query)}><Icon icon={ArrowDown01Icon} /></IconButton>
    <IconButton size="icon-xs" label="Close find" onClick={close}><Icon icon={Cancel01Icon} /></IconButton>
  </div>
}
