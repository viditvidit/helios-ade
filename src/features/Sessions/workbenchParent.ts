import type { DelegationView } from "@/shared/delegation"
import { sideChatParent, type Project, type Session } from "./workspaceState"

// Pane ownership is presentation only. A delegated run keeps its own execution route.
export function workbenchParent(project: Project | undefined, chat: Session | undefined, delegations: readonly DelegationView[]) {
  if (!project || !chat) return
  const ownerId = delegations.find(task => task.child.id === chat.id)?.parentThreadId
  const owner = ownerId ? project.sessions.find(item => item.id === ownerId) : sideChatParent(project, chat)
  if (!owner || owner.id === chat.id) return
  return sideChatParent(project, owner) ?? owner
}
