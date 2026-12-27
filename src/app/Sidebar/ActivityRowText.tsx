import { useMemo, type ReactNode } from "react"
import { FadingText } from "@/components/FadingText"
import { useLiveTurns } from "@/features/Conversations"
import { summaryOf, type Session } from "@/features/Sessions"
import { previewText } from "@/shared/previewText"

export function ActivityRowText({ title, project, message, source, messageClassName, device }: {
  title: string; project: string; message?: string; source: Session; messageClassName?: string; device: ReactNode
}) {
  const turns = useLiveTurns(message === undefined ? source.turns : undefined)
  message ??= summaryOf({ ...source, turns }).preview
  const preview = useMemo(() => previewText(message).slice(0, 240), [message])
  return <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-start">
    <FadingText>{title}</FadingText>
    <small className="flex min-w-0 items-center gap-1 text-[length:11px] font-normal text-muted-foreground">
      {device}
      <FadingText className="flex-1">{project}{preview && <> · <span className={messageClassName}>{preview}</span></>}</FadingText>
    </small>
  </span>
}
