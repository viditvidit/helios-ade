import { Stack } from "expo-router"
import { LiveActivityExamples } from "@/live-activity"

export default function LiveActivities() {
  return (
    <>
      <Stack.Screen.Title>Live Activities</Stack.Screen.Title>
      <LiveActivityExamples />
    </>
  )
}
