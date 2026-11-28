import { AppLogo, useAppName } from "@/components/AppLogo"
import { DeviceIcon } from "@/components/DeviceIcon"
import { useContext } from "react"
import { ChatMentionCatalog } from "./chatMentionCatalog"
import { ScratchpadMentionCatalog } from "./scratchpadMentionCatalog"
import { BubbleChatIcon, CubeIcon, Folder01Icon, Note01Icon } from "@hugeicons/core-free-icons"
import { Icon } from "@/components/ui/icon"
import { FileTypeIcon } from "@/features/Workbench"
import type { PromptToken } from "./promptTokens"

/** An app mention: its logo and catalog name, the same in the composer and in sent messages. */
function AppLabel({ slug }: { slug: string }) {
  const name = useAppName(slug)
  return <span className="whitespace-nowrap font-medium text-foreground" data-mention-kind="app" title={`App: ${name}`}>
    <AppLogo slug={slug} name={name} className="me-1 size-[1.05em] rounded-[3px] p-0 align-[-0.15em]" />{name}
  </span>
}

function ChatLabel({ id, interactive }: { id: string; interactive?: boolean }) {
  const chat = useContext(ChatMentionCatalog)().get(id)
  const label = <><Icon icon={BubbleChatIcon} size={14} className="me-1 inline-block align-[-0.125em]" />{chat?.title ?? "Unavailable chat"}</>
  return interactive && chat
    ? <button type="button" className="text-left text-(--file-mention) hover:underline focus-visible:underline" onClick={chat.open} title={chat.detail}>{label}</button>
    : <span className="text-(--file-mention)" title={chat?.detail ?? id}>{label}</span>
}

function ScratchpadLabel({ id, interactive }: { id: string; interactive?: boolean }) {
  const pad = useContext(ScratchpadMentionCatalog)().get(id)
  const label = <><Icon icon={Note01Icon} size={14} className="me-1 inline-block align-[-0.125em]" />{pad?.title ?? "Unavailable scratchpad"}</>
  return interactive && pad
    ? <button type="button" className="text-left text-(--scratchpad-mention) hover:underline focus-visible:underline" onClick={pad.open} title={`Open scratchpad: ${pad.title}`}>{label}</button>
    : <span className="text-(--scratchpad-mention)" title={pad?.title ?? id}>{label}</span>
}

export function PromptTokenLabel({ mention, computerName, interactive }: { mention: PromptToken; computerName?: (id: string) => string | undefined; interactive?: boolean }) {
  const { kind, name } = mention
  if (kind === "chat") return <ChatLabel id={name} interactive={interactive} />
  if (kind === "scratchpad") return <ScratchpadLabel id={name} interactive={interactive} />
  if (kind === "app") return <AppLabel slug={name} />
  const label = kind === "skill" ? name.split(":").at(-1) : kind === "device" ? computerName?.(name) ?? name : name.split("/").at(-1)
  const icon = kind === "skill" ? CubeIcon : Folder01Icon
  const location = mention.root && (mention.root.hostId === "local" ? "This computer" : computerName?.(mention.root.hostId) ?? mention.root.hostId)
  return <span className="text-(--file-mention) data-[mention-kind=folder]:text-(--folder-mention) data-[mention-kind=device]:text-(--device-mention) data-[mention-kind=skill]:text-(--skill-mention) [&>svg]:me-1 [&>svg]:inline-block [&>svg]:align-[-0.125em] [&>img]:me-1 [&>img]:inline-block [&>img]:align-[-0.125em]" data-mention-kind={kind} title={mention.root && `${location} · ${mention.root.directory}${mention.root.path ? "/" + mention.root.path : ""}`}>
    {kind === "file" ? <FileTypeIcon path={name.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, "")} /> : kind === "device" ? <DeviceIcon computerId={name} size={14} /> : <Icon icon={icon} size={14} />}<span>{label}{location && ` · ${location}`}</span>
  </span>
}
