import type { AccountView } from "@/shared/runtime"
import type { DesktopState } from "@/features/Sessions"
import type { HubClient } from "../client"
import { NativeChatBrowser } from "./NativeChatBrowser"

export function ImportSettings({ client, accounts, state, restore, lock }: {
  client: HubClient; accounts: AccountView[]; state: DesktopState; restore: (state: DesktopState) => void; lock: (busy: boolean) => void
}) {
  return <section className="space-y-3 rounded-lg border bg-(--settings-surface) p-4">
    <h3 className="font-medium">Agent chat history</h3>
    <p className="text-sm text-muted-foreground">Choose an agent to read its own chats, open one without importing it, and import the ones you pick. Import project chats links every chat from that agent that belongs to one of your projects. ACP chat history requires session listing and transcript loading from the installed agent.</p>
    <NativeChatBrowser client={client} accounts={accounts} state={state} restore={restore} lock={lock} />
  </section>
}
