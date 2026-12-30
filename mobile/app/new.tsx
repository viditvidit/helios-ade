import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { View } from "react-native"
import { Composer } from "@/chat"
import { newChatDraft, useDraft } from "@/chat/drafts"
import { hub, useInbox } from "@/hub"
import { ComputerTabs } from "@/inbox/computer-tabs"
import { FloatingBar } from "@/ui/floating-bar"
import { PillTabs } from "@/ui/pill-tabs"

export default function NewChat() {
  const router = useRouter()
  const { computer, project } = useLocalSearchParams<{ computer?: string; project?: string }>()
  const [draft, setDraft] = useDraft(newChatDraft)
  const { projects, computers } = useInbox()
  const [projectId, setProjectId] = useState(project ?? projects[0]?.id)
  const selectedProject = useMemo(() => projects.find(item => item.id === projectId) ?? projects[0], [projectId, projects])
  const projectComputers = useMemo(() => {
    if (!selectedProject?.computerIds.length) return computers
    const allowed = new Set(selectedProject.computerIds)
    const filtered = computers.filter(item => allowed.has(item.id))
    return filtered.length ? filtered : computers
  }, [computers, selectedProject])

  const [computerId, setComputerId] = useState(
    (projectComputers.find(item => item.id === computer && item.available) ?? projectComputers.find(item => item.available))?.id,
  )

  useEffect(() => {
    if (selectedProject && selectedProject.id !== projectId) setProjectId(selectedProject.id)
  }, [projectId, selectedProject])

  useEffect(() => {
    const valid = projectComputers.some(item => item.id === computerId && item.available)
    if (!valid) {
      const next = (projectComputers.find(item => item.id === computer && item.available) ?? projectComputers.find(item => item.available))?.id
      setComputerId(next)
    }
  }, [computer, computerId, projectComputers])

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen.Title>New chat</Stack.Screen.Title>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <FloatingBar above={
        <View style={{ gap: 4, paddingBottom: 12 }}>
          <PillTabs label="Project" items={projects} selected={projectId} onSelect={setProjectId} />
          <ComputerTabs label="Computer" computers={projectComputers} selected={computerId} onSelect={setComputerId} requireAvailable />
        </View>
      }>
        <Composer
          autoFocus
          placeholder="Plan, ask, build"
          value={draft}
          onChangeText={setDraft}
          disabled={!projectId || !computerId}
          onSend={prompt => {
            if (!projectId || !computerId) return
            router.replace(`/chat/${hub.startChat({ projectId, computerId, prompt })}`)
          }}
        />
      </FloatingBar>
    </View>
  )
}
