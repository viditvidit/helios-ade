import syntax from "@/shared/highlightCode.module.css"
import { lazy, Suspense, useContext, useMemo } from "react"
import { CopyButton } from "@/components/CopyButton"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { guessCodeLanguage, highlightCode, type CodeNode } from "@/shared/highlightCode"
import { GenerativeUiReply, generativeUiFences } from "../GenerativeUi/send"

const GenerativeUi = lazy(() => import("../GenerativeUi/GenerativeUi"))

function renderToken(node: CodeNode, index: number) {
  if (node.type === "text") return node.value
  if (node.type !== "element") return null
  const classes = node.properties.className
  return <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
    {node.children.map(renderToken)}
  </span>
}

export function MessageCode({ text, language }: { text: string; language?: string }) {
  const agentReply = useContext(GenerativeUiReply)
  const source = <CodeBlock text={text} language={language} />
  if (agentReply && language && generativeUiFences.includes(language.toLowerCase())) {
    return <Suspense fallback={null}><GenerativeUi source={text} fallback={source} /></Suspense>
  }
  return source
}

function CodeBlock({ text, language }: { text: string; language?: string }) {
  const tokens = useMemo(() => highlightCode(text, language || guessCodeLanguage(text)), [text, language])
  const code = <pre className="max-h-[300px] overflow-auto rounded-sm p-2 text-[length:12px] select-text" tabIndex={0} aria-label={language ? `${language} code` : "Code block"}><code>{tokens?.map(renderToken) ?? text}</code></pre>
  return <div data-message-code className={`my-2 min-w-0 rounded-md border border-border/30 bg-muted ${syntax.syntax}`}>
    <div className="flex items-center justify-between gap-2 px-2 pt-1">
      <span className="min-w-0 truncate text-xs text-muted-foreground">{language || "Code"}</span>
      <CopyButton text={text} content="code" />
    </div>
    {language?.toLowerCase() === "mermaid" ? <MermaidDiagram source={text} fallback={code} /> : code}
  </div>
}
