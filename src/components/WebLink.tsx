import { invoke, isTauri } from "@tauri-apps/api/core"
import { useState, type MouseEvent, type ReactNode } from "react"

export function WebLink({ href, children }: { href: string; children: ReactNode }) {
  const [failed, setFailed] = useState(false)
  function open(event: MouseEvent<HTMLAnchorElement>) {
    if (!isTauri() || (event.type === "auxclick" && event.button !== 1)) return
    event.preventDefault()
    setFailed(false)
    void invoke("open_external_url", { url: href }).catch(() => setFailed(true))
  }

  return <>
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-(--file-mention) underline-offset-2 hover:underline" onClick={open} onAuxClick={open}>{children}</a>
    {failed && <span role="alert" className="ms-1 text-destructive">Couldn’t open link.</span>}
  </>
}
