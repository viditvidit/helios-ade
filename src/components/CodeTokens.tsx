import { isValidElement, type ComponentPropsWithoutRef, type ReactNode } from "react"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { highlightCode, type CodeNode } from "@/shared/highlightCode"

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
    const code = <pre {...props}>{children}</pre>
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
