import { invoke, isTauri } from "@tauri-apps/api/core"
import { useEffect, useState, type RefObject } from "react"

const mark = "helios-composer-spelling"
const excluded = "[data-token], [data-code-block], [data-code-caret], [data-inline-code]"

export function useComposerSpelling(field: RefObject<HTMLDivElement | null>, value: string, skillNames?: readonly string[]) {
  const supported = isTauri() && navigator.platform.startsWith("Mac") && typeof Highlight !== "undefined" && Boolean(CSS.highlights)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    if (!supported || unavailable || !value.trim()) return
    const ranges: Range[] = []
    let cancelled = false
    const timer = window.setTimeout(() => {
      const editor = field.current
      if (!editor) return
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
      const parts: { node: Text; text: string; start: number }[] = []
      let text = ""
      for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
        if (!node.length || node.parentElement?.closest("[data-markdown-delimiter]")) continue
        if (node.parentElement?.closest(excluded)) {
          text += " "
          continue
        }
        parts.push({ node, text: node.data, start: text.length })
        text += node.data
        if (text.length >= 16_000) break
      }
      // Preserve UTF-16 offsets while hiding unfinished mentions and URLs from the dictionary.
      const prose = text.slice(0, 16_000).replace(/(?:^|(?<=\s))@[^\s]+|https?:\/\/\S+/g, match => " ".repeat(match.length))
      if (!prose.trim()) return
      void invoke<[number, number][]>("composer_spelling", { text: prose }).then(errors => {
        if (cancelled || field.current !== editor) return
        const highlight = CSS.highlights.get(mark) ?? new Highlight()
        CSS.highlights.set(mark, highlight)
        for (const { node, text, start } of parts) {
          if (!editor.contains(node) || node.data !== text) continue
          for (const [from, to] of errors) {
            if (from >= start + text.length) break
            if (to <= start) continue
            const range = document.createRange()
            range.setStart(node, Math.max(0, from - start))
            range.setEnd(node, Math.min(text.length, to - start))
            highlight.add(range)
            ranges.push(range)
          }
        }
      }, () => { if (!cancelled) setUnavailable(true) })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      const highlight = CSS.highlights.get(mark)
      for (const range of ranges) highlight?.delete(range)
    }
  }, [field, skillNames, supported, unavailable, value])

  return !supported || unavailable
}
