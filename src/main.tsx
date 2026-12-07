import { createRoot } from "react-dom/client"
import { ToastHost } from "./components/ToastHost"
import { HubWorkspace } from "./features/Hub/HubWorkspace"
import { PreferencesProvider } from "./shared/PreferencesProvider"
import { ChatNoticesProvider } from "./shared/ChatNotices"
import "./styles/app.css"

createRoot(document.getElementById("root")!).render(
  <PreferencesProvider><ChatNoticesProvider><HubWorkspace /></ChatNoticesProvider><ToastHost /></PreferencesProvider>,
)
