import { common, createLowlight } from "lowlight"
import dockerfile from "highlight.js/lib/languages/dockerfile"
import { Markdown } from "@tanstack/markdown/react"
import { useLayoutEffect, useMemo, useRef } from "react"
import type { ComponentPropsWithoutRef, ReactNode } from "react"
import { CodeLines, markMatch } from "./CodeLines"
import type { CodeLine, SourceMatch } from "./CodeLines"

const syntax = createLowlight({ ...common, dockerfile })
type CodeNode = ReturnType<typeof syntax.highlight>["children"][number]

function renderToken(node: CodeNode, index: number, renderText: (value: string) => ReactNode) {
  if (node.type === "text") return renderText(node.value)
  if (node.type !== "element") return null
  const classes = node.properties.className
  return <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
    {node.children.map((child, index) => renderToken(child, index, renderText))}
  </span>
}

function highlight(text: string, grammar?: string) {
  return grammar && syntax.registered(grammar) ? syntax.highlight(grammar, text).children : undefined
}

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

export function FileSource({ text, grammar, wrap, match }: { text: string; grammar?: string; wrap: boolean; match?: SourceMatch }) {
  const lines = useMemo(() => text.split("\n").map((text, index) => ({ text, number: index + 1 })), [text])
  return <HighlightedCodeLines lines={lines} grammar={grammar} className="file-source" label="File source" wrap={wrap} match={match} />
}

export function HighlightedCodeLines({ grammar, diff, ...props }: Omit<ComponentPropsWithoutRef<typeof CodeLines>, "renderLine"> & {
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
      const highlighted = highlight(source.join("\n"), grammar)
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

  return <CodeLines {...props} renderLine={(index, match) => {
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
  }} />
}

const markdownComponents = {
  code({ className, children, ...props }: ComponentPropsWithoutRef<"code">) {
    const grammar = className?.match(/\blanguage-(\S+)/)?.[1]
    const tokens = typeof children === "string" ? highlight(children, grammar) : undefined
    return <code className={className} {...props}>
      {tokens?.map((token, index) => renderToken(token, index, (value) => value)) ?? children}
    </code>
  },
}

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

export function FileMarkdown({ text, path, fragment, openFile }: {
  text: string; path: string; fragment?: string; openFile: (path: string, fragment?: string) => void
}) {
  const preview = useRef<HTMLElement>(null)
  const navigate = useRef(openFile)
  useLayoutEffect(() => { navigate.current = openFile }, [openFile])
  useLayoutEffect(() => {
    if (fragment !== undefined) scrollToHeading(preview.current, fragment)
  }, [text, fragment])
  const components = useMemo(() => ({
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
  }), [path])
  return <article ref={preview} className="message-markdown file-markdown" tabIndex={0} aria-label="Markdown preview">
    <Markdown components={components}>{text}</Markdown>
  </article>
}
