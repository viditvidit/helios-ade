import { memo, useCallback, type RefObject } from "react"
import { Tooltip } from "radix-ui"
import type { Turn } from "@/features/Sessions"
import { delegationContinuationId, type DelegationView } from "@/shared/delegation"
import { visibleTimelineTurns } from "./ConversationTimeline"
import { MentionComputerName, messageAttachments } from "./MessageText"
import { SourcePrompt } from "./SourcePrompt"

const MessageMarker = memo(function MessageMarker({ id, index, prompt, sourceChat, skillNames, fallback, jump }: {
  id: string
  index: number
  prompt: string
  sourceChat: boolean
  skillNames?: readonly string[]
  fallback: string
  jump: (id: string, keyboard: boolean) => void
}) {
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>
      <button type="button" aria-label={`Jump to message ${index + 1}`}
        className="group/marker grid size-6 shrink-0 cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onClick={event => jump(id, event.detail === 0)}>
        <span aria-hidden="true" className="size-1 rounded-full bg-muted-foreground/50 group-hover/marker:bg-foreground group-focus-visible/marker:bg-foreground" />
      </button>
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content side="left" sideOffset={8} collisionPadding={8}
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
    target.scrollIntoView({ block: "start", inline: "nearest", behavior: "instant" })
  }, [transcript, pauseAutoFollow])

  const returns = new Set(delegations.map(task => delegationContinuationId(task.id)))
  const prompts = visibleTimelineTurns(turns, partial).flatMap(turn => [
    ...(!turn.continuationOf && !turn.senderName && !returns.has(turn.id) && (turn.prompt.trim() || turn.attachments?.length || turn.images?.length) ? [turn] : []),
    ...(turn.steers ?? []),
  ])
  if (prompts.length < 2) return null

  return <nav aria-label="Message outline" data-message-outline
    className="pointer-events-none absolute end-1 top-12 bottom-(--conversation-footer-height) z-2 flex items-center">
    <div className="pointer-events-auto flex max-h-full flex-col overflow-y-auto overscroll-contain no-scrollbar">
      <MentionComputerName.Provider value={computerName}>
        <Tooltip.Provider delayDuration={150}>
          {prompts.map((prompt, index) => <MessageMarker key={prompt.id} id={prompt.id} index={index} prompt={prompt.prompt}
            sourceChat={sourceChat && prompt.id.startsWith("import-")} skillNames={"skillNames" in prompt ? prompt.skillNames : undefined}
            fallback={prompt.attachments?.[0]?.name ?? "Message with attachment"} jump={jump} />)}
        </Tooltip.Provider>
      </MentionComputerName.Provider>
    </div>
  </nav>
}
