import { AssistantWorkspace } from "@/features/Conversations"
import type { ComponentProps } from "react"
import { useSourceChat } from "./useSourceChat"
import { Button } from "@/components/ui/button"

type Props = Pick<ComponentProps<typeof AssistantWorkspace>, "session" | "directory" | "computer" | "runner" | "running" | "updatingFiles" | "runtimeRequests" | "changeCount" | "reviewChanges" | "edit" | "send" | "stop"> & {
  targetPending?: boolean
  targetError?: string
  retryTarget?: () => void
  read?: import("@/shared/imports").ReadSourceChat
}

export function SideChatPane({ session, read, targetPending, targetError, retryTarget, ...workspace }: Props) {
  const source = useSourceChat(session, read, true)
  return <section className="chat-pane" aria-label={`Side chat: ${session.title}`}>
    {targetError && <div className="p-3 text-sm text-destructive"><p role="alert">{targetError}</p>
      {retryTarget && <Button size="xs" variant="outline" onClick={retryTarget}>Retry</Button>}
    </div>}
    <AssistantWorkspace {...workspace} isSideChat updatingFiles={workspace.updatingFiles || Boolean(targetPending)} session={source.session!} loading={source.loading || Boolean(targetPending)}
      sourceAccountId={source.accountId} sourceImage={source.readImage} sourceError={source.error} sourceLoading={source.loading} retrySource={source.retry}
      recent={null} />
  </section>
}
