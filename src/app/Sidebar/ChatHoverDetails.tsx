import { HoverCard } from "radix-ui"
import { ComputerTerminal01Icon } from "@hugeicons/core-free-icons"
import { useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent, type ReactElement } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Icon } from "@/components/ui/icon"
import type { TerminalTabs } from "@/features/Terminal"
import type { ActivityStatus } from "./activityGroups"
import { SessionTime, sideChatParent, type Project, type Session } from "@/features/Sessions"
import { localWorkspaceAccess } from "@/features/Hub"
import { visibleConversationTurns } from "@/shared/conversationHistory"
import type { GitQuery } from "./useChatGitStatus"
import { ChatGitRows } from "./ChatGitRows"
import { participantLabel } from "@/shared/runtime"
import type { WorkspaceRunner } from "@/shared/runner"

function transcriptBranch(turns: Session["turns"]) {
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
  }
  return { branch, branchTurn }
}

function linkedPullRequests(turns: Session["turns"]) {
  const links = new Set<string>()
  for (const turn of visibleConversationTurns(turns.filter(turn => !turn.replacesTurnId || !turn.pendingAdmission))) {
    const messages = [
      turn.prompt,
      ...(turn.steers ?? []).map(steer => steer.prompt),
      ...turn.parts.flatMap(part => part.type === "text" && part.phase !== "reasoning" ? [part.text] : []),
    ]
    for (const text of messages) {
      for (const match of text.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+\b/gi)) {
        links.delete(match[0])
        links.add(match[0])
      }
    }
  }
  return links
}

export function ChatHoverDetails({ project, session, lastChatRun, chatTerminals, activity, open, onOpenChange, children }: {
  chatTerminals: Record<string, TerminalTabs>
  open: boolean; onOpenChange: (open: boolean) => void
  activity?: ActivityStatus
  children: (indicator?: ReactElement) => ReactElement; project: Project; session: Session; lastChatRun?: WorkspaceRunner["lastChatRun"]
}) {
  const row = useRef<HTMLAnchorElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const closePreview = useEffectEvent(() => {
    if (open) onOpenChange(false)
  })
  useEffect(() => {
    if (!row.current) return
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting)
      if (!entry.isIntersecting) closePreview()
    })
    observer.observe(row.current)
    return () => {
      observer.disconnect()
      closePreview()
    }
  }, [])
  const run = lastChatRun?.(session.id)
  const source = session.importInfo
  const device = run?.device ?? (source?.sourceHost === "local" ? "This computer" : source?.sourceHost)
  const provider = run?.provider ?? session.turns.at(-1)?.providerKind ?? source?.providerKind ?? (source ? "codex" : undefined)
  const lastTurn = session.turns.at(-1)
  const { queries, terminalDevices, indicatorQuery } = useMemo(() => {
    const queries = new Map<string, GitQuery>()
    const terminalDevices = new Map<string, string>()
    let indicatorQuery: GitQuery | undefined
    if (!visible && !open) return { queries, terminalDevices, indicatorQuery }
    const family = new Set([session])
    for (const parent of family) {
      for (const child of project.sessions) {
        if (sideChatParent(project, child)?.id === parent.id) family.add(child)
      }
    }
    for (const chat of family) {
      for (const shell of chatTerminals[chat.id]?.shells ?? []) {
        if (shell.attached && !shell.unavailable) terminalDevices.set(shell.root.computerId, shell.computer)
      }
      const receipt = lastChatRun?.(chat.id)
      const directory = receipt?.directory ?? chat.importInfo?.sourceDirectory ?? project.directory
      const host = receipt?.hostId ?? chat.importInfo?.sourceHost ?? project.hostId ?? "local"
      const access = receipt?.access ?? (host === "local" ? localWorkspaceAccess : undefined)
      const git = transcriptBranch(chat.turns)
      const branch = git.branchTurn && git.branchTurn === chat.turns.at(-1)?.id ? git.branch : receipt?.branch ?? git.branch
      if (branch && !["main", "master", "HEAD"].includes(branch)) {
        const query = { path: branch, directory, access }
        queries.set(JSON.stringify([receipt?.device ?? host, directory, branch]), query)
        if (chat.id === session.id) indicatorQuery = query
      }
      if (chat.id === session.id) {
        for (const url of linkedPullRequests(chat.turns)) {
          indicatorQuery = { path: url, directory, access }
          queries.set(url, indicatorQuery)
        }
      }
    }
    return { queries, terminalDevices, indicatorQuery }
  }, [project, session, lastChatRun, chatTerminals, visible, open])

  const gitRows = Array.from(queries, ([key, query]) => !open && activity && query === indicatorQuery
    ? null : <ChatGitRows key={key} query={query} visible={open} />)

  function containsTarget(target: EventTarget | null) {
    return target instanceof Node && (row.current?.contains(target) || card.current?.contains(target))
  }

  // Radix can keep a HoverCard open after a text selection or pointer press.
  function enter(event: PointerEvent) {
    event.preventDefault()
    if (event.pointerType !== "touch") onOpenChange(true)
  }

  function leave(event: PointerEvent) {
    event.preventDefault()
    if (event.pointerType !== "touch" && !containsTarget(event.relatedTarget)) onOpenChange(false)
  }

  return <HoverCard.Root open={open} onOpenChange={onOpenChange}>
    <HoverCard.Trigger asChild ref={row} onPointerEnter={enter} onPointerLeave={leave}
      onFocus={event => {
        event.preventDefault()
        if (event.target.matches(":focus-visible")) onOpenChange(true)
      }} onBlur={event => {
        event.preventDefault()
        if (!containsTarget(event.relatedTarget) && !row.current?.matches(":hover") && !card.current?.matches(":hover")) onOpenChange(false)
      }}>{children(activity && indicatorQuery ? <ChatGitRows query={indicatorQuery} visible iconOnly /> : undefined)}</HoverCard.Trigger>
    <HoverCard.Portal><HoverCard.Content ref={card} onPointerEnter={enter} onPointerLeave={leave}
      side="right" align="start" sideOffset={8} className="before:pointer-events-auto before:absolute before:inset-y-0 before:w-2.5 before:content-[''] data-[side=right]:before:right-full data-[side=left]:before:left-full in-[body:has([data-slot=thread-menu][data-state=open])]:invisible z-50 w-80 max-w-[var(--radix-hover-card-content-available-width)] rounded-xl border border-border/30 bg-popover px-2.5 py-2 text-[13px]/[18px] text-popover-foreground shadow-lg">
      <div className="grid max-h-[min(24rem,var(--radix-hover-card-content-available-height))] min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 overflow-x-hidden overflow-y-auto overscroll-contain">
        <div className="flex min-w-0 items-center gap-2">
          <span className="[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)] min-w-0 flex-1 overflow-hidden whitespace-nowrap">{session.title}</span>
          {device && <span title={device} aria-label={device} role="img"><DeviceIcon computerId={run?.hostId ?? source?.sourceHost} kind={device === "This computer" ? "laptop" : "computer"} /></span>}
          {(!activity || activity === "Completed") && <SessionTime timestamp={session.updatedAt ?? lastTurn?.startedAt} />}
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 text-muted-foreground">
          {(provider || device) && <div className="flex min-w-0 items-center gap-2">
            {provider && <AgentIcon agent={provider} size={16} />}
            <span className="truncate">{[run?.model ?? (provider && participantLabel(undefined, provider)), device].filter(Boolean).join(" · ")}</span>
          </div>}
          {Array.from(terminalDevices, ([id, name]) => <div key={id} className="flex min-w-0 items-center gap-2">
            <Icon icon={ComputerTerminal01Icon} className="shrink-0" />
            <span className="truncate" title={name}>Terminal open on {name}</span>
          </div>)}
          <div className="grid min-w-0 gap-1 empty:hidden">{gitRows}</div>
        </div>
      </div>
    </HoverCard.Content></HoverCard.Portal>
    {!open && gitRows}
  </HoverCard.Root>
}
