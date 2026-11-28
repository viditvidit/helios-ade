import { createContext } from "react"
import type { GitHubRef } from "./github"

/** Opens a GitHub reference in the workbench, read through the given checkout and chat. */
export type OpenGitHub = (ref: GitHubRef, root: { computerId: string; directory: string }, threadId: string) => void
export const GitHubLinks = createContext<OpenGitHub | undefined>(undefined)
/** A transcript's GitHub links, resolved against the recorded checkout of the response that wrote them. */
export const ChatGitHubLinks = createContext<((ref: GitHubRef, runId?: string) => void) | undefined>(undefined)
