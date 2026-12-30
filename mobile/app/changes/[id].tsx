import { Stack, useLocalSearchParams } from "expo-router"
import { DiffScreen } from "@/changes/diff-screen"

export default function Changes() {
  const { id, file } = useLocalSearchParams<{ id: string; file?: string }>()
  return (
    <>
      <Stack.Screen.Title>Changes</Stack.Screen.Title>
      <DiffScreen chatId={id} initialFile={file} />
    </>
  )
}
