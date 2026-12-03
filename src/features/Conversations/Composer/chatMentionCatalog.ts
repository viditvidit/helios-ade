import { createContext } from "react"
import { projectKey, projectName, sideChatParent, summaryOf, type Project } from "@/features/Sessions"

type ChatChoice = { id: string; title: string; detail: string; currentProject: boolean; updatedAt: number; open: () => void }

export const ChatMentionCatalog = createContext<() => ReadonlyMap<string, ChatChoice>>(() => new Map())

export function chatMentionCatalog(projects: Project[], currentProjectId: string | undefined, select: (id: string, project: Project) => void) {
  let choices: Map<string, ChatChoice> | undefined
  return () => choices ??= listChats(projects, currentProjectId, select)
}

function listChats(projects: Project[], currentProjectId: string | undefined, select: (id: string, project: Project) => void) {
  const chats = new Map<string, ChatChoice>()
  for (const project of projects) {
    for (const chat of project.sessions) {
      if (!summaryOf(chat).hasHistory && !chat.importInfo && !chat.participantId) continue
      const parent = sideChatParent(project, chat)
      chats.set(chat.id, {
        id: chat.id, title: chat.title, currentProject: projectKey(project) === currentProjectId, updatedAt: chat.updatedAt ?? 0,
        detail: [projectName(project), parent?.title].filter(Boolean).join(" · "),
        open: () => select(chat.id, project),
      })
    }
  }
  return chats
}
