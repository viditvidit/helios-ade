import { Tick02Icon } from "@hugeicons/core-free-icons"
import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { Composer, ComposerPills, ModelPickerSheet, useChatControls } from "@/chat"
import { SheetModal } from "@/chat/composer-controls"
import { newChatDraft, useDraft } from "@/chat/drafts"
import { hub, useInbox } from "@/hub"
import { FloatingBar } from "@/ui/floating-bar"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"

export default function NewChat() {
  const router = useRouter()
  const theme = useTheme()
  const { computer, project } = useLocalSearchParams<{ computer?: string; project?: string }>()
  const [draft, setDraft] = useDraft(newChatDraft)
  const { projects, computers, models, defaultModel } = useInbox()
  const [projectId, setProjectId] = useState(project ?? projects[0]?.id)
  const [projectPickerOpen, setProjectPickerOpen] = useState(false)
  const [modelPickerOpen, setModelPickerOpen] = useState(false)

  const selectedProject = useMemo(() => projects.find(item => item.id === projectId) ?? projects[0], [projectId, projects])
  useEffect(() => {
    if (selectedProject && selectedProject.id !== projectId) setProjectId(selectedProject.id)
  }, [projectId, selectedProject])

  const controls = useChatControls({
    project: selectedProject,
    computers,
    models,
    defaultModel,
    initialComputerId: computer,
  })

  const canSend = Boolean(selectedProject?.id && controls.computer?.id && controls.computer.available)

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen.Title>New chat</Stack.Screen.Title>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <FloatingBar above={
        <ComposerPills
          controls={controls}
          projectLabel={selectedProject?.name}
          onPressProject={projects.length > 0 ? () => setProjectPickerOpen(true) : undefined}
        />
      }>
        <Composer
          autoFocus
          placeholder="Plan, ask, build"
          value={draft}
          onChangeText={setDraft}
          projectId={selectedProject?.id}
          model={controls.model}
          onPressModel={() => setModelPickerOpen(true)}
          disabled={!canSend}
          onSend={prompt => {
            if (!selectedProject?.id || !controls.computer?.id) return
            const { computerId: _ignored, ...rest } = controls.turnSettings
            router.replace(`/chat/${hub.startChat({
              projectId: selectedProject.id,
              computerId: controls.computer.id,
              prompt,
              ...rest,
            })}`)
          }}
        />
      </FloatingBar>

      <SheetModal visible={projectPickerOpen} title="Project" onClose={() => setProjectPickerOpen(false)}>
        {projects.map(item => {
          const selected = item.id === selectedProject?.id
          return (
            <Pressable
              key={item.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => { setProjectId(item.id); setProjectPickerOpen(false) }}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.secondary }]}
            >
              <Text style={[styles.rowTitle, { color: theme.foreground }]}>{item.name}</Text>
              {selected && <Icon icon={Tick02Icon} size={18} color="foreground" />}
            </Pressable>
          )
        })}
      </SheetModal>

      <ModelPickerSheet
        visible={modelPickerOpen}
        onClose={() => setModelPickerOpen(false)}
        models={controls.models}
        selectedId={controls.model?.id}
        effort={controls.reasoningEffort}
        onSelectModel={controls.selectModel}
        onSelectEffort={controls.selectEffort}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  rowTitle: { fontSize: 15, lineHeight: 20, fontWeight: "500" },
})
