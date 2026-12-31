import { Stack, useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { ActivityIndicator, ScrollView, View } from "react-native"
import { Markdown } from "@/chat/markdown"
import { hub } from "@/hub"
import { errorMessage } from "@/pairing/pair-link"
import { SheetRow } from "@/ui/sheet-row"
import { useTheme } from "@/ui/theme"

export default function Scratchpad() {
  const theme = useTheme()
  const { id, chatId } = useLocalSearchParams<{ id: string; chatId: string }>()
  const [pad, setPad] = useState<{ name: string; content: string }>()
  const [error, setError] = useState<string>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let current = true
    setError(undefined)
    setPad(undefined)
    void hub.readScratchpad(chatId, id).then(value => {
      if (current) setPad(value)
    }, reason => {
      if (current) setError(errorMessage(reason, "Couldn’t load this scratchpad."))
    })
    return () => { current = false }
  }, [chatId, id, revision])

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingVertical: 18 }}>
      <Stack.Screen.Title>{pad?.name || "Scratchpad"}</Stack.Screen.Title>
      {!pad && !error && <ActivityIndicator color={theme.muted} />}
      {error && <SheetRow title="Try again" subtitle={error} subtitleColor="destructive" onPress={() => setRevision(value => value + 1)} />}
      {pad && (pad.content ? (
        <View style={{ paddingHorizontal: 20 }}>
          <Markdown text={pad.content} chatId={chatId} />
        </View>
      ) : <SheetRow title="This scratchpad is empty" />)}
    </ScrollView>
  )
}
