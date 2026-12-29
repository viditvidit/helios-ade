import { createContext, useContext, useEffect, useRef, useState } from "react"
import type { FileRoot, TurnReview } from "@/features/Sessions"
import type { ProjectScript } from "@/features/Run"
import { ProjectRoots } from "@/features/Workbench"
import type { CustomProjectScript, SavedTurn } from "@/shared/hub"
import type { WorkspaceRunner } from "@/shared/runner"
import { PreviewLinkRun } from "@/shared/previewLinks"

export const ReplyWorkspace = createContext<{
  projectId: string
  roots: FileRoot[]
  custom?: CustomProjectScript[]
  run: (root: FileRoot, script: ProjectScript) => void
} | undefined>(undefined)

export const ReplyChat = createContext<{
  threadId: string
  projectId?: string
  runner?: WorkspaceRunner
  scriptsAllowed: boolean
} | undefined>(undefined)

export const ReplyReview = createContext<{
  segments: SavedTurn[]
  open: (review: TurnReview) => void
} | undefined>(undefined)

export function useReplyTarget() {
  const runId = useContext(PreviewLinkRun)
  const chat = useContext(ReplyChat)
  const workspace = useContext(ReplyWorkspace)
  const project = useContext(ProjectRoots)
  // Never substitute the selected checkout when the originating run is missing.
  const root = runId && chat ? chat.runner?.previewRunRoot?.(chat.threadId, runId) : undefined
  const projectId = chat?.projectId ?? workspace?.projectId
  const offline = root && project?.offline(root)
  const github = root && !offline && projectId && chat?.runner?.readGitHub ? {
    read: chat.runner.readGitHub,
    route: { projectId, threadId: chat.threadId, hostId: root.computerId, directory: root.directory },
  } : undefined
  return { runId, chat, workspace, project, projectId, root, offline, github }
}

/** Whether a component is on screen, and whether it ever was. Reads start once seen and stay, so scrolling past never swaps the text back. */
export function useVisibleReply() {
  const ref = useRef<HTMLDivElement>(null)
  const [state, setState] = useState({ visible: false, seen: false })
  useEffect(() => {
    if (!ref.current) return
    const observer = new IntersectionObserver(([entry]) => setState(current => ({ visible: entry.isIntersecting, seen: current.seen || entry.isIntersecting })))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return { ref, ...state }
}
