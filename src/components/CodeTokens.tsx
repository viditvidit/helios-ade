import { isValidElement, useLayoutEffect, useRef, type ComponentPropsWithoutRef, type ReactNode, type RefObject } from "react"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { highlightCode, type CodeNode } from "@/shared/highlightCode"

function scrollableAncestor(node: HTMLElement) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const overflowY = getComputedStyle(parent).overflowY
    if ((overflowY === "auto" || overflowY === "scroll") && parent.scrollHeight > parent.clientHeight + 1) return parent
  }
}

/**
 * WebKit latches vertical wheel gestures to a horizontally-scrollable code block (even when it has no vertical overflow)
 * and drops `deltaY` instead of scrolling the parent pane. Forward vertical movement whenever the inner box cannot scroll that way.
 */
export function useCodeScrollPassthrough(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const forward = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const deltaY = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * node.clientHeight : event.deltaY
      const canScrollY = node.scrollHeight > node.clientHeight + 1 && (
        (deltaY < 0 && node.scrollTop > 0) ||
        (deltaY > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 1)
      )
      if (canScrollY) return
      const pane = scrollableAncestor(node)
      if (!pane) return
      event.preventDefault()
      pane.scrollBy({ top: deltaY })
    }
    const update = () => {
      if (node.scrollWidth > node.clientWidth) node.addEventListener("wheel", forward, { passive: false })
      else node.removeEventListener("wheel", forward)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    if (node.firstElementChild) observer.observe(node.firstElementChild)
    return () => { observer.disconnect(); node.removeEventListener("wheel", forward) }
  }, [ref])
}

function MarkdownPre(props: ComponentPropsWithoutRef<"pre"> & { "data-lang"?: string }) {
  const ref = useRef<HTMLPreElement>(null)
  useCodeScrollPassthrough(ref)
  return <pre ref={ref} {...props} />
}

export function renderCodeToken(node: CodeNode, index: number, renderText?: (value: string) => ReactNode): ReactNode {
  if (node.type === "text") return renderText ? renderText(node.value) : node.value
  if (node.type !== "element") return null
  const classes = node.properties.className
  return <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
    {node.children.map((child, childIndex) => renderCodeToken(child, childIndex, renderText))}
  </span>
}

export const markdownCodeComponents = {
  pre({ children, ...props }: ComponentPropsWithoutRef<"pre"> & { "data-lang"?: string }) {
    const code = <MarkdownPre {...props}>{children}</MarkdownPre>
    if (props["data-lang"]?.toLowerCase() !== "mermaid" || !isValidElement<{ children?: ReactNode }>(children)) return code
    const source = children.props.children
    return typeof source === "string" ? <MermaidDiagram source={source} fallback={code} /> : code
  },
  code({ className, children, ...props }: ComponentPropsWithoutRef<"code">) {
    const grammar = className?.match(/\blanguage-(\S+)/)?.[1]
    const tokens = typeof children === "string" ? highlightCode(children, grammar) : undefined
    return <code className={className} {...props}>
      {tokens?.map((token, index) => renderCodeToken(token, index)) ?? children}
    </code>
  },
}
