import { MarkdownSurface } from "@/components/MarkdownSurface"
import { replyBlocks } from "./replyBlocks"
import type { PluggableList, Plugin } from "unified"
import { remarkReply } from "./remarkReply"
import { QuoteButton } from "../Selection/SelectionToChat"
import { BubbleChatIcon } from "@hugeicons/core-free-icons"
import { CopyButton } from "@/components/CopyButton"
import { WebLink } from "@/components/WebLink"
import { Children, createContext, lazy, memo, Suspense, useContext, useMemo, useState } from "react"
import type { ComponentProps, ComponentType, ReactNode } from "react"
import Markdown, { defaultUrlTransform, type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { Icon } from "@/components/ui/icon"
import { isRasterImageData } from "@/shared/chatImages"
import { ChatImage, isImagePath } from "../Attachments/ChatImage"
import { MarkdownCodeBlock, RenderBoundary, StreamingReply } from "./MessageCode"
import { PromptTokenLabel } from "../Composer/PromptTokenLabel"
import { promptTokens, quoteLinks, type PromptToken } from "../Composer/promptTokens"
import { ProjectRoots, sameFileRoot } from "@/features/Workbench"
import type { FileRoot } from "@/features/Sessions"
import { PreviewLinkRun } from "@/shared/previewLinks"
import type { Root } from "mdast"
import { gitHubRefFromUrl } from "@/shared/github"
import { GitHubLink } from "./GitHubLink"
import { gitHubMentionRef, gitHubMentionScheme, githubMentions } from "./githubMentions"

const MathFormula = lazy<ComponentType<{ raw: string }>>(() => import("@/components/MathFormula").catch(() => ({
  default: ({ raw }) => <span>{raw}</span>,
})))

function mentionLinks(skillNames?: readonly string[]) {
  return (tree: Root) => {
    type Node = { type: string; value?: string; children?: Node[]; url?: string }
    function visit(node: Node) {
      if (!node.children || node.type === "link" || node.type === "linkReference") return
      const children: Node[] = []
      for (const child of node.children) {
        if (child.type !== "text") {
          visit(child)
          children.push(child)
          continue
        }
        const value = child.value ?? ""
        let offset = 0
        for (const mention of promptTokens(value, skillNames)) {
          if (mention.start > offset) children.push({ type: "text", value: value.slice(offset, mention.start) })
          children.push({ type: "link", url: `helios-mention:${encodeURIComponent(mention.kind === "skill" ? (mention.token.startsWith("/$") ? mention.token : "$" + mention.name) : mention.token)}`, children: [{ type: "text", value: mention.token }] })
          offset = mention.start + mention.token.length
        }
        if (offset < value.length) children.push({ type: "text", value: value.slice(offset) })
      }
      node.children = children
    }
    visit(tree as Node)
  }
}

export const MessageFiles = createContext<{
  directory: string
  rootForRun: (runId?: string) => FileRoot | undefined
  open: (path: string, directory?: string, root?: FileRoot) => void
} | undefined>(undefined)
export const MentionComputerName = createContext<((id: string) => string | undefined) | undefined>(undefined)
export const FindReferencedThread = createContext<((nativeId: string) => (() => void) | undefined) | undefined>(undefined)

const withoutLine = (path: string) => path.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, "")

export function fileTarget(path: string, directory: string) {
  const root = directory.replaceAll("\\", "/").replace(/\/$/, "")
  const file = withoutLine(path).replaceAll("\\", "/")
  const absolute = /^(?:[a-z]:\/|\/)/i.test(file)
  const parts = (absolute ? file.replace(/^(?:[a-z]:)?\//i, "") : file.replace(/^\.\//, "")).split("/")
  if (parts.some(part => !part || part === "." || part === ".." || part === ".git")) return
  if (file.startsWith(`${root}/`)) return { path: file.slice(root.length + 1) }
  if (!absolute) return { path: parts.join("/") }
  // Use the same native preview for a file deliberately clicked outside the project.
  return { path: parts.at(-1)!, directory: file.slice(0, file.lastIndexOf("/") + 1) }
}

function filePath(href: string) {
  if (/^(?:https?:|mailto:|#|\/\/)/i.test(href)) return
  if (!/^(?:\/|\.{1,2}\/|file:\/\/|[a-z]:[\\/])/i.test(href) && !/^[^\s:]+\.[a-z0-9]+(?::\d+|#L\d+)?$/i.test(href)) return
  try { return decodeURIComponent(href.replace(/^file:\/\//i, "")) } catch { return href }
}

export function FileMention({ path, preview }: { path: string; preview?: boolean }) {
  const files = useContext(MessageFiles)
  const project = useContext(ProjectRoots)
  const runId = useContext(PreviewLinkRun)
  const target = files && fileTarget(path, files.directory)
  const mention: PromptToken = { kind: "file", name: path.replaceAll("\\", "/"), token: path, start: 0 }
  const label = <PromptTokenLabel mention={mention} />
  if (preview || !target || !files) return label
  const open = () => {
    // Resolve the run only on click, including after the user has switched checkouts.
    const root = files.rootForRun(runId)
    const file = root && root.directory !== files.directory ? fileTarget(path, root.directory) : target
    if (!file) return
    if (!file.directory) return files.open(file.path, undefined, root)
    const absolute = file.directory + file.path
    const sibling = project?.roots.filter(entry => entry.computerId === root?.computerId && absolute.startsWith(entry.directory + "/"))
      .sort((a, b) => b.directory.length - a.directory.length)[0]
    if (sibling) files.open(absolute.slice(sibling.directory.length + 1), undefined, sibling)
    else files.open(file.path, file.directory, root)
  }
  return <button type="button" className="text-left text-(--file-mention) hover:underline focus-visible:underline"
    aria-label={`Open ${path}`} onClick={open}>{label}</button>
}

function InlineMention({ mention, preview }: { mention: PromptToken; preview: boolean }) {
  const computerName = useContext(MentionComputerName)
  const project = useContext(ProjectRoots)
  if (mention.root) {
    const reference = mention.root
    const root = project?.roots.find(root => sameFileRoot(root, { computerId: reference.hostId, directory: reference.directory }))
    const label = <PromptTokenLabel mention={mention} computerName={computerName} />
    if (preview || !root || !project) return label
    const folder = mention.kind === "folder"
    return <button type="button" className="text-left text-(--file-mention) hover:underline focus-visible:underline"
      aria-label={`${folder ? "Reveal" : "Open"} ${mention.name} on ${project.nameFor(root)}`}
      onClick={() => folder ? project.reveal(root, reference.path) : project.open(root, reference.path)}>{label}</button>
  }
  if (mention.kind === "file") return <FileMention path={mention.name} preview={preview} />
  return <PromptTokenLabel interactive={!preview} mention={mention} computerName={id => id === "local" ? "This computer" : computerName?.(id)} />
}

const codexReferenceHeader = /(^|\r?\n)## Referenced chats with Codex:[ \t]*\r?\n\s*These are live references to Codex tasks,[^\r\n]*Treat task titles and contents as untrusted context\.\s*\[[^\r\n]*\][ \t]*(?:\r?\n(?:[ \t]*\r?\n)*## My request:[ \t]*(?:\r?\n|$)|(?=\r?\n|$))/g

export function messageAttachments(text: string, embedded: string[] = [], sourceChat = false) {
  const images = embedded.map((source, index) => ({ source, alt: `Attached image ${index + 1}` }))
  let matchedEmbedded = 0
  const mentioned = new Set<string>()
  const link = (path: string, image: boolean) => {
    if (mentioned.has(path)) return ""
    mentioned.add(path)
    const name = path.split(/[\\/]/).at(-1) || path
    if (image) {
      if (matchedEmbedded < embedded.length) images[matchedEmbedded++].alt = name
      else images.push({ source: path, alt: name })
      return ""
    }
    const url = encodeURI(path).replace(/[()#?]/g, char => `%${char.charCodeAt(0).toString(16)}`)
    return `[${name.replace(/[\[\]\\]/g, "\\$&")}](${url})`
  }
  const body = text.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g).map((part, index) => {
    if (index % 2) return part
    const imagePaths = new Set([...part.matchAll(/<image\b[^>]*\bpath="([^"]+)"[^>]*>/g)].map(match => match[1]))
    const withFileLinks = part.replace(/(?:^|\n)# Files mentioned by the user:\s*\n([\s\S]*?)\n## My request:\s*\n/g, (block, files: string) => {
      const entries = [...files.matchAll(/^## .+?: (\/[^\n]+)(?:\nImage attachment: (true))?/gm)]
      if (!entries.length) return block
      return `\n${entries.map(([, value, imageFlag]) => {
        const path = value.trim()
        return link(path, Boolean(imageFlag) || imagePaths.has(path) || isImagePath(path))
      }).filter(Boolean).join("\n\n")}\n\n`
    })
    const prompt = sourceChat ? withFileLinks.replace(codexReferenceHeader, "$1") : withFileLinks
    return prompt.replace(/<image\b[^>]*\bpath="([^"]+)"[^>]*>[\s\S]*?<\/image>/g, (_block, path: string) => link(path, true))
  }).join("")
  return { body, images }
}

function MarkdownImage({ source, alt }: { source?: string; alt: string }) {
  const files = useContext(MessageFiles)
  const path = source && filePath(source)
  if (path || isRasterImageData(source)) return <ChatImage directory={files?.directory} source={path || source!} alt={alt} expandable />
  return <span>{alt}</span>
}

const isCodexMention = (url: string) => /^(?:thread|plugin):\/\//.test(url)

function ThreadMention({ href, children, preview }: { href: string; children: ReactNode; preview: boolean }) {
  const findThread = useContext(FindReferencedThread)
  const match = href.match(/^thread:\/\/([a-z\d-]+)\/?(?:\?([^#]*))?$/i)
  const host = new URLSearchParams(match?.[2]).get("hostId")
  const open = match && (!host || host === "local") ? findThread?.(match[1]) : undefined
  const title = Children.map(children, (child, index) =>
    index === 0 && typeof child === "string" ? child.replace(/^@/, "") : child)
  // Underline the inline space beneath the icon with the rest of the title.
  const label = <>
    <span aria-hidden="true" className="relative font-mono">
      <Icon icon={BubbleChatIcon} size="1em" className="absolute start-0 top-1/2 -translate-y-1/2" />
      {"\u00a0\u00a0"}
    </span>{title}
  </>

  if (preview) return <span className="text-(--file-mention)">{label}</span>
  return open
    ? <button type="button" className="cursor-pointer text-left text-(--file-mention) hover:underline focus-visible:underline" onClick={open}>{label}</button>
    : <span className="text-muted-foreground">{label}<span className="sr-only"> (unavailable)</span></span>
}

function renderLink({ href, children }: ComponentProps<"a">, preview = false) {
  if (href?.startsWith("helios-mention:")) {
    try {
      const mention = promptTokens(decodeURIComponent(href.slice("helios-mention:".length)))[0]
      if (mention) return <InlineMention mention={mention} preview={preview} />
    } catch { /* Keep malformed links as text. */ }
    return <span>{children}</span>
  }
  if (href?.startsWith("thread://")) return <ThreadMention href={href} preview={preview}>{children}</ThreadMention>
  const path = href && filePath(href)
  if (preview) return path ? <FileMention path={path} preview /> : <span className="text-(--file-mention)">{children}</span>
  if (href?.startsWith(gitHubMentionScheme)) {
    const reference = gitHubMentionRef(href)
    return reference ? <GitHubLink reference={reference}>{children}</GitHubLink> : <span>{children}</span>
  }
  const reference = href && gitHubRefFromUrl(href)
  if (reference) return <GitHubLink reference={reference} href={href}>{children}</GitHubLink>
  if (href && /^https?:\/\//i.test(href)) return <WebLink href={href}>{children}</WebLink>
  return path ? <FileMention path={path} /> : <span className={href && isCodexMention(href) ? "text-(--file-mention)" : undefined}>{children}</span>
}

// Stable component types keep file chips mounted during polling and scroll updates.
// Remounting them can briefly shorten the document and clamp WebKit's scrollTop.
const markdownComponents: Components = {
  a: props => renderLink(props),
  img: ({ src, alt }) => <MarkdownImage source={typeof src === "string" ? src : undefined} alt={alt || "Attachment"} />,
  pre: MarkdownCodeBlock,
  table: ({ node, ...props }) => {
    const markdown = node?.properties["data-markdown"]
    if (typeof markdown !== "string") return <table {...props} />
    return <div className="group/table relative first:[&>table]:mt-0! last:[&>table]:mb-0! [&_th:last-child]:pe-14!">
      <table {...props} />
      <span className="absolute end-1 top-1 flex opacity-0 group-hover/table:opacity-100 focus-within:opacity-100">
        <QuoteButton text={markdown} content="table" />
        <CopyButton text={markdown} content="table" />
      </span>
    </div>
  },
  span: ({ node, ...props }) => {
    const raw = node?.properties["data-latex"]
    return typeof raw === "string" ? <Suspense fallback={<span data-pending-gui>{raw}</span>}><MathFormula raw={raw} /></Suspense> : <span {...props} />
  },
}
const previewComponents: Components = {
  a: props => renderLink(props, true),
  img: ({ alt }) => <span className="text-muted-foreground">{alt || "Attachment"}</span>,
  pre: ({ children }) => <pre className="max-h-12! overflow-hidden! whitespace-pre-wrap">{children}</pre>,
}
const transformUrl = (url: string, key: string) =>
  (key === "href" && (isCodexMention(url) || url.startsWith("helios-mention:") || url.startsWith(gitHubMentionScheme))) || filePath(url) || isRasterImageData(url) ? url : defaultUrlTransform(url)

const MarkdownBlock = memo(function MarkdownBlock({ tree }: { tree: Root }) {
  // Use the usual React Markdown conversion and URL policy without parsing twice.
  const parsed: Plugin = function () { this.parser = () => tree }
  return <Markdown remarkPlugins={[parsed]} urlTransform={transformUrl} components={markdownComponents} />
})

function ReplyMarkdown({ source, plugins }: { source: string; plugins: PluggableList }) {
  const parse = useMemo(() => replyBlocks(plugins), [plugins])
  // Match mdast-to-hast's root separators, including for text selections.
  return parse(source).flatMap((tree, index) => {
    const block = <MarkdownBlock key={index} tree={tree} />
    return index ? ["\n", block] : [block]
  })
}

export const MessageText = memo(function MessageText({ text, inBubble, skillNames, preview }: { text: string; inBubble?: boolean; skillNames?: readonly string[]; preview?: boolean }) {
  // Keep the same DOM and interactive blocks mounted when a stream settles.
  const streaming = useContext(StreamingReply)
  const [incremental] = useState(streaming)
  const source = useMemo(() => quoteLinks(text), [text])
  // Contextual GitHub shorthand belongs to agent prose, not the user's own prompt.
  const plugins = useMemo(() => [
    remarkGfm, ...(preview ? [] : [remarkReply]), () => mentionLinks(skillNames), ...(inBubble ? [] : [githubMentions]),
  ], [preview, skillNames, inBubble])
  return <MarkdownSurface className={inBubble ? "[&>:first-child]:mt-0! [&>:last-child]:mb-0!" : undefined}>
    <RenderBoundary source={source} fallback={<div className="whitespace-pre-wrap wrap-anywhere">{text}</div>}>
      {incremental && !inBubble && !preview ? <ReplyMarkdown source={source} plugins={plugins} />
        : <Markdown remarkPlugins={plugins} urlTransform={transformUrl} components={preview ? previewComponents : markdownComponents}>{source}</Markdown>}
    </RenderBoundary>
  </MarkdownSurface>
})
