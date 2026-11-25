import { cn } from "@/lib/utils"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { createContext, useContext, useState, type MouseEvent, type ReactNode } from "react"

export type WebLinkCheckout = { hostId: string; directory: string; projectId?: string; threadId?: string }
export const WebLinkNavigation = createContext<((href: string, checkout?: WebLinkCheckout) => boolean) | undefined>(undefined)

export async function openExternalWebLink(url: string) {
  if (isTauri()) await invoke("open_external_url", { url })
  else window.open(url, "_blank", "noopener,noreferrer")
}

export function WebLink({ href, children, truncate, external, checkout }: { href: string; children: ReactNode; truncate?: boolean; external?: boolean; checkout?: WebLinkCheckout }) {
  const [failed, setFailed] = useState(false)
  const navigate = useContext(WebLinkNavigation)
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (!external && navigate && event.type === "click" && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && navigate(href, checkout)) {
      event.preventDefault(); return
    }
    if (!isTauri() || (event.type === "auxclick" && event.button !== 1)) return
    event.preventDefault()
    setFailed(false)
    void openExternalWebLink(href).catch(() => setFailed(true))
  }

  return <>
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn("text-(--file-mention) underline-offset-2 hover:underline", truncate && "truncate")} onClick={open} onAuxClick={open}>{children}</a>
    {failed && <span role="alert" className="ms-1 text-destructive">Couldn’t open link.</span>}
  </>
}
