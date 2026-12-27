import { useCallback, useLayoutEffect, useState, type RefObject } from "react"
import { useLiveTurns } from "./liveTurns"
import type { Turn } from "@/features/Sessions"
import { FileFind, type SourceMatch } from "@/features/Workbench"

const highlightName = "helios-transcript-match"

export function TranscriptFind({ transcript, revision, pauseAutoFollow, loadFull }: {
  transcript: RefObject<HTMLDivElement | null>
  revision: Turn[]
  pauseAutoFollow: () => void
  loadFull?: () => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  const visible = useLiveTurns(open ? revision : undefined)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [index, setIndex] = useState<{ text: string; nodes: { node: Text; start: number }[] }>({ text: "", nodes: [] })
  useLayoutEffect(() => {
    const node = transcript.current
    if (!node) return
    if (!open) { delete node.dataset.findOpen; return }
    // Ensure off-screen virtualized turns are rendered while Find indexes and navigates matches.
    node.dataset.findOpen = ""
    let text = ""
    const nodes: typeof index.nodes = []
    for (const message of node.querySelectorAll('[data-slot="message-content"]')) {
      if (!message.getClientRects().length) continue
      if (text) text += "\n"
      const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const current = walker.currentNode as Text
        if (!current.length || current.parentElement?.closest('[aria-hidden="true"], [hidden], .sr-only, textarea')) continue
        nodes.push({ node: current, start: text.length })
        text += current.data
      }
    }
    setIndex({ text, nodes })
    return () => { delete node.dataset.findOpen }
  }, [open, transcript, visible])

  const showMatch = useCallback((match?: SourceMatch) => {
    CSS.highlights?.delete(highlightName)
    if (!match) return
    const first = index.nodes.find(({ node, start }) => start <= match.start && start + node.length > match.start)
    const last = index.nodes.find(({ node, start }) => start < match.end && start + node.length >= match.end)
    if (!first?.node.isConnected || !last?.node.isConnected) return
    const range = new Range()
    range.setStart(first.node, match.start - first.start)
    range.setEnd(last.node, match.end - last.start)
    if (typeof Highlight !== "undefined") CSS.highlights.set(highlightName, new Highlight(range))
    const scroller = transcript.current?.parentElement
    if (scroller) {
      pauseAutoFollow()
      const top = range.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      scroller.scrollBy({ top: top - scroller.clientHeight / 3, behavior: "instant" })
    }
  }, [index, pauseAutoFollow, transcript])

  useLayoutEffect(() => () => { if (open) CSS.highlights?.delete(highlightName) }, [open])

  return <div className="pointer-events-none absolute end-3 top-(--transcript-find-top,0.5rem) z-3">
    <FileFind shortcutOnly label="Find in conversation" text={open ? index.text : ""} open={open} onOpenChange={setOpen} onMatch={showMatch} footer={loadFull && <div>
      <button type="button" className="rounded px-2 py-1 text-xs hover:bg-accent" disabled={loading} onClick={() => {
        setLoading(true); setError("")
        void loadFull().catch(error => setError(String(error))).finally(() => setLoading(false))
      }}>{loading ? "Loading history…" : "Load full history"}</button>
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </div>} />
  </div>
}
