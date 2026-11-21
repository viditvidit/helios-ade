import { AssistantWorkspace } from "@/features/conversation"
import type { Session } from "../sessions/workspace-state"
import { useSourceChat } from "./use-source-chat"

export function SideChatPane({ session, directory, read }: {
  session: Session; directory: string; read?: import("@/shared/imports").ReadSourceChat
}) {
  const source = useSourceChat(session, read, true)
  return <section className="chat-pane" aria-label={`Side chat: ${session.title}`}>
    <AssistantWorkspace session={source.session!} directory={directory} running={false} loading={source.loading} updatingFiles={false} changeCount={0}
      sourceGaps={source.gaps} sourceImage={source.readImage} sourceError={source.error} sourceLoading={source.loading} retrySource={source.retry}
      recent={null} edit={() => {}} send={async () => {}} stop={() => {}} reviewChanges={() => {}} />
  </section>
}
