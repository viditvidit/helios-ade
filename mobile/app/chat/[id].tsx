import { participantDisplayLabel, type ApprovalAnswer } from "@helios/shared/runtime"
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router"
import { useHeaderHeight, useNavigationState } from "expo-router/react-navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native"
import {
  Composer,
  DeviceOfflineBanner,
  DeviceOfflineSheet,
  Transcript,
  useAttachments,
  useChatControls,
} from "@/chat"
import type { ComposerInputRef } from "@/chat/composer"
import { addToDraft, newChatDraft, useDraft } from "@/chat/drafts"
import { formatPlainTitle } from "@/chat/prompt-text"
import { hub, useChat, useConnection, useInbox, type Delegation, type DraftAttachment } from "@/hub"
import { confirmDelete } from "@/inbox/confirm-delete"
import { errorMessage } from "@/pairing/pair-link"
import { SidebarButton } from "@/inbox/sidebar-button"
import { sidebarRight } from "@/ui/toolbar-icons"
import { FloatingBar } from "@/ui/floating-bar"
import { setSidebar, usePanes } from "@/ui/panes"
import { useTheme } from "@/ui/theme"
import { SwipePanel, useEdgeSwipe, Workbench } from "@/workbench"

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const router = useRouter()
  const depth = useNavigationState(state => state.index)
  const theme = useTheme()
  const headerHeight = useHeaderHeight()
  const detail = useChat(id)
  const inbox = useInbox()
  const connection = useConnection()
  const live = connection.state === "live"
  const focused = useIsFocused()
  const [draft, setDraft] = useDraft(id)
  const inputRef = useRef<ComposerInputRef>(null)

  const attachments = useAttachments(id)
  const { restore: restoreAttachments } = attachments
  // Editing the first message of a chat the hub never created returns it to the draft it came from.
  const parentId = detail?.parentId
  const originDraft = parentId ? `side:${parentId}` : newChatDraft
  const { restore: restoreOrigin } = useAttachments(originDraft)
  const { wide, sidebar, split, splitNeedsSidebar, detailWidth } = usePanes()
  const [workbenchOpen, setWorkbenchOpen] = useState(false)
  // Beside the chat, the workbench leaves the header to the chat.
  const covered = workbenchOpen && !split
  const showWorkbench = useCallback((open: boolean) => {
    if (open && splitNeedsSidebar) setSidebar(false)
    setWorkbenchOpen(open)
  }, [splitNeedsSidebar])
  const openWorkbench = useCallback(() => showWorkbench(true), [showWorkbench])
  useEdgeSwipe(focused, openWorkbench)
  const [offlineOpen, setOfflineOpen] = useState(false)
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
  const project = useMemo(() => inbox.projects.find(item => item.id === projectId), [inbox.projects, projectId])
  const computer = useMemo(() => inbox.computers.find(item => item.id === computerId), [inbox.computers, computerId])
  const alternateComputer = useMemo(
    () => inbox.computers.find(item => item.id !== computerId && item.available),
    [inbox.computers, computerId],
  )

  const controls = useChatControls({
    project,
    chat: detail?.chat,
    computers: inbox.computers,
    models: inbox.models,
    defaultModel: inbox.defaultModel,
  })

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
    setWorkbenchOpen(false)
  }, [id])

  useEffect(() => {
    if (!working) {
      setStopping(false)
      setStopError(undefined)
      stoppingRef.current = false
    }
  }, [working])

  // A finished response has used some of its account's allowance.
  const usedAccount = working ? detail?.chat.modelId?.split("/", 1)[0] : undefined
  useEffect(() => {
    if (usedAccount) return () => hub.refreshUsage(usedAccount)
  }, [usedAccount])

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
      if (withdrawn.prompt) addToDraft(originDraft, withdrawn.prompt)
      if (withdrawn.attachments?.length) restoreOrigin(withdrawn.attachments)
      router.replace({ pathname: "/new", params: parentId ? { parent: parentId } : { project: projectId, computer: computerId } })
      return
    }
    if (withdrawn.prompt) addToDraft(id, withdrawn.prompt)
    if (withdrawn.attachments?.length) restoreAttachments(withdrawn.attachments)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [computerId, id, originDraft, parentId, projectId, restoreAttachments, restoreOrigin, router])

  const handleSend = useCallback((prompt: string, files?: DraftAttachment[]) => {
    setStopError(undefined)
    const settings = Object.keys(controls.turnSettings).length ? controls.turnSettings : undefined
    hub.send(id, prompt, settings, files)
  }, [controls.turnSettings, id])

  const handleOpenChanges = useCallback((file?: string) => {
    router.push({ pathname: "/changes/[id]", params: file ? { id, file } : { id } })
  }, [id, router])

  const handleOpenDelegation = useCallback((delegation: Delegation) => {
    hub.openDelegation(id, delegation)
    router.push(`/chat/${delegation.childChatId}`)
  }, [id, router])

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
  // Pin, completion and delete belong to the parent chat.
  const sideChat = Boolean(parentId)
  // A delegated task takes messages once its own first turn exists.
  const unstarted = Boolean(chat.delegated && detail.turns?.length === 0)
  const title = formatPlainTitle(chat.title, inbox.computers, inbox.chats, inbox.models)
  const agentName = participantDisplayLabel(controls.model?.providerKind === "acp" ? controls.model.provider : undefined, controls.model?.providerKind ?? chat.providerKind ?? "codex")
  // The list is already on screen, so there is nothing to go back to.
  const firstBesideList = sidebar && depth <= 1
  const noticeTop = process.env.EXPO_OS === "ios" ? headerHeight + 4 : 8

  return (
    <>
      <SwipePanel
        open={workbenchOpen}
        split={split}
        width={detailWidth}
        onOpenChange={showWorkbench}
        panel={<Workbench detail={detail} open={workbenchOpen} onOpenChanges={() => handleOpenChanges()} onOpenDelegation={handleOpenDelegation} />}
      >
        <Transcript
          detail={detail}
          live={live}
          onAnswer={handleAnswer}
          onSend={handleSend}
          onOpenChanges={handleOpenChanges}
          onOpenDelegation={handleOpenDelegation}
          onLoadEarlier={handleLoadEarlier}
          onRetryOutbox={handleRetryOutbox}
          onEditOutbox={handleEditOutbox}
        />
        {computer && !computer.available && !deleting && !deleteError && (
          <View pointerEvents="box-none" style={[styles.headerNoticeWrap, { top: noticeTop }]}>
            <DeviceOfflineBanner computer={computer} onPress={() => setOfflineOpen(true)} />
          </View>
        )}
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
        {!unstarted && <FloatingBar>
          <Composer
            key={id}
            placeholder={working ? "Follow up" : `Message ${agentName}`}
            value={draft}
            onChangeText={setDraft}
            inputRef={inputRef}
            projectId={projectId}
            chatId={id}
            controls={controls}
            attachments={attachments}
            onOpenChanges={handleOpenChanges}
            onSideChat={sideChat ? undefined : () => router.push({ pathname: "/new", params: { parent: id } })}
            onSend={handleSend}
            onStop={working ? handleStop : undefined}
            stopDisabled={!live}
            stopping={stopping}
            error={stopError}
          />
        </FloatingBar>}
      </SwipePanel>
      <Stack.Screen options={{ title, gestureEnabled: !covered, headerBackVisible: !covered && !firstBesideList }} />
      <Stack.Screen.Title asChild>
        <ChatTitle
          title={covered ? "Workbench" : title}
          subtitle={covered ? title : [project?.name ?? chat.folder, computer?.name].filter(Boolean).join(" · ")}
          width={detailWidth - (wide ? 230 : 150)}
          onPress={() => showWorkbench(!workbenchOpen)}
        />
      </Stack.Screen.Title>
      {wide && !covered && !sidebar && <SidebarButton />}
      {covered && (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button icon="chevron.left" accessibilityLabel="Back to chat" onPress={() => setWorkbenchOpen(false)} />
        </Stack.Toolbar>
      )}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button hidden={!wide} icon={sidebarRight} accessibilityLabel={workbenchOpen ? "Hide workbench" : "Show workbench"} onPress={() => showWorkbench(!workbenchOpen)} />
        <Stack.Toolbar.Menu icon="ellipsis" title="Chat actions">
          <Stack.Toolbar.Menu inline>
            <Stack.Toolbar.MenuAction icon={sidebarRight} onPress={() => showWorkbench(true)}>
              Workbench
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction icon="doc.text.magnifyingglass" onPress={() => handleOpenChanges()}>
              Review changes
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.MenuAction hidden={sideChat} icon={chat.pinned ? "pin.slash" : "pin"} disabled={deleting} onPress={() => hub.setPinned(id, !chat.pinned)}>
            {chat.pinned ? "Unpin" : "Pin"}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction hidden={sideChat} icon={completed ? "arrow.uturn.backward" : "checkmark"} disabled={working || deleting} onPress={() => hub.setCompleted(id, !completed)}>
            {completed ? "Reopen" : "Mark completed"}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction hidden={sideChat} icon="trash" destructive disabled={!live || deleting} onPress={handleDelete}>
            Delete
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      {computer && !computer.available && (
        <DeviceOfflineSheet
          visible={offlineOpen}
          onClose={() => setOfflineOpen(false)}
          computer={computer}
          onRetry={() => {
            hub.retryConnection()
            void hub.refresh().catch(() => {})
          }}
          onStartOnAnotherComputer={alternateComputer
            ? () => router.push({ pathname: "/new", params: { project: projectId, computer: alternateComputer.id } })
            : undefined}
        />
      )}
    </>
  )
}

/** The header names where the chat runs. Tapping it opens the workbench, as a left swipe does. */
function ChatTitle({ title, subtitle, width, onPress }: { title: string; subtitle: string; width: number; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${subtitle}`} accessibilityHint="Switches between the chat and its workbench" onPress={onPress} style={[styles.title, { maxWidth: width }]}>
      <Text numberOfLines={1} style={[styles.titleText, { color: theme.foreground }]}>{title}</Text>
      <Text numberOfLines={1} style={[styles.subtitleText, { color: theme.muted }]}>{subtitle}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  title: { alignItems: "center" },
  titleText: { fontSize: 16, lineHeight: 21, fontWeight: "600" },
  subtitleText: { fontSize: 12.5, lineHeight: 17 },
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
