import { Stack } from "expo-router"
import { SettingsScreen } from "@/settings/settings-screen"

export default function Settings() {
  return (
    <>
      <Stack.Screen.Title>Settings</Stack.Screen.Title>
      <SettingsScreen />
    </>
  )
}
