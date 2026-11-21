import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { AssistantWorkspace } from "@/features/conversation"
import type { Session, Turn } from "../sessions/workspace-state"
import { useSourceChat } from "./use-source-chat"

export function SideChatPane({ session, directory, read }: {
  session: Session; directory: string; read?: (id: string, signal?: AbortSignal) => Promise<Turn[]>
}) {
  const source = useSourceChat(session, read, true)
  return <section className="chat-pane" aria-label={`Side chat: ${session.title}`}>
    {source.loading && !source.session?.turns.length && <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Spinner className="motion-reduce:animate-none" />Reading chat…</p>}
    {source.error && <div role="alert" className="p-4 text-sm text-destructive">{source.error}<Button size="xs" variant="outline" onClick={source.retry}>Retry</Button></div>}
    <AssistantWorkspace session={source.session!} directory={directory} running={false} loading={source.loading} updatingFiles={false} changeCount={0}
      recent={null} edit={() => {}} send={async () => {}} stop={() => {}} reviewChanges={() => {}} />
  </section>
}
