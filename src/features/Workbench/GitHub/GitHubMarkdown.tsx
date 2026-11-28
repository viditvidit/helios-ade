import { createContext, memo, useContext } from "react"
import Markdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { WebLink } from "@/components/WebLink"
import { gitHubRefFromUrl, type GitHubRef } from "@/shared/github"

const OpenGitHubRef = createContext<(ref: GitHubRef) => void>(() => {})

function Link({ href, children }: { href?: string; children?: React.ReactNode }) {
  const open = useContext(OpenGitHubRef)
  const ref = href && gitHubRefFromUrl(href)
  if (ref) return <a href={href} className="text-(--file-mention) underline-offset-2 hover:underline" onClick={event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    open(ref)
  }}>{children}</a>
  return href && /^https?:\/\//i.test(href) ? <WebLink href={href}>{children}</WebLink> : <span>{children}</span>
}

// Module-level components keep their identity between renders. New component types would remount every link and code block.
const components: Components = {
  pre: ({ children }) => <pre className="max-h-none! overflow-visible! whitespace-pre-wrap">{children}</pre>,
  a: Link,
  img: ({ alt }) => alt ? <span>{alt}</span> : null,
}
const plugins = [remarkGfm]

/** GitHub-authored Markdown. Raw HTML and remote images stay out; GitHub links open in the workbench. */
export const GitHubMarkdown = memo(function GitHubMarkdown({ text, open }: { text: string; open: (ref: GitHubRef) => void }) {
  return <OpenGitHubRef.Provider value={open}>
    <MarkdownSurface className="wrap-anywhere text-sm"><Markdown skipHtml remarkPlugins={plugins} components={components}>{text}</Markdown></MarkdownSurface>
  </OpenGitHubRef.Provider>
})
