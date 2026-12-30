import { Copy01Icon } from "@hugeicons/core-free-icons"
import { ActionIconButton } from "@/components/ActionIconButton"

export function CopyButton({ text, content }: { text: string; content: "code" | "message" | "file path" | "branch name" | "LaTeX" | "table" }) {
  return <ActionIconButton icon={Copy01Icon} label={`Copy ${content}`} done={`${content[0].toUpperCase() + content.slice(1)} copied`}
    failed={`Couldn’t copy ${content}`} action={() => navigator.clipboard.writeText(text)} />
}
