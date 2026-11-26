import { createContext, useContext } from "react"
import { invoke } from "@tauri-apps/api/core"
import type { WorkspaceRunner } from "@/shared/runner"
import type { FileRoot } from "@/features/Sessions"
import type { WorkspaceAccess } from "@/shared/hosts"
export const localWorkspaceAccess: WorkspaceAccess = { invoke, remote: () => false, preview: async url => url, label: () => "Local" }
export const WorkspaceAccessContext = createContext<WorkspaceAccess>(localWorkspaceAccess)
export const useWorkspaceAccess = () => useContext(WorkspaceAccessContext)

export async function terminalFolderKey(folder: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(folder))
  return [...new Uint8Array(hash, 0, 12)].map(byte => byte.toString(16).padStart(2, "0")).join("")
}

export function localFolderAccess(base: WorkspaceAccess, project: string, folder: string): WorkspaceAccess {
  const suffix = terminalFolderKey(folder)
  return {
    ...base, id: `local-checkout:${folder}`, label: () => "This computer",
    invoke: async (command, args) => (command === "project_git_action" ? base.invoke : invoke)(command, {
      ...args,
      ...(args.directory === project && { directory: folder }),
      ...(!args.pinned && typeof args.sessionId === "string" && command.startsWith("terminal_") && { sessionId: `${args.sessionId}-${await suffix}` }),
    }),
  }
}

export function checkoutAccess(runner: WorkspaceRunner | undefined, root: FileRoot, projectDirectory: string, projectId?: string) {
  if (root.computerId === "local" && !runner?.workspaceFor) return localWorkspaceAccess
  return runner?.workspaceFor?.("", undefined, undefined, { id: root.computerId, name: root.computerId,
    directory: root.directory, projectDirectory, projectId, projectFolder: root.directory,
    kind: root.computerId === "local" ? "local" : "device", available: true })
}
