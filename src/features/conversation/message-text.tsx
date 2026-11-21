import { memo } from "react"
import Markdown, { defaultUrlTransform, type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { FileTypeIcon } from "@/features/workbench/file-types"

const plugins = [remarkGfm]

function filePath(href: string) {
  if (/^(?:https?:|mailto:|#|\/\/)/i.test(href)) return
  if (!/^(?:\/|\.{1,2}\/|file:\/\/|[a-z]:[\\/])/i.test(href) && !/^[^\s:]+\.[a-z0-9]+(?::\d+|#L\d+)?$/i.test(href)) return
  try { return decodeURIComponent(href.replace(/^file:\/\//i, "")) } catch { return href }
}

function FileMention({ path }: { path: string }) {
  const name = path.split(/[\\/]/).at(-1) || path
  return <Tooltip>
    <TooltipTrigger asChild>
      <Badge variant="secondary" tabIndex={0} aria-label={`File: ${path}`} className="max-w-full whitespace-normal align-middle">
        <FileTypeIcon path={path.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, "")} /><span className="wrap-anywhere">{name}</span>
      </Badge>
    </TooltipTrigger>
    <TooltipContent className="wrap-anywhere motion-reduce:animate-none">{path}</TooltipContent>
  </Tooltip>
}

// Convert Codex's attachment envelopes for display only; never read their paths.
function displayText(text: string) {
  const mentioned = new Set<string>()
  const link = (path: string) => `[${(path.split(/[\\/]/).at(-1) || path).replace(/[\[\]\\]/g, "\\$&")}](${encodeURI(path).replace(/[()]/g, c => c === "(" ? "%28" : "%29")})`
  return text.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g).map((part, index) => {
    if (index % 2) return part
    return part.replace(/(?:^|\n)# Files mentioned by the user:\s*\n([\s\S]*?)\n## My request:\s*\n/g, (block, files: string) => {
      const paths = [...files.matchAll(/^## .+?: (\/[^\n]+)\s*$/gm)].map(match => match[1].trim())
      if (!paths.length) return block
      for (const path of paths) mentioned.add(path)
      return `\n${paths.map(link).join(" ")}\n\n`
    }).replace(/<image\b[^>]*\bpath="([^"]+)"[^>]*>[\s\S]*?<\/image>/g, (_block, path: string) => {
      if (mentioned.has(path)) return ""
      mentioned.add(path)
      return link(path)
    })
  }).join("")
}

// Stable component types keep file chips mounted during polling and scroll updates.
// Remounting them can briefly shorten the document and clamp WebKit's scrollTop.
const markdownComponents: Components = {
  a: ({ href, children }) => {
    const path = href && filePath(href)
    return path ? <FileMention path={path} /> : <span>{children}</span>
  },
  img: ({ src, alt }) => {
    const path = typeof src === "string" && filePath(src)
    return path ? <FileMention path={path} /> : <span>{alt || "Attachment"}</span>
  },
}
const transformUrl = (url: string) => filePath(url) ? url : defaultUrlTransform(url)

export const MessageText = memo(function MessageText({ text }: { text: string }) {
  return <div className="message-markdown">
    <Markdown remarkPlugins={plugins} urlTransform={transformUrl} components={markdownComponents}>{displayText(text)}</Markdown>
  </div>
})
