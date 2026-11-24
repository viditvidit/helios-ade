import syntax from "@/shared/highlightCode.module.css"
import { useMemo } from "react"
import { CopyButton } from "./CopyButton"
import { highlightCode, type CodeNode } from "@/shared/highlightCode"

function renderToken(node: CodeNode, index: number) {
  if (node.type === "text") return node.value
  if (node.type !== "element") return null
  const classes = node.properties.className
  return <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
    {node.children.map(renderToken)}
  </span>
}

export function MessageCode({ text, language }: { text: string; language?: string }) {
  const tokens = useMemo(() => highlightCode(text, language), [text, language])
  return <div data-message-code className={`my-2 min-w-0 rounded-md border bg-muted ${syntax.syntax}`}>
    <div className="flex items-center justify-between gap-2 px-2 pt-1">
      <span className="min-w-0 truncate text-xs text-muted-foreground">{language || "Code"}</span>
      <CopyButton text={text} content="code" />
    </div>
    <pre className="max-h-[300px] overflow-auto rounded-sm p-2 text-[length:12px] select-text" tabIndex={0} aria-label={language ? `${language} code` : "Code block"}><code>{tokens?.map(renderToken) ?? text}</code></pre>
  </div>
}
