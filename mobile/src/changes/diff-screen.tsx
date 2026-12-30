import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  Folder01Icon,
  GitBranchIcon,
} from "@hugeicons/core-free-icons"
import { useRouter } from "expo-router"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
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
import { useTheme, type Theme } from "@/ui/theme"
import { parseUnifiedDiff, type DiffLine } from "./diff-parser"

type FileStatus = NonNullable<ChangeFile["status"]>
type CommentTarget = { path: string; line?: number; preview: string; kind: DiffLine["kind"] }

const statusBadge: Record<FileStatus, { code: string; label: string; color: (t: Theme) => string; bg: (t: Theme) => string }> = {
  modified: { code: "M", label: "Modified", color: t => t.attention, bg: t => t.attentionBackground },
  added: { code: "A", label: "Added", color: t => t.additions, bg: t => t.successBackground },
  deleted: { code: "D", label: "Deleted", color: t => t.deletions, bg: t => t.destructiveBackground },
  renamed: { code: "R", label: "Renamed", color: t => t.mark, bg: t => t.secondary },
  untracked: { code: "U", label: "Untracked", color: t => t.additions, bg: t => t.successBackground },
}

function splitPath(path: string): { name: string; dir?: string } {
  const slash = path.lastIndexOf("/")
  if (slash === -1) return { name: path }
  return { name: path.slice(slash + 1), dir: path.slice(0, slash) }
}

function formatCounts(additions?: number, deletions?: number) {
  return {
    showAdd: typeof additions === "number" && additions > 0,
    showDel: typeof deletions === "number" && deletions > 0,
  }
}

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

  const totals = useMemo(() => {
    let additions = 0
    let deletions = 0
    let hasCounts = false
    for (const file of data?.files ?? []) {
      if (typeof file.additions === "number") {
        additions += file.additions
        hasCounts = true
      }
      if (typeof file.deletions === "number") {
        deletions += file.deletions
        hasCounts = true
      }
    }
    return { additions, deletions, hasCounts }
  }, [data?.files])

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
  const sourceLabel = data?.source === "turn" ? "Last turn" : "Working tree"
  const fileCountLabel = `${files.length} ${files.length === 1 ? "file" : "files"} changed`

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.scrollContent}
        refreshControl={refreshControl}
      >
        {data && (
          <View style={[styles.summary, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.metaRow}>
              <View style={styles.metaItem}>
                <Icon icon={Folder01Icon} size={14} color="muted" />
                <Text numberOfLines={1} style={[styles.metaText, { color: theme.foreground }]}>{data.folder}</Text>
              </View>
              {Boolean(data.branch || data.inWorktree) && (
                <View style={styles.metaItem}>
                  <Icon icon={GitBranchIcon} size={14} color="muted" />
                  <Text numberOfLines={1} style={[styles.metaText, { color: theme.muted }]}>
                    {[data.branch, data.inWorktree ? "Worktree" : undefined].filter(Boolean).join(" · ")}
                  </Text>
                </View>
              )}
            </View>
            <View style={styles.statsRow}>
              <Text style={[styles.statsText, { color: theme.foreground }]}>{fileCountLabel}</Text>
              {totals.hasCounts && (totals.additions > 0 || totals.deletions > 0) && (
                <View style={styles.counts}>
                  {totals.additions > 0 && (
                    <Text style={[styles.countText, { color: theme.additions }]}>+{totals.additions.toLocaleString()}</Text>
                  )}
                  {totals.deletions > 0 && (
                    <Text style={[styles.countText, { color: theme.deletions }]}>−{totals.deletions.toLocaleString()}</Text>
                  )}
                </View>
              )}
              <Text style={[styles.sourceText, { color: theme.muted }]}>{sourceLabel}</Text>
            </View>
          </View>
        )}

        {(error || data?.error) && (
          <View style={[styles.notice, { backgroundColor: theme.destructiveBackground, borderColor: theme.border }]}>
            <Text style={[styles.noticeText, { color: theme.destructive }]}>{error ?? data?.error}</Text>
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

        {files.length === 0 ? (
          <View style={styles.empty}>
            <Text style={[styles.stateText, { color: theme.muted }]}>No changes</Text>
          </View>
        ) : (
          <View style={styles.fileList}>
            {files.map(file => (
              <FileDiffCard
                key={file.path}
                file={file}
                expanded={expanded.has(file.path)}
                onToggle={() => toggleFile(file.path)}
                onPressLine={setCommentTarget}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <CommentModal
        target={commentTarget}
        onClose={() => setCommentTarget(undefined)}
        onSubmit={handleSubmitComment}
      />
    </>
  )
}

const FileDiffCard = memo(function FileDiffCard({
  file,
  expanded,
  onToggle,
  onPressLine,
}: {
  file: ChangeFile
  expanded: boolean
  onToggle: () => void
  onPressLine: (target: CommentTarget) => void
}) {
  const theme = useTheme()
  const { name, dir } = splitPath(file.path)
  const status = file.status ? statusBadge[file.status] : undefined
  const parsed = useMemo(() => (expanded ? parseUnifiedDiff(file.patch) : undefined), [expanded, file.patch])
  const additions = file.additions ?? parsed?.additions
  const deletions = file.deletions ?? parsed?.deletions
  const { showAdd, showDel } = formatCounts(additions, deletions)

  const gutterWidth = useMemo(() => {
    if (!parsed) return 32
    let max = 0
    for (const hunk of parsed.hunks) {
      for (const line of hunk.lines) {
        const num = line.newLine ?? line.oldLine ?? 0
        if (num > max) max = num
      }
    }
    return Math.max(2, String(max).length) * 8 + 14
  }, [parsed])

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${file.path}${status ? `, ${status.label}` : ""}`}
        accessibilityHint={expanded ? "Collapses file diff" : "Expands file diff"}
        onPress={onToggle}
        style={({ pressed }) => [styles.fileHeader, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon icon={expanded ? ArrowDown01Icon : ArrowRight01Icon} size={15} color="muted" />
        <FileTypeIcon path={file.path} size={16} />
        <View style={styles.filePath}>
          <Text numberOfLines={1} style={[styles.fileName, { color: theme.foreground }]}>{name}</Text>
          {Boolean(dir) && (
            <Text numberOfLines={1} ellipsizeMode="head" style={[styles.fileDir, { color: theme.muted }]}>{dir}</Text>
          )}
        </View>
        {(showAdd || showDel) && (
          <View style={styles.counts}>
            {showAdd && <Text style={[styles.countText, { color: theme.additions }]}>+{additions!.toLocaleString()}</Text>}
            {showDel && <Text style={[styles.countText, { color: theme.deletions }]}>−{deletions!.toLocaleString()}</Text>}
          </View>
        )}
        {status && (
          <View style={[styles.statusBadge, { backgroundColor: status.bg(theme) }]}>
            <Text style={[styles.statusText, { color: status.color(theme) }]}>{status.code}</Text>
          </View>
        )}
      </Pressable>

      {expanded && (
        <View style={[styles.diffBody, { borderTopColor: theme.border }]}>
          {!parsed || parsed.hunks.length === 0 ? (
            <Text style={[styles.diffNotice, { color: theme.muted }]}>No text diff available.</Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator
              nestedScrollEnabled
              contentContainerStyle={styles.hunkScrollContent}
            >
              <View style={styles.hunkContainer}>
                {parsed.hunks.map((hunk, hunkIndex) => (
                  <View key={hunkIndex}>
                    {Boolean(hunk.header) && (
                      <View style={[styles.hunkHeaderRow, { backgroundColor: theme.secondary }]}>
                        <Text style={[styles.hunkHeaderText, { color: theme.muted }]}>{hunk.header}</Text>
                      </View>
                    )}
                    {hunk.lines.map((line, lineIndex) => {
                      const number = line.newLine ?? line.oldLine
                      const isAdd = line.kind === "add"
                      const isRemove = line.kind === "remove"
                      const isMeta = line.kind === "meta"
                      const rowBg = isAdd ? theme.successBackground : isRemove ? theme.destructiveBackground : isMeta ? theme.secondary : theme.background
                      const accent = isAdd ? theme.additions : isRemove ? theme.deletions : "transparent"
                      const gutterColor = isAdd ? theme.additions : isRemove ? theme.deletions : theme.muted
                      const prefix = isAdd ? "+" : isRemove ? "−" : isMeta ? " " : " "

                      if (isMeta) {
                        return (
                          <View key={lineIndex} style={[styles.diffRow, { backgroundColor: rowBg }]}>
                            <Text style={[styles.metaLineText, { color: theme.muted }]}>{line.text}</Text>
                          </View>
                        )
                      }

                      return (
                        <Pressable
                          key={lineIndex}
                          accessibilityRole="button"
                          accessibilityLabel={`Comment on ${file.path}${number !== undefined ? ` line ${number}` : ""}`}
                          onPress={() => onPressLine({ path: file.path, line: number, preview: line.text, kind: line.kind })}
                          style={({ pressed }) => [
                            styles.diffRow,
                            { backgroundColor: rowBg, borderLeftColor: accent, opacity: pressed ? 0.72 : 1 },
                          ]}
                        >
                          <Text style={[styles.lineNumber, { width: gutterWidth, color: gutterColor }]}>
                            {number ?? ""}
                          </Text>
                          <Text style={[styles.linePrefix, { color: gutterColor }]}>{prefix}</Text>
                          <Text style={[styles.codeText, { color: theme.foreground }]}>{line.text || " "}</Text>
                        </Pressable>
                      )
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          )}
          {file.truncated && (
            <Text style={[styles.diffNotice, styles.truncatedNotice, { color: theme.muted, borderTopColor: theme.border }]}>
              Diff truncated.
            </Text>
          )}
        </View>
      )}
    </View>
  )
})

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
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 32,
    gap: 12,
  },
  summary: {
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  metaText: { fontSize: 13.5, lineHeight: 18, fontWeight: "500", flexShrink: 1 },
  statsRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 },
  statsText: { fontSize: 14, lineHeight: 19, fontWeight: "600", fontVariant: ["tabular-nums"] },
  sourceText: { marginLeft: "auto", fontSize: 12.5, lineHeight: 17 },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 4,
  },
  noticeText: { flex: 1, fontSize: 13.5, lineHeight: 18 },
  noticeRetry: { minHeight: 44, minWidth: 56, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  noticeRetryText: { fontSize: 13.5, fontWeight: "600" },
  empty: { paddingVertical: 56, alignItems: "center" },
  fileList: { gap: 10 },
  card: {
    borderRadius: 14,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  fileHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filePath: { flex: 1, minWidth: 0, gap: 1 },
  fileName: { fontSize: 14.5, lineHeight: 19, fontWeight: "600" },
  fileDir: { fontSize: 12, lineHeight: 16 },
  counts: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  countText: { fontFamily: monoFont, fontSize: 12, lineHeight: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
  statusBadge: {
    width: 22,
    height: 22,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  statusText: { fontFamily: monoFont, fontSize: 11.5, fontWeight: "700" },
  diffBody: { borderTopWidth: StyleSheet.hairlineWidth },
  hunkScrollContent: { minWidth: "100%" },
  hunkContainer: { flexGrow: 1 },
  hunkHeaderRow: { paddingHorizontal: 10, paddingVertical: 5 },
  hunkHeaderText: { fontFamily: monoFont, fontSize: 11.5, lineHeight: 16 },
  diffRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 28,
    borderLeftWidth: 2,
    borderLeftColor: "transparent",
    paddingRight: 12,
  },
  lineNumber: {
    fontFamily: monoFont,
    fontSize: 11,
    lineHeight: 18,
    textAlign: "right",
    paddingRight: 6,
    fontVariant: ["tabular-nums"],
  },
  linePrefix: {
    fontFamily: monoFont,
    fontSize: 12,
    lineHeight: 18,
    width: 14,
    textAlign: "center",
  },
  codeText: { fontFamily: monoFont, fontSize: 12, lineHeight: 18 },
  metaLineText: { fontFamily: monoFont, fontSize: 11.5, lineHeight: 18, paddingHorizontal: 10, fontStyle: "italic" },
  diffNotice: { fontSize: 13, lineHeight: 18, paddingHorizontal: 12, paddingVertical: 10 },
  truncatedNotice: { borderTopWidth: StyleSheet.hairlineWidth },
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
