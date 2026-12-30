import type { ApprovalAnswer } from "@helios/shared/runtime"
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router"
import { useHeaderHeight } from "expo-router/react-navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import { Composer, Transcript } from "@/chat"
import type { ComposerInputRef } from "@/chat/composer"
import { addToDraft, newChatDraft, useDraft } from "@/chat/drafts"
import { hub, useChat, useConnection } from "@/hub"
import { confirmDelete } from "@/inbox/confirm-delete"
import { errorMessage } from "@/pairing/pair-link"
import { FloatingBar } from "@/ui/floating-bar"
import { useTheme } from "@/ui/theme"

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const theme = useTheme()
  const headerHeight = useHeaderHeight()
  const detail = useChat(id)
  const connection = useConnection()
  const live = connection.state === "live"
  const focused = useIsFocused()
  const [draft, setDraft] = useDraft(id)
  const inputRef = useRef<ComposerInputRef>(null)

  const [stopping, setStopping] = useState(false)
  const [stopError, setStopError] = useState<string | undefined>()
  const stoppingRef = useRef(false)

  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | undefined>()
  const deletingRef = useRef(false)

  const unread = detail?.chat.status === "review"
  const working = detail?.chat.status === "working"
  const projectId = detail?.chat.projectId
  const computerId = detail?.chat.computerId

  useEffect(() => {
    if (focused && unread) hub.markRead(id)
  }, [focused, unread, id])

  useEffect(() => {
    setStopping(false)
    setStopError(undefined)
    stoppingRef.current = false
    setDeleting(false)
    setDeleteError(undefined)
    deletingRef.current = false
  }, [id])

  useEffect(() => {
    if (!working) {
      setStopping(false)
      setStopError(undefined)
      stoppingRef.current = false
    }
  }, [working])

  const handleStop = useCallback(() => {
    if (!live || !working || stoppingRef.current) return
    stoppingRef.current = true
    setStopping(true)
    setStopError(undefined)
    void hub.stop(id).catch(err => {
      setStopError(errorMessage(err, "Couldn’t stop response."))
    }).finally(() => {
      stoppingRef.current = false
      setStopping(false)
    })
  }, [id, live, working])

  const handleDelete = useCallback(() => {
    if (!detail || !live || deletingRef.current) return
    confirmDelete(detail.chat, () => {
      if (deletingRef.current) return
      deletingRef.current = true
      setDeleting(true)
      setDeleteError(undefined)
      void hub.deleteChat(id).then(() => {
        router.back()
      }).catch(err => {
        setDeleteError(errorMessage(err, "Couldn’t delete chat."))
      }).finally(() => {
        deletingRef.current = false
        setDeleting(false)
      })
    })
  }, [detail, id, live, router])

  const handleAnswer = useCallback((answer: ApprovalAnswer) => hub.answer(id, answer), [id])
  const handleLoadEarlier = useCallback(() => hub.loadEarlier(id), [id])
  const handleRetryOutbox = useCallback((messageId: string) => hub.retryMessage(id, messageId), [id])
  const handleEditOutbox = useCallback((messageId: string) => {
    const withdrawn = hub.withdrawMessage(id, messageId)
    if (!withdrawn) return
    if (withdrawn.newChat) {
      addToDraft(newChatDraft, withdrawn.prompt)
      router.replace({ pathname: "/new", params: { project: projectId, computer: computerId } })
      return
    }
    addToDraft(id, withdrawn.prompt)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [computerId, id, projectId, router])

  const handleSend = useCallback((prompt: string) => {
    setStopError(undefined)
    hub.send(id, prompt)
  }, [id])

  if (!detail) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24 }}>
        <Text style={{ color: theme.muted, fontSize: 16, textAlign: "center" }}>This chat is no longer available.</Text>
        <Stack.Screen.Title>Chat</Stack.Screen.Title>
      </View>
    )
  }

  const { chat } = detail
  const completed = chat.status === "completed"
  const noticeTop = process.env.EXPO_OS === "ios" ? headerHeight + 4 : 8

  return (
    <>
      <Transcript
        detail={detail}
        live={live}
        onAnswer={handleAnswer}
        onLoadEarlier={handleLoadEarlier}
        onRetryOutbox={handleRetryOutbox}
        onEditOutbox={handleEditOutbox}
      />
      {(deleting || deleteError) && (
        <View pointerEvents="box-none" style={[styles.headerNoticeWrap, { top: noticeTop }]}>
          <Pressable
            disabled={deleting}
            onPress={() => setDeleteError(undefined)}
            accessibilityRole={deleteError ? "alert" : "text"}
            accessibilityLabel={deleting ? "Deleting chat" : `${deleteError}. Tap to dismiss`}
            style={[styles.headerNotice, { backgroundColor: theme.card, borderColor: theme.border }]}
          >
            {deleting ? (
              <>
                <ActivityIndicator size="small" color={theme.muted} style={styles.noticeSpinner} />
                <Text style={[styles.noticeText, { color: theme.muted }]}>Deleting…</Text>
              </>
            ) : (
              <Text style={[styles.noticeText, { color: theme.destructive }]}>{deleteError}</Text>
            )}
          </Pressable>
        </View>
      )}
      <Stack.Screen.Title>{chat.title}</Stack.Screen.Title>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" title="Chat actions">
          <Stack.Toolbar.MenuAction icon={chat.pinned ? "pin.slash" : "pin"} disabled={deleting} onPress={() => hub.setPinned(id, !chat.pinned)}>
            {chat.pinned ? "Unpin" : "Pin"}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon={completed ? "arrow.uturn.backward" : "checkmark"} disabled={working || deleting} onPress={() => hub.setCompleted(id, !completed)}>
            {completed ? "Reopen" : "Mark completed"}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="trash" destructive disabled={!live || deleting} onPress={handleDelete}>
            Delete
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <FloatingBar>
        <Composer
          placeholder="Follow up"
          value={draft}
          onChangeText={setDraft}
          inputRef={inputRef}
          onSend={handleSend}
          onStop={working ? handleStop : undefined}
          stopDisabled={!live}
          stopping={stopping}
          error={stopError}
        />
      </FloatingBar>
    </>
  )
}

const styles = StyleSheet.create({
  headerNoticeWrap: {
    position: "absolute",
    left: 16,
    right: 16,
    alignItems: "center",
  },
  headerNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeSpinner: { transform: [{ scale: 0.78 }] },
  noticeText: { fontSize: 13.5, lineHeight: 19, flexShrink: 1 },
})
