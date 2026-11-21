import { createContext, useContext } from "react"
import { invoke } from "@tauri-apps/api/core"
import type { WorkspaceAccess } from "@/shared/hosts"
const local: WorkspaceAccess = { invoke, remote: () => false, preview: async url => url, label: () => "Local" }
export const WorkspaceAccessContext = createContext<WorkspaceAccess>(local)
export const useWorkspaceAccess = () => useContext(WorkspaceAccessContext)
