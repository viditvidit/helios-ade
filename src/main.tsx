import { createMemoryHistory, createRootRouteWithContext, createRouter, RouterProvider } from "@tanstack/react-router"
import { createRoot } from "react-dom/client"
import { HubWorkspace } from "./features/Hub/HubWorkspace"
import { ToastProvider } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { PreferencesProvider } from "./shared/PreferencesProvider"
import type { WorkspaceRunner } from "./shared/runner"
import "./styles/app.css"

const root = createRootRouteWithContext<{ runner?: WorkspaceRunner }>()({
  component: DesktopRoute,
})

function DesktopRoute() {
  const { runner } = root.useRouteContext()
  return <HubWorkspace runner={runner} />
}

export function createDesktopRouter(runner?: WorkspaceRunner) {
  return createRouter({ routeTree: root, history: createMemoryHistory(), context: { runner } })
}

createRoot(document.getElementById("root")!).render(
  <PreferencesProvider><TooltipProvider><ToastProvider><RouterProvider router={createDesktopRouter()} /></ToastProvider></TooltipProvider></PreferencesProvider>,
)
