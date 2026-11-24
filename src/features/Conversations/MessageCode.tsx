import { Copy01Icon } from "@hugeicons/core-free-icons"
import { useMemo } from "react"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"
import { useToast } from "@/components/ui/toast"
import { highlightCode, type CodeNode } from "@/shared/highlightCode"

function renderToken(node: CodeNode, index: number) {
  if (node.type === "text") return node.value
  if (node.type !== "element") return null
  const classes = node.properties.className
  return <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
    {node.children.map(renderToken)}
  </span>
}

export function MessageCode({ text, language }: { text: string; language?: string }) {
  const tokens = useMemo(() => highlightCode(text, language), [text, language])
  const toast = useToast()

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast("Code copied.")
    } catch {
      toast("Couldn’t copy code.", true)
    }
  }

  return <div className="message-code">
    <div className="flex items-center justify-between gap-2 px-2 pt-1">
      <span className="min-w-0 truncate text-xs text-muted-foreground">{language || "Code"}</span>
      <IconButton label="Copy code" title="Copy code" size="icon-xs" className="cursor-pointer text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => void copy()}>
        <Icon icon={Copy01Icon} />
      </IconButton>
    </div>
    <pre tabIndex={0} aria-label={language ? `${language} code` : "Code block"}><code>{tokens?.map(renderToken) ?? text}</code></pre>
  </div>
}
