import { Component, useContext, useState, type ReactNode } from "react"
import { Renderer, type ActionEvent, type ParseResult } from "@openuidev/react-lang"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { generativeUiLibrary } from "./library"
import { GenerativeUiSend } from "./send"

type BoundaryProps = { source: string; fallback: ReactNode; children: ReactNode }
// A streamed program retries when its source grows instead of remounting on every chunk.
class RenderBoundary extends Component<BoundaryProps, { failedSource?: string }> {
  state: { failedSource?: string } = {}
  static getDerivedStateFromError() { return { failedSource: "" } }
  componentDidCatch() { this.setState({ failedSource: this.props.source }) }
  render() {
    const { failedSource } = this.state
    return failedSource === "" || failedSource === this.props.source ? this.props.fallback : this.props.children
  }
}

function followUp(event: ActionEvent) {
  const values = event.formState && Object.keys(event.formState).length ? `\n\n${JSON.stringify(event.formState)}` : ""
  const context = event.params.context === undefined ? "" : `\n\n${JSON.stringify(event.params.context)}`
  return `${event.humanFriendlyMessage}${values}${context}`.trim()
}

/** Renders one openui-lang fence with Helios components, or shows its source when nothing renders. */
export default function GenerativeUi({ source, fallback }: { source: string; fallback: ReactNode }) {
  const send = useContext(GenerativeUiSend)
  const [parsed, setParsed] = useState<ParseResult | null>()
  function act(event: ActionEvent) {
    if (event.type === "open_url" && typeof event.params.url === "string" && /^https?:\/\//i.test(event.params.url)) {
      if (isTauri()) void invoke("open_external_url", { url: event.params.url })
      else window.open(event.params.url, "_blank", "noopener,noreferrer")
      return
    }
    const message = followUp(event)
    if (event.type === "continue_conversation" && message) send?.(message)
  }
  return <RenderBoundary source={source} fallback={fallback}>
    <div data-generative-ui className="my-3 min-w-0 text-[length:13px]/5">
      <Renderer response={source} library={generativeUiLibrary} onAction={act} onParseResult={setParsed} />
    </div>
    {parsed !== undefined && !parsed?.root && fallback}
    {/* Invalid components are dropped by the parser; keep their source reachable instead of leaving blank boxes. */}
    {parsed?.root && !parsed.meta.incomplete && parsed.meta.errors.length > 0 && <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer focus-visible:bg-accent">Some parts could not be shown · View source</summary>
      {fallback}
    </details>}
  </RenderBoundary>
}
