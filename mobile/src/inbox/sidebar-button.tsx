import { Stack } from "expo-router"
import { setSidebar } from "@/ui/panes"
import { sidebarLeft } from "@/ui/toolbar-icons"

/** Brings the sidebar back. While it shows, its own header holds the button that hides it. */
export function SidebarButton() {
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button icon={sidebarLeft} accessibilityLabel="Show sidebar" onPress={() => setSidebar(true)} />
    </Stack.Toolbar>
  )
}
