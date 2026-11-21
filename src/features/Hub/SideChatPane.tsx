import { AssistantWorkspace } from "@/features/Conversations"
import type { ComponentProps } from "react"
import { useSourceChat } from "./useSourceChat"

type Props = Pick<ComponentProps<typeof AssistantWorkspace>, "session" | "directory" | "computer" | "runner" | "running" | "updatingFiles" | "runtimeRequests" | "edit" | "send" | "stop"> & {
  read?: import("@/shared/imports").ReadSourceChat
}

export function SideChatPane({ session, read, ...workspace }: Props) {
  const source = useSourceChat(session, read, true)
  return <section className="chat-pane" aria-label={`Side chat: ${session.title}`}>
    <AssistantWorkspace {...workspace} session={source.session!} loading={source.loading} changeCount={0}
      sourceAccountId={source.accountId} sourceImage={source.readImage} sourceError={source.error} sourceLoading={source.loading} retrySource={source.retry}
      recent={null} reviewChanges={() => {}} />
  </section>
}
