import { cn } from "@/lib/utils"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { ChatPreviewLinks, PreviewLinkRun } from "@/shared/previewLinks"
import { previewLoopback } from "@/shared/previewPorts"
import { useContext, useState, type MouseEvent, type ReactNode } from "react"

export function WebLink({ href, children, truncate }: { href: string; children: ReactNode; truncate?: boolean }) {
  const [failed, setFailed] = useState(false)
  const preview = useContext(ChatPreviewLinks)
  const runId = useContext(PreviewLinkRun)
  const url = URL.canParse(href) ? new URL(href) : undefined
  const local = url && ["http:", "https:"].includes(url.protocol) && previewLoopback(url)
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (!isTauri() || (event.type === "auxclick" && event.button !== 1)) return
    event.preventDefault()
    setFailed(false)
    if (local && preview) { preview(href, runId); return }
    void invoke("open_external_url", { url: href }).catch(() => setFailed(true))
  }

  return <>
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn("text-(--file-mention) underline-offset-2 hover:underline", truncate && "truncate")} onClick={open} onAuxClick={open}>{children}</a>
    {failed && <span role="alert" className="ms-1 text-destructive">Couldn’t open link.</span>}
  </>
}
