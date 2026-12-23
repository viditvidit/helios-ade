import { memo, useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { Tooltip } from "radix-ui"
import type { Turn } from "@/features/Sessions"
import { delegationContinuationId, type DelegationView } from "@/shared/delegation"
import { visibleTimelineTurns } from "./ConversationTimeline"
import { MentionComputerName, messageAttachments } from "./MessageText"
import { SourcePrompt } from "./SourcePrompt"

const MessageMarker = memo(function MessageMarker({ id, index, active, prompt, sourceChat, skillNames, fallback, jump }: {
  id: string
  index: number
  active: boolean
  prompt: string
  sourceChat: boolean
  skillNames?: readonly string[]
  fallback: string
  jump: (id: string, keyboard: boolean) => void
}) {
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>
      <button type="button" aria-label={`Jump to message ${index + 1}`} aria-current={active || undefined} data-marker-id={id}
        className="group/marker grid h-3.5 w-6 shrink-0 cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onClick={event => jump(id, event.detail === 0)}>
        <span aria-hidden="true" className="size-1 rounded-full bg-muted-foreground/40 transition-colors group-hover/marker:bg-foreground group-focus-visible/marker:bg-foreground group-aria-[current]/marker:bg-foreground/80" />
      </button>
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content side="right" sideOffset={8} collisionPadding={8}
        className="z-50 w-max max-w-[min(16rem,var(--radix-tooltip-content-available-width))] rounded-lg border border-border/30 bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-sm">
        <PromptPreview prompt={prompt} sourceChat={sourceChat} skillNames={skillNames} fallback={fallback} />
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
})

function PromptPreview({ prompt, sourceChat, skillNames, fallback }: {
  prompt: string; sourceChat: boolean; skillNames?: readonly string[]; fallback: string
}) {
  const { body } = messageAttachments(prompt, undefined, sourceChat)
  return <div className="max-h-24 overflow-hidden wrap-anywhere [mask-image:linear-gradient(to_bottom,black_5rem,transparent_6rem)]">
    {body.trim() ? <SourcePrompt text={body} skillNames={skillNames} preview /> : <span className="text-muted-foreground">{fallback}</span>}
  </div>
}

export function MessageOutline({ turns, partial, delegations, sourceChat, computerName, transcript, pauseAutoFollow }: {
  turns: Turn[]
  partial: boolean
  delegations: readonly DelegationView[]
  sourceChat: boolean
  computerName?: (id: string) => string | undefined
  transcript: RefObject<HTMLDivElement | null>
  pauseAutoFollow: () => void
}) {
  const jump = useCallback((id: string, keyboard: boolean) => {
    const target = transcript.current?.querySelector<HTMLElement>(`[data-chat-prompt-id="${CSS.escape(id)}"]`)
    if (!target) return
    pauseAutoFollow()
    if (keyboard) target.focus({ preventScroll: true })
    const box = target.getBoundingClientRect()
    if (box.height === 0) {
      const group = target.closest<HTMLElement>("[data-turn-group]") ?? target
      group.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" })
      requestAnimationFrame(() => {
        if (target.isConnected) target.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" })
      })
      return
    }
    target.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" })
  }, [transcript, pauseAutoFollow])

  const returns = new Set(delegations.map(task => delegationContinuationId(task.id)))
  const prompts = visibleTimelineTurns(turns, partial).flatMap(turn => [
    ...(!turn.continuationOf && !turn.senderName && !returns.has(turn.id) && (turn.prompt.trim() || turn.attachments?.length || turn.images?.length) ? [turn] : []),
    ...(turn.steers ?? []),
  ])
  const ids = prompts.map(prompt => prompt.id).join("\n")
  const list = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<string>()
  const [overflow, setOverflow] = useState(false)

  // Follow the transcript: the active dot is the last prompt scrolled past the top of the view.
  useEffect(() => {
    const scroller = transcript.current?.parentElement
    if (!scroller || !list.current) return
    // Live collection follows prompt replacements. Read only the two prompts
    // around the current position during steady scrolling.
    const messages = scroller.getElementsByClassName("group/prompt")
    let index = 0
    let previous: string | undefined
    let frame = 0
    const messageTop = (element: Element) => {
      const rect = element.getBoundingClientRect()
      if (rect.height > 0) return rect.top
      return (element.closest("[data-turn-group]") ?? element).getBoundingClientRect().top
    }
    const update = () => {
      frame = 0
      if (scroller.closest("[data-sidebar-animating]")) return
      const top = scroller.getBoundingClientRect().top + scroller.clientHeight / 3
      index = Math.min(index, Math.max(0, messages.length - 1))
      while (index > 0 && messageTop(messages[index]) > top) index--
      while (index + 1 < messages.length && messageTop(messages[index + 1]) <= top) index++
      const current = messages[index]?.getAttribute("data-chat-prompt-id") ?? ids.split("\n")[0]
      if (current !== previous) {
        previous = current
        setActive(current)
      }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update) }
    update()
    scroller.addEventListener("scroll", schedule, { passive: true })
    return () => { scroller.removeEventListener("scroll", schedule); cancelAnimationFrame(frame) }
  }, [transcript, ids])

  // Long threads scroll the dots with the conversation; the list itself takes no wheel or touch scrolling.
  useEffect(() => {
    const element = list.current
    if (!element) return
    setOverflow(element.scrollHeight > element.clientHeight + 1)
    const marker = active && element.querySelector<HTMLElement>(`[data-marker-id="${CSS.escape(active)}"]`)
    if (marker) element.scrollTo({ top: marker.offsetTop - (element.clientHeight - marker.offsetHeight) / 2, behavior: "smooth" })
  }, [active, ids])

  if (prompts.length < 2) return null

  return <nav aria-label="Message outline" data-message-outline
    className="pointer-events-none absolute start-1 top-12 bottom-(--conversation-footer-height) z-2 flex items-center motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-300">
    <div ref={list} className={`pointer-events-auto flex max-h-full flex-col overflow-hidden ${overflow ? "[mask-image:linear-gradient(to_bottom,transparent,black_24px,black_calc(100%-24px),transparent)]" : ""}`}>
      <MentionComputerName.Provider value={computerName}>
        <Tooltip.Provider delayDuration={150}>
          {prompts.map((prompt, index) => <MessageMarker key={prompt.id} id={prompt.id} index={index} active={prompt.id === active} prompt={prompt.prompt}
            sourceChat={sourceChat && prompt.id.startsWith("import-")} skillNames={"skillNames" in prompt ? prompt.skillNames : undefined}
            fallback={prompt.attachments?.[0]?.name ?? "Message with attachment"} jump={jump} />)}
        </Tooltip.Provider>
      </MentionComputerName.Provider>
    </div>
  </nav>
}
