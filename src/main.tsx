import { createMemoryHistory, createRootRouteWithContext, createRouter, RouterProvider } from "@tanstack/react-router"
import { createRoot } from "react-dom/client"
import { ToastHost } from "./components/ToastHost"
import { HubWorkspace } from "./features/Hub/HubWorkspace"
import { PreferencesProvider } from "./shared/PreferencesProvider"
import { ChatNoticesProvider } from "./shared/ChatNotices"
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
  <PreferencesProvider><ChatNoticesProvider><RouterProvider router={createDesktopRouter()} /></ChatNoticesProvider><ToastHost /></PreferencesProvider>,
)
