import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  BubbleChatIcon,
  CommandLineIcon,
  CubeIcon,
  Folder01Icon,
  Note01Icon,
} from "@hugeicons/core-free-icons"
import { modelCommandQuery } from "@helios/shared/heliosCommands"
import { promptTokens } from "@helios/shared/promptTokens"
import { Fragment, useEffect, useMemo, useState } from "react"
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { hub, useConnection, useInbox, type Computer, type InboxChat, type MentionItem, type Model } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { AgentIcon } from "@/ui/agent-icon"
import { AppLogo } from "@/ui/app-logo"
import { FileTypeIcon } from "@/ui/file-type-icon"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { formatEffort } from "./composer-controls"
import { formatMentionLabel, rememberMentionLabels } from "./prompt-text"

export type MentionOption = {
  key: string
  kind: "file" | "folder" | "app" | "scratchpad" | "device" | "chat" | "prefix" | "skill" | "command" | "model"
  group?: string
  label: string
  hint?: string
  detail: string
  path?: string
  change?: string
  token: string
  slug?: string
  computer?: Computer
  model?: Model
  chooseEffort?: Model
  folder?: { hostId: string; directory: string; path: string }
}

export type ActiveTrigger =
  | { mode: "mention"; start: number; end: number; raw: string; filter?: "device" | "file" | "folder" | "chat" | "scratchpad" | "app"; term: string }
  | { mode: "slash"; start: number; end: number; term: string }
  | { mode: "model"; start: number; end: number; term: string; after: boolean }

/** Finds an active `@mention`, `/command`/`skill`, or `/delegate|consult|review @model:` trigger before `caret`. */
export function activeMentionAt(text: string, caret: number): ActiveTrigger | null {
  const clamped = Math.max(0, Math.min(caret, text.length))
  const prefix = text.slice(0, clamped)

  const modelQ = modelCommandQuery(prefix)
  if (modelQ) {
    const start = clamped - modelQ.term.length - (modelQ.after ? 1 : 0)
    return { mode: "model", start, end: clamped, term: modelQ.term, after: modelQ.after }
  }

  const mentionMatch = /(?:^|\s)@((?:chat|scratchpad):[^{}\n@"]*)$/.exec(prefix)
    ?? /(?:^|\s)@((?:(?:file|folder|device|app):)?[^\s@"']*)$/.exec(prefix)
  if (mentionMatch) {
    const raw = mentionMatch[1]
    if (/^(?:project-file|project-folder|quote|element|github|model):/.test(raw)) return null
    if (/^(?:chat|scratchpad):\{[\w-]+\}$/.test(raw)) return null
    const start = clamped - raw.length - 1
    const filterMatch = /^(device|file|folder|chat|scratchpad|app):/.exec(raw)
    const filter = filterMatch?.[1] as Extract<ActiveTrigger, { mode: "mention" }>["filter"] | undefined
    const term = filter ? raw.slice(filter.length + 1) : raw
    return { mode: "mention", start, end: clamped, raw, filter, term }
  }

  const slashMatch = /(?:^|\s)\/([\w.:-]*)$/.exec(prefix)
  if (slashMatch) {
    const start = clamped - slashMatch[1].length - 1
    return { mode: "slash", start, end: clamped, term: slashMatch[1] }
  }

  return null
}

/** Builds a clean short display handle for the TextInput while keeping the exact canonical token in the map. */
export function makeDisplayHandle(option: MentionOption, existing: ReadonlyMap<string, string>): string {
  if (option.kind === "command" || option.kind === "skill" || option.token.startsWith("@app:") || option.token.endsWith(":")) {
    return option.token
  }
  const cleanLabel = option.label.replace(/\s+/g, " ").trim()
  const needsQuotes = /[\s"']/.test(cleanLabel)
  const base = option.kind === "folder"
    ? (needsQuotes ? `@"${cleanLabel}/"` : `@${cleanLabel}/`)
    : (needsQuotes ? `@"${cleanLabel}"` : `@${cleanLabel}`)
  if (!existing.has(base) || existing.get(base) === option.token) return base
  if (option.path) {
    const qualified = /[\s"']/.test(option.path) ? `@"${option.path}"` : `@${option.path}`
    if (!existing.has(qualified) || existing.get(qualified) === option.token) return qualified
  }
  for (let i = 2; i < 20; i++) {
    const candidate = needsQuotes ? `@"${cleanLabel} (${i})"` : `@${cleanLabel}#${i}`
    if (!existing.has(candidate) || existing.get(candidate) === option.token) return candidate
  }
  return option.token
}

/** Replaces clean `@display` handles back with their canonical tokens before sending to the hub. */
export function serializeMentions(text: string, handles: ReadonlyMap<string, string>): string {
  if (!handles.size) return text
  const entries = [...handles.entries()].sort((a, b) => b[0].length - a[0].length)
  let out = text
  for (const [handle, token] of entries) {
    if (!out.includes(handle)) continue
    out = out.split(handle).join(token)
  }
  return out
}

/** Turns canonical tokens in a loaded draft/withdrawn message into clean `@display` handles. */
export function hydrateMentions(
  raw: string,
  computers: readonly Computer[],
  chats: readonly InboxChat[],
  models: readonly Model[],
  handles: Map<string, string>,
): string {
  const tokens = promptTokens(raw).filter(token =>
    token.token.startsWith("@project-") || token.kind === "chat" || token.kind === "scratchpad" || token.kind === "device" || token.kind === "model",
  )
  if (!tokens.length) return raw
  const computerMap = new Map(computers.map(item => [item.id, item]))
  const chatMap = new Map(chats.map(item => [item.id, item]))
  const modelMap = new Map(models.map(item => [item.id, item]))
  let out = ""
  let offset = 0
  for (const token of tokens) {
    out += raw.slice(offset, token.start)
    const label = formatMentionLabel(token, computerMap, chatMap, modelMap)
    const handle = makeDisplayHandle({
      key: token.token,
      kind: token.kind === "folder" ? "folder" : token.kind === "device" ? "device" : token.kind === "chat" ? "chat" : token.kind === "scratchpad" ? "scratchpad" : token.kind === "model" ? "model" : "file",
      label,
      detail: "",
      path: token.root?.path,
      token: token.token,
    }, handles)
    handles.set(handle, token.token)
    out += handle
    offset = token.start + token.token.length
  }
  return out + raw.slice(offset)
}

function renderOptionIcon(option: MentionOption) {
  switch (option.kind) {
    case "folder": return <Icon icon={Folder01Icon} size={16} color="folderMention" />
    case "file": return <FileTypeIcon path={option.path || option.label} size={16} />
    case "app": return <AppLogo slug={option.slug ?? option.label} name={option.label} size={16} />
    case "device": return <Icon icon={computerIcon(option.computer)} size={16} color="deviceMention" />
    case "chat": return <Icon icon={BubbleChatIcon} size={16} color="fileMention" />
    case "scratchpad": return <Icon icon={Note01Icon} size={16} color="scratchpadMention" />
    case "skill": return <Icon icon={CubeIcon} size={16} color="skillMention" />
    case "command": return <Icon icon={CommandLineIcon} size={16} color="foreground" />
    case "model": return option.model
      ? <AgentIcon agent={option.model.providerKind ?? "codex"} identity={option.model.agentId ?? option.model.provider} size={16} />
      : null
    case "prefix": return <Icon icon={BubbleChatIcon} size={16} color="muted" />
  }
}

export function MentionMenu({
  active,
  projectId,
  chatId,
  onSelect,
}: {
  active: ActiveTrigger
  projectId?: string
  chatId?: string
  onSelect: (option: MentionOption) => void
}) {
  const theme = useTheme()
  const { projects, computers, chats, models } = useInbox()
  const connection = useConnection()
  const live = connection.state === "live"

  const [folderStack, setFolderStack] = useState<{ hostId: string; directory: string; path: string; label: string }[]>([])
  const [effortModel, setEffortModel] = useState<Model>()
  const [remote, setRemote] = useState<{ key: string; items: MentionItem[]; error?: boolean }>({ key: "", items: [] })

  const within = active.mode === "mention" ? folderStack.at(-1) : undefined
  const needle = active.term.toLowerCase()
  const filter = active.mode === "mention" ? active.filter : undefined
  const needsHub = Boolean(
    projectId && live && (
      active.mode === "slash"
      || (active.mode === "mention" && (within || (filter !== "device" && filter !== "chat")))
    ),
  )
  const requestKey = needsHub
    ? JSON.stringify([active.mode, projectId, chatId, within ? "" : active.term, active.mode === "slash" ? "slash" : (within ? undefined : filter), within])
    : ""

  useEffect(() => {
    setFolderStack([])
    setEffortModel(undefined)
  }, [active.mode, active.start])

  useEffect(() => {
    if (!requestKey || !projectId) return
    let cancelled = false
    const timer = setTimeout(() => {
      void hub.searchMentions({
        projectId,
        chatId,
        query: within ? "" : active.term,
        kind: active.mode === "slash" ? "slash" : (within ? undefined : filter),
        folder: within ? { hostId: within.hostId, directory: within.directory, path: within.path } : undefined,
      }).then(result => {
        if (cancelled) return
        rememberMentionLabels(result.items)
        setRemote({ key: requestKey, items: result.items })
      }, () => {
        if (!cancelled) setRemote({ key: requestKey, items: [], error: true })
      })
    }, active.term && !within ? 160 : 0)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [active.mode, active.term, chatId, filter, projectId, requestKey, within])

  const project = useMemo(() => projects.find(item => item.id === projectId), [projectId, projects])
  const projectMap = useMemo(() => new Map(projects.map(item => [item.id, item.name])), [projects])
  const computerMap = useMemo(() => new Map(computers.map(item => [item.id, item.name])), [computers])

  const options = useMemo<MentionOption[]>(() => {
    if (active.mode === "model") {
      if (effortModel) {
        const efforts = effortModel.reasoningEfforts ?? []
        return efforts.map(level => ({
          key: `effort:${level}`,
          kind: "model",
          label: formatEffort(level, effortModel.reasoningEffortLabels) ?? level,
          hint: level === effortModel.defaultReasoningEffort ? "Default" : undefined,
          detail: "",
          model: effortModel,
          token: `@model:${effortModel.id}#${level}`,
        }))
      }
      return models
        .filter(item => !needle || item.name.toLowerCase().includes(needle) || (item.provider ?? "").toLowerCase().includes(needle))
        .slice(0, 14)
        .map(item => ({
          key: item.id,
          kind: "model",
          label: item.name,
          detail: [item.provider, computerMap.get(item.computerId)].filter(Boolean).join(" · "),
          model: item,
          chooseEffort: (item.reasoningEfforts?.length ?? 0) > 1 ? item : undefined,
          token: `@model:${item.id}`,
        }))
    }

    const remoteItems: MentionOption[] = remote.key === requestKey
      ? remote.items.map(item => ({
          key: `${item.group ?? ""}:${item.token}`,
          kind: item.kind,
          group: item.group,
          label: item.label,
          hint: item.hint,
          detail: item.detail,
          path: item.path,
          change: item.change,
          folder: item.folder,
          slug: item.kind === "app" && item.token.startsWith("@app:") ? item.token.slice(5) : undefined,
          token: item.token,
        }))
      : []

    if (active.mode === "slash") {
      if (remoteItems.length) return remoteItems
      // Offline fallback for built-in Helios commands.
      const builtins = [
        { name: "delegate", detail: "Hand a task to another model", hint: "@model" },
        { name: "consult", detail: "Ask up to 4 models for read-only advice", hint: "@model" },
        { name: "review", detail: "Have another model review uncommitted changes", hint: "@model" },
      ].filter(cmd => !needle || cmd.name.includes(needle))
      return builtins.map(cmd => ({
        key: `Helios:/${cmd.name}`,
        kind: "command",
        group: "Helios",
        label: `/${cmd.name}`,
        hint: cmd.hint,
        detail: cmd.detail,
        token: `/${cmd.name}`,
      }))
    }

    if (within) return remoteItems

    const matchingDevices: MentionOption[] = (!filter || filter === "device")
      ? computers
          .filter(item => !project?.computerIds.length || project.computerIds.includes(item.id))
          .filter(item => !needle || item.name.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle))
          .slice(0, filter === "device" ? 10 : 3)
          .map(item => ({
            key: `@device:${item.id}`,
            kind: "device",
            label: item.name,
            detail: item.available ? "Computer" : "Computer · Offline",
            computer: item,
            token: `@device:${item.id}`,
          }))
      : []

    const matchingChats: MentionOption[] = (filter === "chat" || (!filter && needle.length > 0))
      ? chats
          .filter(item => item.id !== chatId && item.title.toLowerCase().includes(needle))
          .sort((a, b) => Number(b.projectId === projectId) - Number(a.projectId === projectId) ||
            Number(b.title.toLowerCase().startsWith(needle)) - Number(a.title.toLowerCase().startsWith(needle)) ||
            b.updatedAt - a.updatedAt)
          .slice(0, filter === "chat" ? 12 : 4)
          .map(item => ({
            key: `@chat:{${item.id}}`,
            kind: "chat",
            label: item.title,
            detail: projectMap.get(item.projectId) ?? "Chat",
            token: `@chat:{${item.id}}`,
          }))
      : []

    const changedFiles = remoteItems.filter(item => item.change)
    const appsAndPads = remoteItems.filter(item => item.kind === "app" || item.kind === "scratchpad")
    const otherFiles = remoteItems.filter(item => !item.change && (item.kind === "file" || item.kind === "folder"))

    const shortcuts: MentionOption[] = !filter && !needle && chats.length > 0
      ? [{ key: "@chat:", kind: "prefix", label: "Chats", detail: "Search across projects", token: "@chat:" }]
      : []

    return [...changedFiles, ...appsAndPads, ...matchingDevices, ...otherFiles, ...shortcuts, ...matchingChats]
  }, [active.mode, chatId, chats, computerMap, computers, effortModel, filter, models, needle, project, projectId, projectMap, remote.items, remote.key, requestKey, within])

  const loading = Boolean(requestKey && remote.key !== requestKey)

  function handlePress(option: MentionOption) {
    if (option.chooseEffort) {
      setEffortModel(option.chooseEffort)
      return
    }
    onSelect(option)
  }

  return (
    <View style={[styles.panel, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {within && (
        <View style={[styles.folderBar, { borderBottomColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
            onPress={() => setFolderStack(current => current.slice(0, -1))}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <Icon icon={ArrowLeft01Icon} size={16} color="foreground" />
          </Pressable>
          <Text numberOfLines={1} style={[styles.folderTitle, { color: theme.foreground }]}>
            {within.path || within.label}
          </Text>
        </View>
      )}
      {effortModel && (
        <View style={[styles.folderBar, { borderBottomColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to models"
            hitSlop={8}
            onPress={() => setEffortModel(undefined)}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <Icon icon={ArrowLeft01Icon} size={16} color="foreground" />
          </Pressable>
          <AgentIcon agent={effortModel.providerKind ?? "codex"} identity={effortModel.agentId ?? effortModel.provider} size={15} />
          <Text numberOfLines={1} style={[styles.folderTitle, { color: theme.foreground }]}>{effortModel.name}</Text>
          <Text style={[styles.rowSub, { color: theme.muted }]}>Reasoning</Text>
        </View>
      )}
      <ScrollView
        keyboardShouldPersistTaps="always"
        nestedScrollEnabled
        style={styles.list}
        contentContainerStyle={styles.listContent}
      >
        {options.map((option, position) => {
          const prevGroup = position > 0 ? options[position - 1].group : undefined
          const showGroup = active.mode === "slash" && option.group && option.group !== prevGroup
          const sub = active.mode === "slash"
            ? option.detail
            : [option.change, option.path && option.path.includes("/") ? option.path.slice(0, option.path.lastIndexOf("/")) : undefined]
                .filter(Boolean)
                .join(" · ")
          return (
            <Fragment key={option.key}>
              {showGroup && (
                <Text style={[styles.groupLabel, { color: theme.muted }]}>{option.group}</Text>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => handlePress(option)}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.secondary }]}
              >
                {renderOptionIcon(option)}
                <View style={styles.rowMain}>
                  <View style={styles.labelLine}>
                    <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.rowLabel, { color: theme.foreground }]}>{option.label}</Text>
                    {Boolean(option.hint) && <Text numberOfLines={1} style={[styles.rowSub, { color: theme.muted }]}>{option.hint}</Text>}
                  </View>
                  {Boolean(sub) && <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.rowSub, { color: theme.muted }]}>{sub}</Text>}
                </View>
                {active.mode !== "slash" && Boolean(option.detail) && (
                  <Text numberOfLines={1} style={[styles.rowDetail, { color: theme.muted }]}>{option.detail}</Text>
                )}
                {option.folder && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Browse ${option.label}`}
                    hitSlop={8}
                    onPress={event => {
                      event.stopPropagation()
                      setFolderStack(current => [...current, { ...option.folder!, label: option.label }])
                    }}
                    style={({ pressed }) => [styles.browseBtn, pressed && styles.pressed]}
                  >
                    <Icon icon={ArrowRight01Icon} size={15} color="muted" />
                  </Pressable>
                )}
                {option.chooseEffort && (
                  <Icon icon={ArrowRight01Icon} size={14} color="muted" />
                )}
              </Pressable>
            </Fragment>
          )
        })}

        {!options.length && (
          <View style={styles.emptyRow}>
            {loading && <ActivityIndicator size="small" color={theme.muted} style={styles.spinner} />}
            <Text style={[styles.emptyText, { color: theme.muted }]}>
              {loading
                ? (active.mode === "slash" ? "Loading…" : "Searching…")
                : !live && needsHub
                  ? "Connect to search"
                  : remote.error
                    ? "Couldn’t load suggestions"
                    : "No matches"}
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: 16,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    maxHeight: 240,
  },
  folderBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  folderTitle: { flex: 1, fontSize: 13, fontWeight: "600" },
  groupLabel: { fontSize: 11.5, fontWeight: "600", paddingHorizontal: 10, paddingTop: 6, paddingBottom: 2 },
  list: { maxHeight: 232 },
  listContent: { padding: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minHeight: 40,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 11,
  },
  rowMain: { flex: 1, minWidth: 0 },
  labelLine: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  rowLabel: { fontSize: 14.5, lineHeight: 19, fontWeight: "500", flexShrink: 1 },
  rowSub: { fontSize: 11.5, lineHeight: 15 },
  rowDetail: { fontSize: 11.5, lineHeight: 15, maxWidth: "36%" },
  browseBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center", marginRight: -4 },
  emptyRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 12 },
  emptyText: { fontSize: 13, lineHeight: 18 },
  spinner: { transform: [{ scale: 0.72 }] },
  pressed: { opacity: 0.6 },
})
