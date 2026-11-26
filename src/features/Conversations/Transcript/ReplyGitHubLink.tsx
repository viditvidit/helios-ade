import { createContext, useContext, type ReactNode } from "react"
import { WebLink, WebLinkNavigation, type WebLinkCheckout } from "@/components/WebLink"
import { gitHubReferenceUrl, type GitHubReference } from "@/shared/github"
import { PreviewLinkRun } from "@/shared/previewLinks"

export const ReplyGitHubSource = createContext<{
  checkout: (runId: string) => WebLinkCheckout | undefined
  rememberPosition: () => void
} | undefined>(undefined)

export function ReplyGitHubLink({ reference, href, children }: { reference: GitHubReference; href?: string; children: ReactNode }) {
  const source = useContext(ReplyGitHubSource)
  const runId = useContext(PreviewLinkRun)
  const navigate = useContext(WebLinkNavigation)
  const checkout = runId && source ? source.checkout(runId) : undefined
  const url = href ?? gitHubReferenceUrl(reference, reference.repo ?? checkout?.linkedRepo)
  const style = "cursor-pointer text-start text-(--file-mention) underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-current"
  if (url) return <WebLink href={url} reference={reference} checkout={checkout} onNavigate={source?.rememberPosition} className={style}>{children}</WebLink>
  if (!source || !navigate || !checkout) return <>{children}</>
  return <button type="button" className={style} onClick={() => {
    if (navigate(reference, checkout)) source.rememberPosition()
  }}>{children}</button>
}
