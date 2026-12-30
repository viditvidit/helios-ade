import { createContext, memo, useContext, useEffect, useRef, useState } from "react"
import Markdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import type { Root } from "mdast"
import { MarkdownSurface } from "@/components/MarkdownSurface"
import { WebLink } from "@/components/WebLink"
import { ChatImage, MarkdownCodeBlock } from "@/features/Conversations"
import { gitHubImageSource, gitHubRefFromUrl, type GitHubRef } from "@/shared/github"

const OpenGitHubRef = createContext<(ref: GitHubRef) => void>(() => {})
/** Ticks or clears the task whose list item starts at `offset` in the Markdown source. Only the description provides it. */
const ToggleTask = createContext<((offset: number, checked: boolean) => Promise<unknown>) | undefined>(undefined)
const TaskOffset = createContext<number | undefined>(undefined)
/** Reads an image GitHub hosts on the item's checkout and resolves to a data URL. */
export const LoadGitHubImage = createContext<((url: string) => Promise<string>) | undefined>(undefined)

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

/** Images GitHub hosts load through the hub. Others, and any that fail, stay a link to the original. */
function Image({ src, alt }: { src?: unknown; alt?: string }) {
  const load = useContext(LoadGitHubImage)
  const url = typeof src === "string" ? src : undefined
  const source = url && load ? gitHubImageSource(url) : undefined
  const [image, setImage] = useState<{ source: string; data?: string }>()
  const [near, setNear] = useState(false)
  const holder = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!source || !load || near) return
    const node = holder.current
    if (!node || typeof IntersectionObserver === "undefined") { setNear(true); return }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      setNear(true)
      observer.disconnect()
    }, { rootMargin: "320px 0px" })
    observer.observe(node)
    return () => observer.disconnect()
  }, [source, load, near])
  useEffect(() => {
    if (!source || !load || !near) return
    let live = true
    load(source).then(data => { if (live) setImage({ source, data }) }, () => { if (live) setImage({ source }) })
    return () => { live = false }
  }, [source, load, near])
  const label = alt || "Image"
  const loaded = image?.source === source ? image : undefined
  if (loaded?.data) return <ChatImage source={loaded.data} alt={label} expandable />
  if (source && !loaded) return <span ref={holder} role="status" className="text-xs text-muted-foreground">Loading {label}…</span>
  return url && /^https:\/\//i.test(url) ? <WebLink href={url}>{label}</WebLink> : <span>{label}</span>
}

function ListItem({ node, className, children }: { node?: { position?: { start: { offset?: number } } }; className?: string; children?: React.ReactNode }) {
  const item = <li className={className}>{children}</li>
  const offset = node?.position?.start.offset
  return className?.includes("task-list-item") && offset !== undefined ? <TaskOffset.Provider value={offset}>{item}</TaskOffset.Provider> : item
}

/** A task checkbox. It stays read-only unless the item's description can be edited; a toggle shows at once and saves the description. */
function TaskBox({ type, checked }: { type?: string; checked?: boolean }) {
  const toggle = useContext(ToggleTask)
  const offset = useContext(TaskOffset)
  const [pending, setPending] = useState<boolean>()
  useEffect(() => setPending(undefined), [checked])
  if (type !== "checkbox") return null
  const editable = toggle && offset !== undefined
  return <input type="checkbox" aria-label="Task" checked={pending ?? Boolean(checked)} disabled={!editable || pending !== undefined}
    className="me-1.5 align-middle accent-primary" onChange={event => {
      const next = event.currentTarget.checked
      setPending(next)
      toggle!(offset!, next).catch(() => setPending(undefined))
    }} />
}

// GitHub saves uploaded images as `<img>` tags. They become Markdown images; other raw HTML stays out.
function htmlImages() {
  return (tree: Root) => {
    type Node = { type: string; value?: string; children?: Node[]; url?: string; alt?: string }
    const attribute = (tag: string, name: string) => {
      const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)
      return (match?.[1] ?? match?.[2])?.replace(/&amp;/g, "&")
    }
    function visit(node: Node) {
      if (!node.children) return
      const flow = node.type === "root" || node.type === "blockquote" || node.type === "listItem"
      node.children = node.children.flatMap(child => {
        if (child.type !== "html") { visit(child); return [child] }
        const images = [...(child.value ?? "").matchAll(/<img\b[^>]*>/gi)].flatMap(([tag]) => {
          const url = attribute(tag, "src")
          return url ? [{ type: "image", url, alt: attribute(tag, "alt") ?? "" }] : []
        })
        return !images.length ? [child] : flow ? [{ type: "paragraph", children: images }] : images
      })
    }
    visit(tree as Node)
  }
}

// Module-level components keep their identity between renders. New component types would remount every link and code block.
const components: Components = { pre: MarkdownCodeBlock, a: Link, img: Image, li: ListItem, input: TaskBox }
const plugins = [remarkGfm, htmlImages]

/** GitHub-authored Markdown. Fences, diffs, and Mermaid render like chat code blocks; GitHub-hosted images load through the hub; GitHub links open in the workbench. */
export const GitHubMarkdown = memo(function GitHubMarkdown({ text, open, toggleTask }: {
  text: string; open: (ref: GitHubRef) => void; toggleTask?: (offset: number, checked: boolean) => Promise<unknown>
}) {
  return <OpenGitHubRef.Provider value={open}><ToggleTask.Provider value={toggleTask}>
    <MarkdownSurface className="wrap-anywhere text-sm"><Markdown skipHtml remarkPlugins={plugins} components={components}>{text}</Markdown></MarkdownSurface>
  </ToggleTask.Provider></OpenGitHubRef.Provider>
})
