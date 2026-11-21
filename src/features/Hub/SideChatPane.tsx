import { AssistantWorkspace } from "@/features/Conversations"
import type { ComponentProps, ReactNode } from "react"
import { useSourceChat } from "./useSourceChat"

type Props = Pick<ComponentProps<typeof AssistantWorkspace>, "session" | "directory" | "computer" | "runner" | "running" | "updatingFiles" | "runtimeRequests" | "changeCount" | "reviewChanges" | "edit" | "send" | "stop"> & {
  computerSelector?: ReactNode
  read?: import("@/shared/imports").ReadSourceChat
}

export function SideChatPane({ session, read, computerSelector, ...workspace }: Props) {
  const source = useSourceChat(session, read, true)
  return <section className="chat-pane" aria-label={`Side chat: ${session.title}`}>
    {computerSelector}
    <AssistantWorkspace {...workspace} session={source.session!} loading={source.loading}
      sourceAccountId={source.accountId} sourceImage={source.readImage} sourceError={source.error} sourceLoading={source.loading} retrySource={source.retry}
      recent={null} />
  </section>
}
