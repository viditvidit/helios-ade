import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { useRouter } from "expo-router"
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native"
import { addToDraft } from "@/chat/drafts"
import { monoFont } from "@/chat/markdown"
import { hub, type ChangeFile, type ChatChanges } from "@/hub"
import { errorMessage } from "@/pairing/pair-link"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import type { DiffLine } from "./diff-parser"

// The highlighter and its grammars load with the first open file.
const DiffLines = lazy(() => import("./diff-lines").then(module => ({ default: module.DiffLines })))

type CommentTarget = { path: string; line?: number; preview: string; kind: DiffLine["kind"] }

export function DiffScreen({ chatId, initialFile }: { chatId: string; initialFile?: string }) {
  const theme = useTheme()
  const router = useRouter()
  const [data, setData] = useState<ChatChanges>()
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string>()
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [commentTarget, setCommentTarget] = useState<CommentTarget>()
  const requestRef = useRef(0)
  const initializedForRef = useRef<string | undefined>(undefined)

  const load = useCallback(async (isRefresh: boolean) => {
    const requestId = ++requestRef.current
    if (isRefresh) setRefreshing(true)
    else setLoading(true)
    setError(undefined)
    try {
      const next = await hub.chatChanges(chatId)
      if (requestId !== requestRef.current) return
      setData(next)
      if (initializedForRef.current !== `${chatId}:${initialFile ?? ""}`) {
        initializedForRef.current = `${chatId}:${initialFile ?? ""}`
        if (initialFile && next.files.some(file => file.path === initialFile)) {
          setExpanded(new Set([initialFile]))
        } else if (next.files.length === 1) {
          setExpanded(new Set([next.files[0].path]))
        } else {
          setExpanded(new Set())
        }
      }
    } catch (err) {
      if (requestId !== requestRef.current) return
      setError(errorMessage(err, "Couldn’t load changes."))
    } finally {
      if (requestId === requestRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [chatId, initialFile])

  useEffect(() => {
    setData(undefined)
    setExpanded(new Set())
    initializedForRef.current = undefined
    void load(false)
    return () => { requestRef.current++ }
  }, [chatId, load])

  const toggleFile = useCallback((path: string) => {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const handleSubmitComment = useCallback((target: CommentTarget, comment: string) => {
    const ref = target.line !== undefined ? `${target.path}:${target.line}` : target.path
    addToDraft(chatId, `Regarding \`${ref}\`:\n${comment}`)
    setCommentTarget(undefined)
    router.back()
  }, [chatId, router])

  const totals = useMemo(() => (data?.files ?? []).reduce(
    (sum, file) => ({ additions: sum.additions + (file.additions ?? 0), deletions: sum.deletions + (file.deletions ?? 0) }),
    { additions: 0, deletions: 0 },
  ), [data?.files])

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={() => { void load(true) }}
      tintColor={theme.muted}
    />
  )

  if (loading && !data) {
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.center}
        refreshControl={refreshControl}
      >
        <ActivityIndicator accessibilityLabel="Loading changes" color={theme.muted} />
      </ScrollView>
    )
  }

  if (error && !data) {
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.center}
        refreshControl={refreshControl}
      >
        <Text style={[styles.stateTitle, { color: theme.foreground }]}>Couldn’t load changes</Text>
        <Text style={[styles.stateText, { color: theme.muted }]}>{error}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry loading changes"
          onPress={() => { void load(false) }}
          style={({ pressed }) => [
            styles.retryButton,
            { backgroundColor: theme.secondary, borderColor: theme.border, opacity: pressed ? 0.65 : 1 },
          ]}
        >
          <Text style={[styles.retryLabel, { color: theme.foreground }]}>Retry</Text>
        </Pressable>
      </ScrollView>
    )
  }

  const files = data?.files ?? []
  const place = [data?.folder, data?.branch, data?.inWorktree ? "Worktree" : undefined].filter(Boolean).join(" · ")
  const notice = error ?? data?.error

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.scrollContent}
        // Each file's header follows the first block and is followed by its diff.
        stickyHeaderIndices={files.map((_, index) => index * 2 + 1)}
        refreshControl={refreshControl}
      >
        <View>
          <View style={styles.summary}>
            <View style={styles.summaryRow}>
              <Text style={[styles.summaryTitle, { color: theme.foreground }]}>{data?.source === "turn" ? "Last turn" : "Uncommitted"}</Text>
              <Counts {...totals} />
              <Text style={[styles.summaryText, styles.fileCount, { color: theme.muted }]}>{files.length} {files.length === 1 ? "file" : "files"}</Text>
            </View>
            <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.summaryText, { color: theme.muted }]}>{place}</Text>
          </View>
          {Boolean(notice) && (
            <View style={[styles.notice, { backgroundColor: theme.destructiveBackground }]}>
              <Text accessibilityRole="alert" style={[styles.noticeText, { color: theme.destructive }]}>{notice}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading changes"
                onPress={() => { void load(true) }}
                style={({ pressed }) => [styles.noticeRetry, { opacity: pressed ? 0.65 : 1 }]}
              >
                <Text style={[styles.noticeRetryText, { color: theme.destructive }]}>Retry</Text>
              </Pressable>
            </View>
          )}
          {files.length === 0 && <Text style={[styles.stateText, styles.empty, { color: theme.muted }]}>No changes</Text>}
        </View>
        {files.flatMap(file => {
          const open = expanded.has(file.path)
          return [
            <FileHeader key={file.path} file={file} open={open} onToggle={() => toggleFile(file.path)} />,
            <View key={`${file.path}:diff`}>
              {open && (file.patch ? (
                <Suspense fallback={<ActivityIndicator color={theme.muted} style={styles.loading} />}>
                  <DiffLines
                    path={file.path}
                    patch={file.patch}
                    truncated={file.truncated}
                    onPressLine={line => setCommentTarget({ path: file.path, line: line.number, preview: line.text, kind: line.kind })}
                  />
                </Suspense>
              ) : <Text style={[styles.noDiff, { color: theme.muted }]}>No text diff available.</Text>)}
            </View>,
          ]
        })}
      </ScrollView>

      <CommentModal
        target={commentTarget}
        onClose={() => setCommentTarget(undefined)}
        onSubmit={handleSubmitComment}
      />
    </>
  )
}

/** Matches a row of the desktop's Changes. It stays at the top while its diff scrolls. */
function FileHeader({ file, open, onToggle }: { file: ChangeFile; open: boolean; onToggle: () => void }) {
  const theme = useTheme()
  const slash = file.path.lastIndexOf("/")
  const note = file.status === "deleted" ? "Deleted" : file.status === "renamed" ? "Moved" : undefined
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={[file.path, note, `${file.additions ?? 0} additions, ${file.deletions ?? 0} deletions`].filter(Boolean).join(", ")}
      onPress={onToggle}
      style={({ pressed }) => [styles.fileHeader, { backgroundColor: pressed ? theme.secondary : theme.card, borderColor: theme.border }]}
    >
      <View style={open && styles.chevronOpen}><Icon icon={ArrowRight01Icon} size={14} color="muted" /></View>
      <FileTypeIcon path={file.path} size={16} />
      <View style={styles.filePath}>
        {slash > 0 && <Text numberOfLines={1} style={[styles.fileDir, { color: theme.muted }]}>{file.path.slice(0, slash)}</Text>}
        <Text numberOfLines={1} style={[styles.fileName, { color: theme.foreground }]}>{slash > 0 && <Text style={{ color: theme.muted }}>/</Text>}{file.path.slice(slash + 1)}</Text>
      </View>
      {note && <Text style={[styles.fileNote, { color: note === "Deleted" ? theme.deletions : theme.muted }]}>{note}</Text>}
      <Counts additions={file.additions} deletions={file.deletions} />
    </Pressable>
  )
}

function Counts({ additions, deletions }: { additions?: number; deletions?: number }) {
  const theme = useTheme()
  if (!additions && !deletions) return null
  return (
    <View style={styles.counts}>
      {Boolean(additions) && <Text style={[styles.countText, { color: theme.additions }]}>+{additions!.toLocaleString()}</Text>}
      {Boolean(deletions) && <Text style={[styles.countText, { color: theme.deletions }]}>−{deletions!.toLocaleString()}</Text>}
    </View>
  )
}

function CommentModal({
  target,
  onClose,
  onSubmit,
}: {
  target?: CommentTarget
  onClose: () => void
  onSubmit: (target: CommentTarget, comment: string) => void
}) {
  const theme = useTheme()
  const [text, setText] = useState("")

  useEffect(() => {
    if (target) setText("")
  }, [target])

  const trimmed = text.trim()
  const location = target ? (target.line !== undefined ? `${target.path}:${target.line}` : target.path) : ""
  const previewBg = target?.kind === "add" ? theme.successBackground : target?.kind === "remove" ? theme.destructiveBackground : theme.secondary

  return (
    <Modal visible={Boolean(target)} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={process.env.EXPO_OS === "ios" ? "padding" : undefined} style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Cancel line comment" />
        <View style={[styles.modalCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.modalTitle, { color: theme.foreground }]}>
            {location}
          </Text>
          {Boolean(target?.preview) && (
            <Text numberOfLines={2} style={[styles.previewLine, { backgroundColor: previewBg, color: theme.foreground }]}>
              {target!.preview}
            </Text>
          )}
          <TextInput
            autoFocus
            multiline
            value={text}
            onChangeText={setText}
            placeholder="Comment on this line…"
            placeholderTextColor={theme.muted}
            style={[styles.commentInput, { backgroundColor: theme.background, borderColor: theme.border, color: theme.foreground }]}
          />
          <View style={styles.modalActions}>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => [
                styles.modalButton,
                { borderColor: theme.border, opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <Text style={[styles.modalButtonText, { color: theme.foreground }]}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!trimmed || !target}
              onPress={() => { if (target && trimmed) onSubmit(target, trimmed) }}
              style={({ pressed }) => [
                styles.modalButton,
                {
                  backgroundColor: theme.foreground,
                  borderColor: theme.foreground,
                  opacity: !trimmed ? 0.4 : pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text style={[styles.modalButtonText, { color: theme.background }]}>Add to draft</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  center: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 10,
  },
  stateTitle: { fontSize: 17, lineHeight: 22, fontWeight: "600", textAlign: "center" },
  stateText: { fontSize: 15, lineHeight: 21, textAlign: "center" },
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  retryLabel: { fontSize: 15, fontWeight: "600" },
  scrollContent: { paddingBottom: 32 },
  summary: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 2 },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  summaryTitle: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  summaryText: { fontSize: 13, lineHeight: 18 },
  fileCount: { marginLeft: "auto" },
  notice: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 16, paddingRight: 4, paddingVertical: 4 },
  noticeText: { flex: 1, fontSize: 13.5, lineHeight: 18 },
  noticeRetry: { minHeight: 44, minWidth: 56, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  noticeRetryText: { fontSize: 13.5, fontWeight: "600" },
  empty: { paddingVertical: 56 },
  loading: { paddingVertical: 16 },
  noDiff: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingVertical: 10 },
  fileHeader: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  chevronOpen: { transform: [{ rotate: "90deg" }] },
  // The folder gives way first, so the file name stays readable.
  filePath: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" },
  fileDir: { flexShrink: 1, fontSize: 13, lineHeight: 18 },
  fileName: { flexShrink: 0, maxWidth: "100%", fontSize: 13, lineHeight: 18 },
  fileNote: { fontSize: 12, lineHeight: 16 },
  counts: { flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 0 },
  countText: { fontFamily: monoFont, fontSize: 12, lineHeight: 16, fontWeight: "600" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.42)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 18,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 10,
  },
  modalTitle: { fontFamily: monoFont, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  previewLine: {
    fontFamily: monoFont,
    fontSize: 12,
    lineHeight: 17,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    overflow: "hidden",
  },
  commentInput: {
    minHeight: 84,
    maxHeight: 160,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    lineHeight: 20,
    textAlignVertical: "top",
  },
  modalActions: { flexDirection: "row", gap: 10, justifyContent: "flex-end", paddingTop: 2 },
  modalButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  modalButtonText: { fontSize: 14.5, fontWeight: "600" },
})
