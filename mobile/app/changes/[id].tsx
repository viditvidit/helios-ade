import { Stack, useLocalSearchParams } from "expo-router"
import { DiffScreen } from "@/changes/diff-screen"
import { useTheme } from "@/ui/theme"

export default function Changes() {
  const { id, file } = useLocalSearchParams<{ id: string; file?: string }>()
  const theme = useTheme()
  return (
    <>
      {/* File headers stick to the top of the list, which a see-through bar would cover. */}
      <Stack.Screen options={{ headerTransparent: false, headerBlurEffect: undefined, headerStyle: { backgroundColor: theme.background } }} />
      <Stack.Screen.Title>Changes</Stack.Screen.Title>
      <DiffScreen chatId={id} initialFile={file} />
    </>
  )
}
