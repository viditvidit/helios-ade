import type { WorkspaceRunner } from "./runner"
import { showToast } from "./toasts"
import { createContext } from "react"
import type { PreviewRoute } from "./previewPorts"

export type OpenPreview = (route: PreviewRoute) => void
export const PreviewLinks = createContext<OpenPreview | undefined>(undefined)
export const ChatPreviewLinks = createContext<((url: string, runId?: string) => void) | undefined>(undefined)
export const PreviewLinkRun = createContext<string | undefined>(undefined)

// Reserve the tab during the click, before resolving a remote preview tunnel.
export async function openPreviewTab(url: string, route?: PreviewRoute, resolve?: (route: PreviewRoute) => Promise<string>) {
  const tab = window.open("about:blank", "_blank")
  if (!tab) throw new Error("Allow pop-ups for Helios to open a preview.")
  try {
    tab.opener = null
    if (route && route.computerId !== "local") {
      if (!resolve) throw new Error("Reconnect the original computer to open this preview.")
      url = await resolve(route)
    }
    const destination = new URL(url)
    if (!["http:", "https:"].includes(destination.protocol) || destination.origin === location.origin) {
      throw new Error("Choose a web address outside this Helios hub.")
    }
    tab.location.replace(destination.href)
  } catch (error) {
    tab.close()
    throw error
  }
}

export function openWebPreview(route: PreviewRoute, projectId?: string, runner?: WorkspaceRunner) {
  const resolve = runner?.resolvePreview
  void openPreviewTab(route.url, route, projectId && resolve ? target => resolve(projectId, target) : undefined)
    .catch(error => showToast({ tone: "warning", title: "Could not open preview", description: String(error) }))
}
