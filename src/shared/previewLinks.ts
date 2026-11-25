import { createContext } from "react"
import type { PreviewRoute } from "./previewPorts"

export type OpenPreview = (route: PreviewRoute) => void
export const PreviewLinks = createContext<OpenPreview | undefined>(undefined)
export const ChatPreviewLinks = createContext<((url: string, runId?: string) => void) | undefined>(undefined)
export const PreviewLinkRun = createContext<string | undefined>(undefined)
