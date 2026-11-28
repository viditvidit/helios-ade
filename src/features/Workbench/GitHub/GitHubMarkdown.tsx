import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { WebLink } from "@/components/WebLink"
import { gitHubRefFromUrl, type GitHubRef } from "@/shared/github"

/** GitHub-authored Markdown. Raw HTML and remote images stay out; GitHub links open in the workbench. */
export function GitHubMarkdown({ text, open }: { text: string; open: (ref: GitHubRef) => void }) {
  return <MarkdownSurface className="wrap-anywhere text-sm"><Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
    pre: ({ children }) => <pre className="max-h-none! overflow-visible! whitespace-pre-wrap">{children}</pre>,
    a: ({ href, children }) => {
      const ref = href && gitHubRefFromUrl(href)
      if (ref) return <a href={href} className="text-(--file-mention) underline-offset-2 hover:underline" onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        open(ref)
      }}>{children}</a>
      return href && /^https?:\/\//i.test(href) ? <WebLink href={href}>{children}</WebLink> : <span>{children}</span>
    },
    img: ({ alt }) => alt ? <span>{alt}</span> : null,
  }}>{text}</Markdown></MarkdownSurface>
}
