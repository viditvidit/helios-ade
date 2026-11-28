import { useContext, type MouseEvent, type ReactNode } from "react"
import { invoke, isTauri } from "@tauri-apps/api/core"
import { WebLink } from "@/components/WebLink"
import { gitHubRefUrl, type GitHubRef } from "@/shared/github"
import { ChatGitHubLinks } from "@/shared/githubLinks"
import { PreviewLinkRun } from "@/shared/previewLinks"

/** Opens a PR, issue, or commit in the workbench. A modified click opens the GitHub page instead. */
export function GitHubLink({ reference, href = gitHubRefUrl(reference), children }: { reference: GitHubRef; href?: string; children: ReactNode }) {
  const open = useContext(ChatGitHubLinks)
  const runId = useContext(PreviewLinkRun)
  if (!open) return href ? <WebLink href={href}>{children}</WebLink> : <>{children}</>
  const openInWorkbench = open
  function click(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    if (href && (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1)) {
      if (isTauri()) void invoke("open_external_url", { url: href })
      else window.open(href, "_blank", "noopener,noreferrer")
      return
    }
    if (event.button === 0) openInWorkbench(reference, runId)
  }
  return <a href={href ?? "#"} className="cursor-pointer text-(--file-mention) underline-offset-2 hover:underline" onClick={click} onAuxClick={click}>{children}</a>
}
