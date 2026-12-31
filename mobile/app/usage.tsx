import { Stack } from "expo-router"
import { UsageScreen } from "@/usage"

export default function Usage() {
  return (
    <>
      <Stack.Screen.Title>Usage</Stack.Screen.Title>
      <UsageScreen />
    </>
  )
}
