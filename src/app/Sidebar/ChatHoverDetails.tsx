import { HoverCard } from "radix-ui"
import { ComputerTerminal01Icon } from "@hugeicons/core-free-icons"
import { useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent, type ReactElement } from "react"
import { AgentIcon } from "@/components/AgentIcon"
import { DeviceIcon } from "@/components/DeviceIcon"
import { Icon } from "@/components/ui/icon"
import { effortLabel } from "@/components/Models/ReasoningEffortSlider"
import type { TerminalTabs } from "@/features/Terminal"
import type { ActivityStatus } from "./activityGroups"
import { SessionTime, sideChatParent, summaryOf, type Project, type Session } from "@/features/Sessions"
import type { GitQuery } from "./useChatGitStatus"
import { ChatGitRows, type OpenPullRequest } from "./ChatGitRows"
import { chatGitQueries } from "./chatGitQueries"
import { participantLabel } from "@/shared/runtime"
import { recordedModelName } from "@/shared/recordedModel"
import type { ReadSourceChat } from "@/shared/imports"
import type { WorkspaceRunner } from "@/shared/runner"
import { chatTitleText } from "@/shared/previewText"
import { usePreference } from "@/shared/PreferencesProvider"
import type { DelegationView } from "@/shared/delegation"

/** The chat, its side chats, and its delegated chats, parent first. */
function chatFamily(project: Project, root: Session, delegations: readonly DelegationView[]) {
  const chats = new Set([root])
  for (const parent of chats) {
    for (const child of project.sessions) if (sideChatParent(project, child)?.id === parent.id) chats.add(child)
    for (const task of delegations) if (task.parentThreadId === parent.id) {
      const child = project.sessions.find(chat => chat.id === task.child.id)
      if (child) chats.add(child)
    }
  }
  return chats
}

export function ChatHoverDetails({ project, session, terminalChat, delegations = [], lastChatRun, readSource, workspaceFor, chatTerminals, activity, open, onOpenChange, openPullRequest, children }: {
  chatTerminals: Record<string, TerminalTabs>
  open: boolean; onOpenChange: (open: boolean) => void
  openPullRequest?: OpenPullRequest
  activity?: ActivityStatus
  children: (indicator?: ReactElement) => ReactElement; project: Project; session: Session; terminalChat: Session
  delegations?: readonly DelegationView[]; lastChatRun?: WorkspaceRunner["lastChatRun"]
  workspaceFor?: WorkspaceRunner["workspaceFor"]
  readSource?: ReadSourceChat
}) {
  const row = useRef<HTMLAnchorElement>(null)
  const chatGitWork = usePreference(state => state.preferences.chatGitWork)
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
  // The card belongs to its row: close it as soon as the list (or page) scrolls.
  useEffect(() => {
    if (!open) return
    const close = (event: Event) => { if (!card.current?.contains(event.target as Node)) onOpenChange(false) }
    window.addEventListener("scroll", close, { capture: true, passive: true })
    return () => window.removeEventListener("scroll", close, { capture: true })
  }, [open, onOpenChange])
  const run = lastChatRun?.(session.id)
  const source = session.importInfo
  const device = run?.device ?? (source?.sourceHost === "local" ? "This computer" : source?.sourceHost)
  const lastTurn = summaryOf(session).lastTurn
  const provider = run?.provider ?? lastTurn?.providerKind ?? source?.providerKind ?? (source ? "codex" : undefined)
  const sourceId = open && !run && !lastTurn && source?.providerKind === "claude" ? session.id : undefined
  const sourceUpdatedAt = session.updatedAt
  const [sourceModel, setSourceModel] = useState<{ updatedAt?: number; modelId?: string; reasoningEffort?: string }>()
  const imported = sourceModel?.updatedAt === sourceUpdatedAt ? sourceModel : undefined
  useEffect(() => {
    if (!sourceId || !readSource || imported) return
    const controller = new AbortController()
    void readSource(sourceId, controller.signal).then(({ turns }) => {
      const turn = turns.at(-1)
      if (!controller.signal.aborted) setSourceModel({ updatedAt: sourceUpdatedAt, modelId: turn?.modelId, reasoningEffort: turn?.reasoningEffort })
    }).catch(() => {})
    return () => controller.abort()
  }, [sourceId, sourceUpdatedAt, readSource, imported])
  const model = run?.model ?? recordedModelName(lastTurn?.modelId ?? imported?.modelId)
  const effort = run ? run.reasoningEffort : lastTurn?.reasoningEffort ?? imported?.reasoningEffort
  const modelLabel = model && effort ? `${model} ${effortLabel(effort)}` : model
  // Every distinct agent that worked in this chat, its side chats, or its delegations.
  const agents = useMemo(() => {
    if (!open) return []
    const seen = new Set<string>()
    return [...chatFamily(project, session, delegations)].flatMap(chat => {
      const chatRun = lastChatRun?.(chat.id)
      const turn = summaryOf(chat).lastTurn
      const agent = chatRun?.provider ?? turn?.providerKind ?? chat.importInfo?.providerKind
      const identity = chatRun?.agentId ?? turn?.participantName
      // One icon per agent, whatever account or profile ran it; custom ACP agents differ by identity.
      if (!agent) return []
      const key = agent === "acp" ? `acp:${identity ?? ""}` : agent
      if (seen.has(key)) return []
      seen.add(key)
      return [{ key, agent, identity, label: participantLabel(turn?.participantName, agent) }]
    })
  }, [open, project, session, delegations, lastChatRun])
  const indicatorQuery = chatGitQueries(project, session, lastChatRun, chatGitWork[session.id], workspaceFor).indicator
  const { queries, terminals } = useMemo(() => {
    const queries = new Map<string, GitQuery>()
    const terminals: { chatId: string; shell: NonNullable<TerminalTabs["shells"]>[number] }[] = []
    if (!visible && !open) return { queries, terminals }
    const family = (root: Session) => {
      const chats = new Set([root])
      for (const parent of chats) for (const child of project.sessions) {
        if (sideChatParent(project, child)?.id === parent.id) chats.add(child)
      }
      return chats
    }
    for (const chat of family(terminalChat)) {
      for (const shell of chatTerminals[chat.id]?.shells ?? []) {
        if (shell.attached && shell.owner && !shell.unavailable) terminals.push({ chatId: chat.id, shell })
      }
    }
    for (const chat of family(session)) {
      const own = chatGitQueries(project, chat, lastChatRun, chatGitWork[chat.id], workspaceFor).queries
      for (const [key, query] of own) {
        // Only the hovered chat lists its linked pull requests.
        if (chat.id === session.id || !key.startsWith("https://")) queries.set(key, query)
      }
    }
    return { queries, terminals }
  }, [project, session, terminalChat, lastChatRun, chatGitWork, workspaceFor, chatTerminals, visible, open])

  const terminalKey = JSON.stringify(terminals)
  const terminalRequests = useMemo(() => JSON.parse(terminalKey) as typeof terminals, [terminalKey])
  const [terminalDevices, setTerminalDevices] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    setTerminalDevices(new Map())
    if (!open || !workspaceFor) return
    let current = true
    void Promise.all(terminalRequests.map(async ({ chatId, shell }) => {
      try {
        const root = shell.root
        const access = workspaceFor(chatId, undefined, undefined, { id: root.computerId, name: shell.computer,
          directory: root.directory, projectFolder: root.directory, projectDirectory: project.directory, projectId: project.id,
          kind: root.computerId === "local" ? "local" : "device", available: true })
        return await access.invoke<boolean>("terminal_status", { sessionId: shell.id, pinned: true, owner: shell.owner }) ? shell : undefined
      } catch { return undefined }
    })).then(shells => {
      if (current) setTerminalDevices(new Map(shells.flatMap(shell => shell ? [[shell.root.computerId, shell.computer]] : [])))
    })
    return () => { current = false }
  }, [open, terminalRequests, workspaceFor, project.id, project.directory])

  const known = new Set(Array.from(queries.keys()).filter(key => key.startsWith("https://")))
  const gitRows = Array.from(queries, ([key, query]) => !open && activity && query.path === indicatorQuery?.path && query.directory === indicatorQuery.directory
    ? null : <ChatGitRows key={key} query={query} visible={open} known={known}
      openPullRequest={openPullRequest && ((url, root) => { onOpenChange(false); openPullRequest(url, root) })} />)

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
          <span className="[mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)] min-w-0 flex-1 overflow-hidden whitespace-nowrap">{session.titleRenamed ? session.title : chatTitleText(session.title)}</span>
          {device && <span title={device} aria-label={device} role="img"><DeviceIcon computerId={run?.hostId ?? source?.sourceHost} kind={device === "This computer" ? "laptop" : "computer"} /></span>}
          {(!activity || activity === "Completed") && <SessionTime timestamp={session.updatedAt ?? lastTurn?.startedAt} />}
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 text-muted-foreground">
          {agents.length > 1 ? <div className="flex min-w-0 items-center gap-2">
            <span className="flex shrink-0 items-center gap-1.5">{agents.map(({ key, agent, identity, label }) =>
              <span key={key} role="img" aria-label={label} title={label} className="flex"><AgentIcon agent={agent} identity={identity} size={16} /></span>)}</span>
            {device && <span className="truncate">{device}</span>}
          </div> : (provider || device) && <div className="flex min-w-0 items-center gap-2">
            {provider && <AgentIcon agent={provider} identity={run?.agentId ?? lastTurn?.participantName} size={16} />}
            <span className="truncate">{[modelLabel ?? (provider && participantLabel(undefined, provider)), device].filter(Boolean).join(" · ")}</span>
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
