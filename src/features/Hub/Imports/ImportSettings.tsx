import { useMemo } from "react"
import type { AccountView } from "@/shared/runtime"
import { projectName, type DesktopState } from "@/features/Sessions"
import type { HubClient } from "../client"
import { AddedThreads } from "./AddedThreads"
import { NativeChatBrowser } from "./NativeChatBrowser"

export function ImportSettings({ client, accounts, state, restore, lock }: {
  client: HubClient; accounts: AccountView[]; state: DesktopState; restore: (state: DesktopState) => void; lock: (busy: boolean) => void
}) {
  const added = useMemo(() => state.projects.flatMap(project => project.sessions.flatMap(chat => chat.importInfo?.added && !chat.importInfo.shown ? [{
    id: chat.id, title: chat.title, agent: chat.importInfo.sourceName ?? chat.importInfo.providerKind ?? "Agent", directory: chat.importInfo.sourceDirectory ?? project.directory, project: projectName(project),
  }] : [])), [state.projects])
  async function importAdded(ids: string[]) {
    await client.showImported(ids)
    const imported = new Set(ids)
    restore({ ...state, projects: state.projects.map(project => ({ ...project, sessions: project.sessions.map(chat => imported.has(chat.id) && chat.importInfo ? { ...chat, importInfo: { ...chat.importInfo, shown: true } } : chat) })) })
  }
  return <section className="space-y-3 rounded-lg border bg-(--settings-surface) p-4">
    <h3 className="font-medium">Agent chat history</h3>
    <p className="text-sm text-muted-foreground">Choose an agent, read its chats, add the ones you want, then import them into the sidebar. ACP chat history requires session listing and transcript loading from the installed agent.</p>
    <NativeChatBrowser client={client} accounts={accounts} state={state} restore={restore} lock={lock} />
    <AddedThreads threads={added} importThreads={importAdded} read={id => client.readSource(id)} />
  </section>
}
