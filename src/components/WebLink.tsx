import type { GitHubReference } from "@/shared/github"
import { cn } from "@/lib/utils"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { ChatPreviewLinks, PreviewLinkRun } from "@/shared/previewLinks"
import { previewLoopback } from "@/shared/previewPorts"
import { createContext, useContext, useState, type MouseEvent, type ReactNode } from "react"

export type WebLinkCheckout = { hostId: string; directory: string; projectId?: string; threadId?: string; linkedRepo?: string }
export const WebLinkNavigation = createContext<((href: string | GitHubReference, checkout?: WebLinkCheckout) => boolean) | undefined>(undefined)

export async function openExternalWebLink(url: string) {
  if (isTauri()) await invoke("open_external_url", { url })
  else window.open(url, "_blank", "noopener,noreferrer")
}

export function WebLink({ href, children, truncate, external, checkout, reference, onNavigate, className }: { href: string; children: ReactNode; truncate?: boolean; external?: boolean; checkout?: WebLinkCheckout; reference?: GitHubReference; onNavigate?: () => void; className?: string }) {
  const [failed, setFailed] = useState(false)
  const navigate = useContext(WebLinkNavigation)
  const preview = useContext(ChatPreviewLinks)
  const runId = useContext(PreviewLinkRun)
  const url = URL.canParse(href) ? new URL(href) : undefined
  const local = url && ["http:", "https:"].includes(url.protocol) && previewLoopback(url)
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (!external && navigate && event.type === "click" && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && navigate(reference ?? href, checkout)) {
      event.preventDefault(); onNavigate?.(); return
    }
    if (!isTauri() || (event.type === "auxclick" && event.button !== 1)) return
    event.preventDefault()
    setFailed(false)
    if (!external && local && preview) { preview(href, runId); return }
    void openExternalWebLink(href).catch(() => setFailed(true))
  }

  return <>
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn("text-(--file-mention) underline-offset-2 hover:underline", truncate && "truncate", className)} onClick={open} onAuxClick={open}>{children}</a>
    {failed && <span role="alert" className="ms-1 text-destructive">Couldn’t open link.</span>}
  </>
}
