import { ComputerIcon, CubeIcon, Folder01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { FileTypeIcon } from "@/features/Workbench/FileTypeIcon"
import type { PromptToken } from "./promptTokens"

export function PromptTokenLabel({ mention, computerName }: { mention: PromptToken; computerName?: (id: string) => string | undefined }) {
  const { kind, name } = mention
  const label = kind === "skill" ? name.split(":").at(-1) : kind === "device" ? computerName?.(name) ?? name : name.split("/").at(-1)
  const icon = kind === "device" ? ComputerIcon : kind === "skill" ? CubeIcon : Folder01Icon
  return <span className="prompt-token-label" data-mention-kind={kind} title={kind === "device" ? label : name}>
    {kind === "file" ? <FileTypeIcon path={name.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, "")} /> : <Icon icon={icon} size={14} />}<span>{label}</span>
  </span>
}
