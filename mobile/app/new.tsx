import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Composer } from "@/chat"
import { hub, useInbox } from "@/hub"
import { ComputerTabs } from "@/inbox/computer-tabs"
import { FloatingBar } from "@/ui/floating-bar"
import { PillTabs } from "@/ui/pill-tabs"

export default function NewChat() {
  const router = useRouter()
  const { computer } = useLocalSearchParams<{ computer?: string }>()
  const { projects, computers } = useInbox()
  const [projectId, setProjectId] = useState(projects[0]?.id)
  const [computerId, setComputerId] = useState((computers.find(item => item.id === computer && item.available) ?? computers.find(item => item.available))?.id)
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen.Title>New chat</Stack.Screen.Title>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <FloatingBar above={
        <View style={{ gap: 4, paddingBottom: 12 }}>
          <PillTabs label="Project" items={projects} selected={projectId} onSelect={setProjectId} />
          <ComputerTabs label="Computer" computers={computers} selected={computerId} onSelect={setComputerId} requireAvailable />
        </View>
      }>
        <Composer autoFocus placeholder="Plan, ask, build" onSend={prompt => {
          if (!projectId || !computerId) return
          router.replace(`/chat/${hub.startChat({ projectId, computerId, prompt })}`)
        }} />
      </FloatingBar>
    </View>
  )
}
