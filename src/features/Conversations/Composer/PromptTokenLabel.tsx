import { AppLogo, useAppName } from "@/components/AppLogo"
import { DeviceIcon } from "@/components/DeviceIcon"
import { useContext } from "react"
import { ChatMentionCatalog } from "./chatMentionCatalog"
import { ScratchpadMentionCatalog } from "./scratchpadMentionCatalog"
import { ModelMentionCatalog } from "./modelMentionCatalog"
import { AgentIcon } from "@/components/AgentIcon"
import { effortLabel } from "@/components/Models/ReasoningEffortSlider"
import { modelMentions, parseModelMention } from "@/shared/heliosCommands"
import { BubbleChatIcon, CubeIcon, Folder01Icon, Note01Icon, QuoteDownIcon, Cursor01Icon, GithubIcon, GitPullRequestIcon } from "@hugeicons/core-free-icons"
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

/** Text selected from a reply or plan: a pill with the start of the quote, the whole quote on hover. */
function QuoteLabel({ text, kind }: { text: string; kind: "quote" | "element" | "github" }) {
  const element = kind === "element"
  // An element's first line summarizes it, for example: <button> "Save".
  const summary = kind === "quote" ? text : text.split("\n", 1)[0]
  return <span className="mx-0.5 inline-flex max-w-[min(100%,34ch)] min-w-0 items-center gap-1 rounded-full bg-foreground/10 px-2 py-px align-baseline text-[0.92em] leading-snug text-foreground" data-mention-kind={kind} title={(kind === "quote" ? text : text.split("\n").slice(0, 3).join("\n")).slice(0, 600)}>
    <Icon icon={element ? Cursor01Icon : kind === "github" ? (/\bPR#/.test(text) ? GitPullRequestIcon : GithubIcon) : QuoteDownIcon} size={12} className="shrink-0 text-muted-foreground" /><span className="truncate">{summary.replace(/\s+/g, " ").trim()}</span>
  </span>
}

/** A model chosen for a Helios command: its agent icon, name, and optional reasoning effort. */
function ModelLabel({ raw }: { raw: string }) {
  const { id, effort } = parseModelMention(raw)
  const model = useContext(ModelMentionCatalog).find(entry => entry.id === id)
  const effortText = effort ? effortLabel(effort, model?.reasoningEffortLabels) : undefined
  return <span className="whitespace-nowrap font-medium text-foreground" data-mention-kind="model" title={model ? [model.name, effortText, model.provider ?? model.providerKind].filter(Boolean).join(" · ") : raw}>
    {model && <span className="me-1 inline-block align-[-0.15em]"><AgentIcon agent={model.providerKind ?? "codex"} identity={model.agentId ?? model.provider} compact size={14} /></span>}
    {model?.name ?? id.split("/").at(-1)}
    {effortText && <>{" "}<span className="font-normal text-muted-foreground">{effortText}</span></>}
  </span>
}

/** A `/delegate`, `/consult` or `/review` command and its models as one badge. */
function CommandLabel({ name, token }: { name: string; token: string }) {
  return <span className="mx-0.5 inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-xl bg-foreground/10 px-2 py-px align-baseline text-[0.92em] leading-snug" data-mention-kind="command">
    <span className="text-muted-foreground capitalize">{name}</span>
    {modelMentions(token).map(model => <ModelLabel key={model.start} raw={model.name} />)}
  </span>
}

export function PromptTokenLabel({ mention, computerName, interactive }: { mention: PromptToken; computerName?: (id: string) => string | undefined; interactive?: boolean }) {
  const { kind, name } = mention
  if (kind === "chat") return <ChatLabel id={name} interactive={interactive} />
  if (kind === "scratchpad") return <ScratchpadLabel id={name} interactive={interactive} />
  if (kind === "app") return <AppLabel slug={name} />
  if (kind === "command") return <CommandLabel name={name} token={mention.token} />
  if (kind === "model") return <ModelLabel raw={name} />
  if (kind === "quote" || kind === "element" || kind === "github") return <QuoteLabel text={name} kind={kind} />
  const label = kind === "skill" ? (mention.token.startsWith("/$") ? name : name.split(":").at(-1))
    : kind === "device" ? computerName?.(name) ?? name : name.split("/").at(-1)
  const icon = kind === "skill" ? CubeIcon : Folder01Icon
  const location = mention.root && (mention.root.hostId === "local" ? "This computer" : computerName?.(mention.root.hostId) ?? mention.root.hostId)
  return <span className="text-(--file-mention) data-[mention-kind=folder]:text-(--folder-mention) data-[mention-kind=device]:text-(--device-mention) data-[mention-kind=skill]:text-(--skill-mention) [&>svg]:me-1 [&>svg]:inline-block [&>svg]:align-[-0.125em] [&>img]:me-1 [&>img]:inline-block [&>img]:align-[-0.125em]" data-mention-kind={kind} title={mention.root && `${location} · ${mention.root.directory}${mention.root.path ? "/" + mention.root.path : ""}`}>
    {kind === "file" ? <FileTypeIcon path={name.replace(/(?::\d+(?::\d+)?|#L\d+(?:-L\d+)?)$/, "")} /> : kind === "device" ? <DeviceIcon computerId={name} size={14} /> : <Icon icon={icon} size={14} />}<span>{label}</span>
  </span>
}
