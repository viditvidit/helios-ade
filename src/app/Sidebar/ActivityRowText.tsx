import { useMemo, type ReactNode } from "react"
import { FadingText } from "@/components/FadingText"
import { previewText } from "./previewText"

export function ActivityRowText({ title, project, message, messageClassName, device }: {
  title: string; project: string; message: string; messageClassName?: string; device: ReactNode
}) {
  const heading = useMemo(() => previewText(title), [title])
  const preview = useMemo(() => previewText(message).slice(0, 240), [message])
  return <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-start">
    <FadingText>{heading}</FadingText>
    <small className="flex min-w-0 items-center gap-1 text-[length:11px] font-normal text-muted-foreground">
      {device}
      <FadingText className="flex-1">{project}{preview && <> · <span className={messageClassName}>{preview}</span></>}</FadingText>
    </small>
  </span>
}
