import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { Stack, useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useMemo, useState } from "react"
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native"
import { KeyboardAvoidingView } from "react-native-keyboard-controller"
import { Composer, useAttachments, useChatControls } from "@/chat"
import { newChatDraft, useDraft } from "@/chat/drafts"
import { formatPlainTitle } from "@/chat/prompt-text"
import { hub, useInbox } from "@/hub"
import { BottomSheet } from "@/ui/bottom-sheet"
import { FloatingBar } from "@/ui/floating-bar"
import { Icon } from "@/ui/icon"
import { SheetRow } from "@/ui/sheet-row"
import { useTheme } from "@/ui/theme"

/** Starts a chat, or a side chat when opened with a `parent`. */
export default function NewChat() {
  const router = useRouter()
  const theme = useTheme()
  const { computer, project, parent: parentId } = useLocalSearchParams<{ computer?: string; project?: string; parent?: string }>()
  const draftKey = parentId ? `side:${parentId}` : newChatDraft
  const [draft, setDraft] = useDraft(draftKey)
  const attachments = useAttachments(draftKey)
  const { projects, computers, chats, models, defaultModel } = useInbox()
  const parent = useMemo(() => parentId ? chats.find(item => item.id === parentId) : undefined, [chats, parentId])
  const [projectId, setProjectId] = useState(project ?? projects[0]?.id)
  const [projectPickerOpen, setProjectPickerOpen] = useState(false)

  const selectedProject = useMemo(
    () => projects.find(item => item.id === (parent?.projectId ?? projectId)) ?? (parentId ? undefined : projects[0]),
    [parent?.projectId, parentId, projectId, projects],
  )
  useEffect(() => {
    if (!parentId && selectedProject && selectedProject.id !== projectId) setProjectId(selectedProject.id)
  }, [parentId, projectId, selectedProject])

  const controls = useChatControls({
    project: selectedProject,
    chat: parent,
    newChat: true,
    computers,
    models,
    defaultModel,
    initialComputerId: computer,
  })

  const canSend = Boolean(selectedProject?.id && controls.computer?.available && (!parentId || parent))

  return (
    <View style={styles.root}>
      <Stack.Screen.Title>{parentId ? "New side chat" : "New chat"}</Stack.Screen.Title>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>

      <KeyboardAvoidingView behavior="padding" style={styles.intro}>
        <Text accessibilityRole="header" style={[styles.heading, { color: theme.foreground }]}>
          {parentId ? "Ask on the side" : "What should we build?"}
        </Text>
        {parentId ? (
          <Text numberOfLines={2} style={[styles.project, styles.parent, { color: theme.muted }]}>
            {parent ? formatPlainTitle(parent.title, computers, chats, models) : "The parent chat is no longer available."}
          </Text>
        ) : selectedProject && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Project: ${selectedProject.name}`}
            onPress={() => { Keyboard.dismiss(); setProjectPickerOpen(true) }}
            style={({ pressed }) => [styles.projectButton, pressed && styles.pressed]}
          >
            <Text numberOfLines={1} style={[styles.project, { color: theme.muted }]}>{selectedProject.name}</Text>
            <Icon icon={ArrowDown01Icon} size={16} color="muted" />
          </Pressable>
        )}
      </KeyboardAvoidingView>

      <FloatingBar>
        <Composer
          autoFocus
          placeholder={parentId ? "Ask a side question" : "Plan, ask, build"}
          value={draft}
          onChangeText={setDraft}
          projectId={selectedProject?.id}
          controls={controls}
          attachments={attachments}
          disabled={!canSend}
          onSend={(prompt, files) => {
            if (!selectedProject?.id || !controls.computer?.id) return
            const { computerId: _ignored, ...settings } = controls.turnSettings
            const target = { computerId: controls.computer.id, prompt, attachments: files, ...settings }
            router.replace(`/chat/${parentId
              ? hub.startSideChat({ parentId, ...target })
              : hub.startChat({ projectId: selectedProject.id, ...target })}`)
          }}
        />
      </FloatingBar>

      <BottomSheet visible={projectPickerOpen} title="Project" onClose={() => setProjectPickerOpen(false)}>
        {projects.map(item => (
          <SheetRow
            key={item.id}
            title={item.name}
            selected={item.id === selectedProject?.id}
            onPress={() => { setProjectId(item.id); setProjectPickerOpen(false) }}
          />
        ))}
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  // Centred in the space the composer and keyboard leave free.
  intro: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 32, marginBottom: 100 },
  heading: { fontSize: 25, lineHeight: 33, fontWeight: "600", textAlign: "center" },
  projectButton: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingHorizontal: 12 },
  project: { fontSize: 16, lineHeight: 22, flexShrink: 1 },
  parent: { textAlign: "center" },
  pressed: { opacity: 0.6 },
})
