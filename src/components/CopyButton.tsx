import { AlertCircleIcon, Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { useEffect, useRef, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Icon } from "@/components/ui/icon"

export function CopyButton({ text, content }: { text: string; content: "code" | "message" | "file path" | "branch name" | "LaTeX" | "table" }) {
  const [state, setState] = useState<"copied" | "failed">()
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(reset.current), [])
  const label = state === "copied" ? `${content[0].toUpperCase() + content.slice(1)} copied`
    : state === "failed" ? `Couldn’t copy ${content}` : `Copy ${content}`

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setState("copied")
    } catch {
      setState("failed")
    } finally {
      clearTimeout(reset.current)
      reset.current = setTimeout(() => setState(undefined), 1800)
    }
  }

  return <IconButton label={label} title={label} size="icon-xs" data-copy-state={state}
    className="cursor-pointer text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-accent" onClick={() => void copy()}>
    <Icon icon={state === "copied" ? Tick02Icon : state === "failed" ? AlertCircleIcon : Copy01Icon}
      className={state === "copied" ? "text-(--success)" : state === "failed" ? "text-destructive" : undefined} />
  </IconButton>
}
