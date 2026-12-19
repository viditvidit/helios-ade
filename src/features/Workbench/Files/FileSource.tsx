import syntax from "@/shared/highlightCode.module.css"
import { markdownCodeComponents, renderCodeToken } from "@/components/CodeTokens"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { useFileScroll } from "../useWorkbenchViewState"
import { highlightCode, type CodeNode } from "@/shared/highlightCode"
import { Markdown } from "@tanstack/markdown/react"
import { memo, useCallback, useLayoutEffect, useMemo, useRef } from "react"
import type { ComponentPropsWithoutRef, RefObject } from "react"
import { CodeLines, markMatch } from "./CodeLines"
import type { CodeLine, SourceMatch } from "./CodeLines"

export { renderCodeToken as renderToken }

function splitTokens(tokens: CodeNode[]) {
  const lines: { text: string; classes?: string }[][] = [[]]
  function visit(nodes: CodeNode[], classes?: string) {
    for (const node of nodes) {
      if (node.type === "text") {
        node.value.split("\n").forEach((text, index) => {
          if (index) lines.push([])
          if (text) lines[lines.length - 1].push({ text, classes })
        })
      } else if (node.type === "element") {
        const names = node.properties.className
        const nested = Array.isArray(names) ? names.join(" ") : undefined
        visit(node.children, classes && nested ? classes + " " + nested : nested ?? classes)
      }
    }
  }
  visit(tokens)
  return lines
}

export const FileSource = memo(function FileSource({ text, grammar, wrap, match }: { text: string; grammar?: string; wrap: boolean; match?: SourceMatch }) {
  const lines = useMemo(() => text.split("\n").map((text, index) => ({ text, number: index + 1 })), [text])
  return <HighlightedCodeLines lines={lines} grammar={grammar} viewer label="File source" wrap={wrap} match={match} />
})

export const HighlightedCodeLines = memo(function HighlightedCodeLines({ grammar, diff, ...props }: Omit<ComponentPropsWithoutRef<typeof CodeLines>, "renderLine"> & {
  grammar?: string
  diff?: boolean
}) {
  const { lines } = props
  const tokens = useMemo(() => {
    const result = new Map<number, ReturnType<typeof splitTokens>[number]>()
    const highlightSide = (side: "insert" | "delete") => {
      const source: string[] = []
      const indexes: number[] = []
      lines.forEach((line, index) => {
        if (diff && (line.number === undefined || (line.kind && line.kind !== side))) return
        indexes.push(index)
        source.push(diff && line.kind ? line.text.slice(1) : line.text)
      })
      const highlighted = highlightCode(source.join("\n"), grammar)
      if (!highlighted) return
      splitTokens(highlighted).forEach((tokens, row) => {
        const index = indexes[row]
        if (index !== undefined && (side === "insert" || lines[index].kind === "delete")) result.set(index, tokens)
      })
    }
    highlightSide("insert")
    if (diff && lines.some(line => line.kind === "delete")) highlightSide("delete")
    return result
  }, [diff, grammar, lines])

  const renderLine = useCallback((index: number, match?: SourceMatch) => {
    const lineTokens = tokens.get(index)
    if (!lineTokens) return
    const line: CodeLine = lines[index]
    const marker = diff && line.kind ? line.text.slice(0, 1) : ""
    let offset = marker.length
    return <>{markMatch(marker, match)}{lineTokens.map((token, index) => {
      const start = offset
      offset += token.text.length
      return <span key={index} className={token.classes}>{markMatch(token.text, match, start)}</span>
    })}</>
  }, [diff, lines, tokens])

  return <CodeLines {...props} renderLine={renderLine} />
})

const markdownComponents = markdownCodeComponents

function markdownDestination(href: string, path: string) {
  if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return
  const [target, ...hash] = href.split("#")
  try {
    const fragment = decodeURIComponent(hash.join("#"))
    const file = decodeURIComponent(target.split("?")[0])
    const parts = file.startsWith("/") ? [] : path.split("/").slice(0, -1)
    for (const part of file.split("/")) {
      if (!part || part === ".") continue
      if (part.includes("\0") || part.includes("\\")) return
      if (part === "..") {
        if (!parts.length) return
        parts.pop()
      } else parts.push(part)
    }
    return { path: file ? parts.join("/") : path, fragment }
  } catch {
    return
  }
}

function scrollToHeading(preview: HTMLElement | null, fragment: string) {
  if (!fragment) { preview?.scrollIntoView({ block: "start" }); return }
  const used = new Set<string>()
  for (const heading of preview?.querySelectorAll("h1, h2, h3, h4, h5, h6") ?? []) {
    const base = (heading.textContent ?? "").trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}_\- ]/gu, "").replace(/ /g, "-")
    let slug = base
    for (let suffix = 1; used.has(slug); suffix++) slug = `${base}-${suffix}`
    used.add(slug)
    if (slug === fragment || heading.id === fragment) {
      heading.scrollIntoView({ block: "start" })
      break
    }
  }
}

/** Relative links open files from the same root, and heading fragments scroll within the preview. */
export function linkedMarkdownComponents(path: string, navigate: RefObject<(path: string, fragment?: string) => void>, preview: RefObject<HTMLElement | null>) {
  return {
    ...markdownComponents,
    a({ href, ...props }: ComponentPropsWithoutRef<"a">) {
      const destination = href && markdownDestination(href, path)
      return <a {...props} href={href} target={destination ? undefined : "_blank"} rel="noreferrer"
        onClick={destination ? event => {
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          if (destination.path === path) scrollToHeading(preview.current, destination.fragment)
          else if (destination.path) navigate.current(destination.path, destination.fragment)
        } : undefined} />
    },
  }
}

export function FileMarkdown({ text, path, fragment, openFile }: {
  text: string; path: string; fragment?: string; openFile: (path: string, fragment?: string) => void
}) {
  const preview = useRef<HTMLElement>(null)
  useFileScroll(preview, "markdown")
  const navigate = useRef(openFile)
  useLayoutEffect(() => { navigate.current = openFile }, [openFile])
  useLayoutEffect(() => {
    if (fragment !== undefined) scrollToHeading(preview.current, fragment)
  }, [text, fragment])
  const components = useMemo(() => linkedMarkdownComponents(path, navigate, preview), [path])
  return <MarkdownSurface as="article" ref={preview} className={`min-h-0 flex-auto overflow-auto overscroll-contain bg-background p-[18px] ${syntax.syntax}`} tabIndex={0} aria-label="Markdown preview">
    <Markdown components={components}>{text}</Markdown>
  </MarkdownSurface>
}
