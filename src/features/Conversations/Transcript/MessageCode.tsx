import syntax from "@/shared/highlightCode.module.css"
import { Component, createContext, lazy, Suspense, useContext, useMemo, useRef, type ReactNode } from "react"
import type { Components } from "react-markdown"
import { CopyButton } from "@/components/CopyButton"
import { renderCodeToken, useCodeScrollPassthrough } from "@/components/CodeTokens"
import { MermaidDiagram } from "@/components/MermaidDiagram"
import { guessCodeLanguage, highlightCode } from "@/shared/highlightCode"
import { staticPreviewFences } from "@/shared/staticPreview"
import { GenerativeUiReply, generativeUiFences } from "../GenerativeUi/send"
import { QuoteButton } from "../Selection/SelectionToChat"

const GenerativeUi = lazy(() => import("../GenerativeUi/GenerativeUi"))
const StaticPreview = lazy(() => import("./StaticPreview"))

/** True while the response is still streaming, when untagged code blocks skip language detection until the text settles. */
export const StreamingReply = createContext(false)

type BoundaryProps = { source: string; fallback: ReactNode; children: ReactNode }
// Retry a failed message or visual when its source changes without remounting on every chunk.
export class RenderBoundary extends Component<BoundaryProps, { failedSource?: string }> {
  state: { failedSource?: string } = {}
  static getDerivedStateFromError() { return { failedSource: "" } }
  componentDidCatch() { this.setState({ failedSource: this.props.source }) }
  render() {
    const { failedSource } = this.state
    return failedSource === "" || failedSource === this.props.source ? this.props.fallback : this.props.children
  }
}

export function MessageCode({ text, language, previewTitle }: { text: string; language?: string; previewTitle?: string }) {
  const agentReply = useContext(GenerativeUiReply)
  const streaming = useContext(StreamingReply)
  const source = <CodeBlock text={text} language={language} />
  const normalized = language?.toLowerCase()
  if (!agentReply) return source
  const ui = normalized && generativeUiFences.includes(normalized)
  const kind = normalized === "svg-preview" ? "svg" : "html"
  const pending = streaming && normalized && staticPreviewFences.includes(normalized)
    ? <div role="status" className="my-2 text-xs text-muted-foreground"><span className="text-shimmer">Generating {kind.toUpperCase()}…</span></div>
    : undefined
  // Only a closing fence supplies a preview title (possibly empty).
  if (!ui && previewTitle === undefined) return pending ?? source
  return <RenderBoundary source={text} fallback={source}>
    <Suspense fallback={pending ?? <span data-pending-gui />}>
      {ui ? <GenerativeUi source={text} fallback={source} />
        : <StaticPreview source={text} kind={kind} title={previewTitle} fallback={source} />}
    </Suspense>
  </RenderBoundary>
}

/** A Markdown fence: a language label, copy control, highlighting, Mermaid diagrams, and static previews. Other `pre` content renders as is. */
export const MarkdownCodeBlock: NonNullable<Components["pre"]> = ({ node, children }) => {
  const code = node?.children[0]
  const source = code?.type === "element" && code.tagName === "code" ? code.children[0] : undefined
  if (source?.type !== "text" || code?.type !== "element") return <pre>{children}</pre>
  const classes = code.properties.className
  const language = Array.isArray(classes) ? classes.find(name => typeof name === "string" && name.startsWith("language-")) : undefined
  const previewTitle = code.properties["data-preview-title"]
  // The Markdown renderer adds a newline after the source for its default pre element.
  return <MessageCode
    text={source.value.replace(/\n$/, "")}
    language={typeof language === "string" ? language.slice("language-".length) : undefined}
    previewTitle={typeof previewTitle === "string" ? previewTitle : undefined}
  />
}

export function CodeSource({ text, language, fillHeight }: { text: string; language?: string; fillHeight?: boolean }) {
  const streaming = useContext(StreamingReply)
  const preRef = useRef<HTMLPreElement>(null)
  useCodeScrollPassthrough(preRef)
  const tokens = useMemo(() => highlightCode(text, language || (streaming ? undefined : guessCodeLanguage(text))), [text, language, streaming])
  return <pre ref={preRef}
    className={`${fillHeight ? "h-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground" : "max-h-[300px] rounded-sm"} overflow-auto overscroll-y-auto bg-muted p-2 text-[length:12px] select-text ${syntax.syntax}`}
    tabIndex={0} aria-label={language ? `${language} code` : "Code block"}>
    <code>{tokens?.map((token, index) => renderCodeToken(token, index)) ?? text}</code>
  </pre>
}

function CodeBlock({ text, language }: { text: string; language?: string }) {
  const code = <CodeSource text={text} language={language} />
  const diagram = language?.toLowerCase() === "mermaid"
  const header = (actions?: ReactNode) => <div className="flex items-center justify-between gap-2 px-2 pt-1">
    <span className="min-w-0 truncate text-xs text-muted-foreground">{language || "Code"}</span>
    <span className="flex shrink-0 items-center gap-1">
      {actions}
      <QuoteButton text={text} content={diagram ? "diagram" : "code"} />
      <CopyButton text={text} content="code" />
    </span>
  </div>
  return <div data-message-code className="my-2 min-w-0 rounded-md border border-border/30 bg-muted">
    {diagram ? <MermaidDiagram source={text} fallback={code} header={header} /> : <>{header()}{code}</>}
  </div>
}
