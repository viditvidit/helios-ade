import { common, createLowlight } from "lowlight"
import dockerfile from "highlight.js/lib/languages/dockerfile"
import { Markdown } from "@tanstack/markdown/react"
import { useLayoutEffect, useMemo, useRef } from "react"
import type { ComponentPropsWithoutRef, ReactNode } from "react"

const syntax = createLowlight({ ...common, dockerfile })
type CodeNode = ReturnType<typeof syntax.highlight>["children"][number]
export type SourceMatch = { start: number; end: number }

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

export function FileSource({ text, grammar, wrap, match }: { text: string; grammar?: string; wrap: boolean; match?: SourceMatch }) {
  const viewport = useRef<HTMLDivElement>(null)
  const { tokens, lines } = useMemo(() => {
    const count = text.split("\n").length
    return { tokens: highlight(text, grammar), lines: Array.from({ length: count }, (_, index) => index + 1).join("\n") }
  }, [grammar, text])

  const content = useMemo(() => {
    let offset = 0
    function renderText(value: string) {
      const start = offset
      offset += value.length
      if (!match || match.end <= start || match.start >= offset) return value
      const from = Math.max(0, match.start - start)
      const to = Math.min(value.length, match.end - start)
      return <>{value.slice(0, from)}<mark>{value.slice(from, to)}</mark>{value.slice(to)}</>
    }
    return tokens?.map((token, index) => renderToken(token, index, renderText)) ?? renderText(text)
  }, [match, text, tokens])

  useLayoutEffect(() => {
    const scroller = viewport.current
    const mark = scroller?.querySelector("mark")
    if (!scroller || !mark) return
    const bounds = scroller.getBoundingClientRect()
    const target = mark.getBoundingClientRect()
    const left = bounds.left + (scroller.querySelector(".file-lines")?.getBoundingClientRect().width ?? 0)
    if (target.top < bounds.top || target.bottom > bounds.bottom) {
      scroller.scrollTop += target.top - bounds.top - scroller.clientHeight / 3
    }
    if (target.left < left || target.right > bounds.right) {
      scroller.scrollLeft += target.left - left - 10
    }
  }, [match, wrap])

  return <div ref={viewport} className="file-source" data-wrap={wrap || undefined} tabIndex={0} role="region" aria-label="File source">
    {!wrap && <pre className="file-lines" aria-hidden="true">{lines}</pre>}
    <pre><code>{content}</code></pre>
  </div>
}

const markdownComponents = {
  code({ className, children, ...props }: ComponentPropsWithoutRef<"code">) {
    const grammar = className?.match(/\blanguage-(\S+)/)?.[1]
    const tokens = typeof children === "string" ? highlight(children, grammar) : undefined
    return <code className={className} {...props}>
      {tokens?.map((token, index) => renderToken(token, index, (value) => value)) ?? children}
    </code>
  },
  a(props: ComponentPropsWithoutRef<"a">) {
    return <a {...props} target={props.href?.startsWith("#") ? undefined : "_blank"} rel="noreferrer" />
  },
}

export function FileMarkdown({ text }: { text: string }) {
  return <article className="message-markdown file-markdown" tabIndex={0} aria-label="Markdown preview">
    <Markdown components={markdownComponents}>{text}</Markdown>
  </article>
}
