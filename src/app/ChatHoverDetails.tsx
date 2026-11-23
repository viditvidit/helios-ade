import { HoverCard } from "radix-ui"
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { SessionTime, sideChatParent, type Project, type Session } from "@/features/Sessions"
import { localWorkspaceAccess } from "@/features/Hub/workspaceAccess"
import type { GitQuery } from "./useChatGitStatus"
import { ChatGitRows } from "./ChatGitRows"
import { participantLabel } from "@/shared/runtime"
import type { WorkspaceRunner } from "@/shared/runner"

function transcriptGit(turns: Session["turns"]) {
  const links = new Set<string>()
  let branch: string | undefined
  let branchTurn: string | undefined
  for (const turn of turns) {
    for (const part of turn.parts) {
      if (part.type !== "tool") continue
      for (const match of part.output.matchAll(/^(?:On branch ([^\s]+)|Switched to (?:a new )?branch '([^']+)'|## ([^\s]+?)\.\.\.[^\s]+)(?:\s|$|\.\.\.)/gm)) {
        branchTurn = turn.id
        branch = match[1] ?? match[2] ?? match[3]
      }
    }
    for (const text of [turn.prompt, ...turn.parts.map(part => part.type === "text" ? part.text : part.output)]) {
      for (const match of text.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\b/gi)) links.add(match[0])
    }
  }
  return { links, branch, branchTurn }
}

export function ChatHoverDetails({ project, session, lastChatRun, open, onOpenChange, children }: {
  open: boolean; onOpenChange: (open: boolean) => void
  children: ReactElement; project: Project; session: Session; lastChatRun?: WorkspaceRunner["lastChatRun"]
}) {
  const row = useRef<HTMLAnchorElement>(null)
  const [visible, setVisible] = useState(false)
  const [gitContainer, setGitContainer] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!row.current) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(row.current)
    return () => observer.disconnect()
  }, [])
  const run = lastChatRun?.(session.id)
  const source = session.importInfo
  const device = run?.device ?? (source?.sourceHost === "local" ? "This computer" : source?.sourceHost)
  const provider = run?.provider ?? session.turns.at(-1)?.providerKind ?? source?.providerKind ?? (source ? "codex" : undefined)
  const lastTurn = session.turns.at(-1)
  const { queries, mentioned } = useMemo(() => {
    const queries = new Map<string, GitQuery>()
    const mentioned = new Set<string>()
    if (!visible && !gitContainer) return { queries, mentioned }
    const family = new Set([session])
    for (const parent of family) {
      for (const child of project.sessions) {
        if (sideChatParent(project, child)?.id === parent.id) family.add(child)
      }
    }
    for (const chat of family) {
      const receipt = lastChatRun?.(chat.id)
      const directory = receipt?.directory ?? chat.importInfo?.sourceDirectory ?? project.directory
      const host = chat.importInfo?.sourceHost ?? project.hostId ?? "local"
      const access = receipt?.access ?? (host === "local" ? localWorkspaceAccess : undefined)
      const git = transcriptGit(chat.turns)
      const branch = git.branchTurn && git.branchTurn === chat.turns.at(-1)?.id ? git.branch : receipt?.branch ?? git.branch
      if (branch && !["main", "master", "HEAD"].includes(branch)) {
        queries.set(JSON.stringify([receipt?.device ?? host, directory, branch]), { path: branch, directory, access })
      }
      for (const url of git.links) {
        mentioned.add(url)
        if (!queries.get(url)?.access) queries.set(url, { path: url, directory, access })
      }
    }
    return { queries, mentioned }
  }, [project, session, lastChatRun, visible, gitContainer])

  return <HoverCard.Root open={open} onOpenChange={onOpenChange} openDelay={0}>
    <HoverCard.Trigger asChild ref={row}>{children}</HoverCard.Trigger>
    <HoverCard.Portal><HoverCard.Content side="right" align="start" sideOffset={8} className="z-50 w-80 max-w-[var(--radix-hover-card-content-available-width)] rounded-xl border bg-popover px-2.5 py-2 text-[13px]/[18px] text-popover-foreground shadow-lg">
      <div className="grid max-h-[min(24rem,var(--radix-hover-card-content-available-height))] min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 overflow-x-hidden overflow-y-auto">
        <div className="flex min-w-0 items-center gap-2">
          <span className="chat-hover-title min-w-0 flex-1 overflow-hidden whitespace-nowrap">{session.title}</span>
          {device && <span title={device} aria-label={device} role="img"><DeviceIcon kind={device === "This computer" ? "laptop" : "computer"} /></span>}
          <SessionTime timestamp={session.updatedAt ?? lastTurn?.startedAt} />
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 [&_a]:truncate text-muted-foreground [&>div:not(.chat-git-rows)]:flex [&>div]:items-center [&>div]:gap-2 [&_svg]:shrink-0">
          {(provider || device) && <div>
            {provider && <AgentIcon agent={provider} size={16} />}
            <span className="truncate">{[run?.model ?? (provider && participantLabel(undefined, provider)), device].filter(Boolean).join(" · ")}</span>
          </div>}
          <div ref={setGitContainer} className="chat-git-rows" />
        </div>
      </div>
    </HoverCard.Content></HoverCard.Portal>
    {Array.from(queries, ([key, query]) => <ChatGitRows key={key} query={query} mentioned={mentioned} container={gitContainer} />)}
  </HoverCard.Root>
}
