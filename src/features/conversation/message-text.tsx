import { createContext, memo, useContext } from "react"
import Markdown, { defaultUrlTransform, type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { FileTypeIcon } from "@/features/workbench/file-types"
import { isRasterImageData } from "@/shared/chat-images"
import { ChatImage, isImagePath } from "./chat-image"

const plugins = [remarkGfm]
export const MessageFiles = createContext<{ directory: string; open: (path: string, directory?: string) => void } | undefined>(undefined)

const withoutLine = (path: string) => path.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, "")

function fileTarget(path: string, directory: string) {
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

function FileMention({ path }: { path: string }) {
  const files = useContext(MessageFiles)
  const target = files && fileTarget(path, files.directory)
  const name = path.split(/[\\/]/).at(-1) || path
  return <Tooltip>
    <TooltipTrigger asChild>
      <Badge variant="secondary" asChild={Boolean(target)} tabIndex={target ? undefined : 0} className="file-mention max-w-full whitespace-normal align-middle">
        {target && files ? <button type="button" onClick={() => files.open(target.path, target.directory)} aria-label={`Preview ${path}`}>
          <FileTypeIcon path={withoutLine(path)} /><span className="wrap-anywhere">{name}</span>
        </button> : <><FileTypeIcon path={withoutLine(path)} /><span className="wrap-anywhere">{name}</span></>}
      </Badge>
    </TooltipTrigger>
    <TooltipContent className="wrap-anywhere motion-reduce:animate-none">{path}</TooltipContent>
  </Tooltip>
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
  if (path || isRasterImageData(source)) return <ChatImage directory={files?.directory} source={path || source!} alt={alt} />
  return <span>{alt}</span>
}

const isCodexMention = (url: string) => /^(?:thread|plugin):\/\//.test(url)

// Stable component types keep file chips mounted during polling and scroll updates.
// Remounting them can briefly shorten the document and clamp WebKit's scrollTop.
const markdownComponents: Components = {
  a: ({ href, children }) => {
    const path = href && filePath(href)
    return path ? <FileMention path={path} /> : <span className={href && isCodexMention(href) ? "text-(--file-mention)" : undefined}>{children}</span>
  },
  img: ({ src, alt }) => <MarkdownImage source={typeof src === "string" ? src : undefined} alt={alt || "Attachment"} />,
}
const transformUrl = (url: string, key: string) =>
  filePath(url) || isRasterImageData(url) || (key === "href" && isCodexMention(url)) ? url : defaultUrlTransform(url)

export const MessageText = memo(function MessageText({ text }: { text: string }) {
  return <div className="message-markdown">
    <Markdown remarkPlugins={plugins} urlTransform={transformUrl} components={markdownComponents}>{text}</Markdown>
  </div>
})
