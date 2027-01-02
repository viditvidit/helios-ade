import { Stack, useLocalSearchParams } from "expo-router"
import { DiffScreen } from "@/changes/diff-screen"

export default function Changes() {
  const { id, turnId, file } = useLocalSearchParams<{ id: string; turnId?: string; file?: string }>()
  return (
    <>
      <Stack.Screen.Title>Changes</Stack.Screen.Title>
      <DiffScreen chatId={id} turnId={turnId} initialFile={file} />
    </>
  )
}
