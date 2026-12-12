import syntax from "@/shared/highlightCode.module.css"
import { createContext, lazy, Suspense, useContext, useMemo } from "react"
import { CopyButton } from "@/components/CopyButton"
import { renderCodeToken } from "@/components/CodeTokens"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { guessCodeLanguage, highlightCode } from "@/shared/highlightCode"
import { GenerativeUiReply, generativeUiFences } from "../GenerativeUi/send"

const GenerativeUi = lazy(() => import("../GenerativeUi/GenerativeUi"))

/** True while the response is still streaming, when untagged code blocks skip language detection until the text settles. */
export const StreamingReply = createContext(false)

export function MessageCode({ text, language }: { text: string; language?: string }) {
  const agentReply = useContext(GenerativeUiReply)
  const source = <CodeBlock text={text} language={language} />
  if (agentReply && language && generativeUiFences.includes(language.toLowerCase())) {
    return <Suspense fallback={null}><GenerativeUi source={text} fallback={source} /></Suspense>
  }
  return source
}

function CodeBlock({ text, language }: { text: string; language?: string }) {
  const streaming = useContext(StreamingReply)
  const tokens = useMemo(() => highlightCode(text, language || (streaming ? undefined : guessCodeLanguage(text))), [text, language, streaming])
  const code = <pre className="max-h-[300px] overflow-auto rounded-sm p-2 text-[length:12px] select-text" tabIndex={0} aria-label={language ? `${language} code` : "Code block"}><code>{tokens?.map((token, index) => renderCodeToken(token, index)) ?? text}</code></pre>
  return <div data-message-code className={`my-2 min-w-0 rounded-md border border-border/30 bg-muted ${syntax.syntax}`}>
    <div className="flex items-center justify-between gap-2 px-2 pt-1">
      <span className="min-w-0 truncate text-xs text-muted-foreground">{language || "Code"}</span>
      <CopyButton text={text} content="code" />
    </div>
    {language?.toLowerCase() === "mermaid" ? <MermaidDiagram source={text} fallback={code} /> : code}
  </div>
}
