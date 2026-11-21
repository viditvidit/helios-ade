import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/ui/icon"
import { Spinner } from "@/components/ui/spinner"
import { AssistantWorkspace } from "@/features/conversation"
import type { Session, Turn } from "../sessions/workspace-state"
import { useSourceChat } from "./use-source-chat"

export function SideChatList({ chats, active, select }: { chats: Session[]; active?: string; select: (id: string) => void }) {
  if (!chats.length) return null
  return <nav aria-label="Side chats" className="flex shrink-0 items-center gap-2 overflow-x-auto border-b px-4 py-2">
    <span className="shrink-0 text-xs text-muted-foreground">Side chats</span>
    {chats.map(chat => <Button key={chat.id} size="xs" variant={active === chat.id ? "secondary" : "ghost"}
      className="max-w-56 shrink-0" aria-pressed={active === chat.id} title={chat.title} onClick={() => select(chat.id)}><span className="truncate">{chat.title}</span></Button>)}
  </nav>
}

export function SideChatPane({ session, directory, read, close }: {
  session: Session; directory: string; read?: (id: string) => Promise<Turn[]>; close: () => void
}) {
  const source = useSourceChat(session, read, true)
  return <section className="flex h-full min-h-0 min-w-0 flex-col" aria-label={`Side chat: ${session.title}`}>
    <header className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2">
      <span className="truncate text-sm font-medium" title={session.title}>{session.title}</span>
      <Button size="icon-sm" variant="ghost" aria-label="Close side chat" onClick={close}><Icon icon={Cancel01Icon} /></Button>
    </header>
    {source.loading && !source.session?.turns.length && <p role="status" className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Spinner />Reading chat…</p>}
    {source.error && <div role="alert" className="p-4 text-sm text-destructive">{source.error}<Button size="xs" variant="outline" onClick={source.retry}>Retry</Button></div>}
    <AssistantWorkspace session={source.session!} directory={directory} running={false} updatingFiles={false} changeCount={0}
      recent={null} edit={() => {}} send={async () => {}} stop={() => {}} reviewChanges={() => {}} />
  </section>
}
