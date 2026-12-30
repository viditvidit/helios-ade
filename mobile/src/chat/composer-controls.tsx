import { ArrowDown01Icon, Search01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { composerModes, composerModeValue, resolveAcpMode, type ComposerMode } from "@helios/shared/acpMode"
import type { ChatPermission, Mode } from "@helios/shared/runner"
import { isAcpKind, participantDisplayLabel, type ProviderKind } from "@helios/shared/runtime"
import * as Haptics from "expo-haptics"
import { useEffect, useMemo, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import type { Computer, InboxChat, Model, Project, TurnSettings } from "@/hub"
import { computerIcon } from "@/inbox/computer-tabs"
import { AgentIcon } from "@/ui/agent-icon"
import { BottomSheet } from "@/ui/bottom-sheet"
import { Icon } from "@/ui/icon"
import { Surface } from "@/ui/surface"
import { useTheme } from "@/ui/theme"
import { resolveModel } from "./model-names"

const agentNames: Record<ProviderKind, string> = {
  codex: "Codex",
  claude: "Claude Code",
  cursor: "Cursor",
  antigravity: "Antigravity",
  acp: "ACP",
}
const providerOrder: ProviderKind[] = ["codex", "claude", "cursor", "antigravity", "acp"]

const effortNames: Record<string, string> = {
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
}

export function formatEffort(effort?: string, labels?: Record<string, string>): string | undefined {
  if (!effort) return undefined
  return labels?.[effort] ?? effortNames[effort.toLowerCase()] ?? (effort.charAt(0).toUpperCase() + effort.slice(1))
}

function modelAccount(model: Model) {
  return model.id.includes("/") ? model.id.split("/", 1)[0] : ""
}

export type ChatControlsState = {
  computer?: Computer
  computers: Computer[]
  model?: Model
  models: Model[]
  modeOptions: ComposerMode[]
  modeValue?: string
  modeLabel: string
  reasoningEffort?: string
  turnSettings: TurnSettings
  selectComputer: (computerId: string) => void
  selectModel: (modelId: string) => void
  selectMode: (option: ComposerMode) => void
  selectEffort: (effort?: string) => void
}

export function useChatControls({
  project,
  chat,
  computers,
  models,
  defaultModel,
  initialComputerId,
}: {
  project?: Project
  chat?: InboxChat
  computers: Computer[]
  models: Model[]
  defaultModel?: string
  initialComputerId?: string
}): ChatControlsState {
  const [pickedComputer, setPickedComputer] = useState<string>()
  const [pickedModel, setPickedModel] = useState<string>()
  const [pickedMode, setPickedMode] = useState<{ mode: Mode; permission?: ChatPermission; agentMode?: string }>()
  const [pickedEffort, setPickedEffort] = useState<string | null>(null)

  useEffect(() => {
    setPickedComputer(undefined)
    setPickedModel(undefined)
    setPickedMode(undefined)
    setPickedEffort(null)
  }, [chat?.id])

  const projectComputers = useMemo(() => {
    if (!project?.computerIds.length) return computers
    const allowed = new Set(project.computerIds)
    const filtered = computers.filter(item => allowed.has(item.id))
    return filtered.length ? filtered : computers
  }, [computers, project])

  const defaultComputerId = chat?.computerId
    ?? (projectComputers.find(item => item.id === initialComputerId && item.available)
      ?? projectComputers.find(item => item.available)
      ?? projectComputers[0])?.id

  const computerId = pickedComputer && projectComputers.some(item => item.id === pickedComputer)
    ? pickedComputer
    : defaultComputerId
  const computer = projectComputers.find(item => item.id === computerId)

  const computerModels = useMemo(
    () => models.filter(item => item.computerId === computerId),
    [computerId, models],
  )

  const defaultModelId = useMemo(() => {
    const chatResolved = resolveModel(computerModels, chat?.modelId)
    if (chatResolved) return chatResolved.id
    const projectDefault = computerId ? project?.defaultModels?.[computerId] : undefined
    const projectResolved = resolveModel(computerModels, projectDefault)
    if (projectResolved) return projectResolved.id
    const globalResolved = resolveModel(computerModels, defaultModel)
    if (globalResolved) return globalResolved.id
    return computerModels[0]?.id
  }, [chat?.modelId, computerId, computerModels, defaultModel, project?.defaultModels])

  const modelId = pickedModel && computerModels.some(item => item.id === pickedModel) ? pickedModel : defaultModelId
  const model = computerModels.find(item => item.id === modelId)

  const providerKind = model?.providerKind ?? chat?.providerKind
  const nativeModes = model?.modes ?? []
  const modeOptions = useMemo(
    () => composerModes(providerKind, nativeModes, model?.autoReview),
    [model?.autoReview, nativeModes, providerKind],
  )

  const effectiveMode: Mode = isAcpKind(providerKind)
    ? "build"
    : pickedMode?.mode ?? chat?.mode ?? project?.defaultMode ?? "build"
  const effectivePermission: ChatPermission = pickedMode?.permission
    ?? chat?.permission
    ?? (providerKind === "acp" ? "ask" : "workspace-auto")
  const effectiveAgentMode = isAcpKind(providerKind)
    ? resolveAcpMode(providerKind, nativeModes, effectivePermission, pickedMode?.agentMode ?? chat?.agentMode)
    : undefined

  const modeValue = composerModeValue(
    providerKind,
    { mode: effectiveMode, permission: effectivePermission, agentMode: effectiveAgentMode },
    modeOptions,
    model?.autoReview,
  )
  const modeLabel = modeOptions.find(item => item.value === modeValue)?.label
    ?? (effectiveMode === "plan" ? "Plan" : "Build")

  const reasoningEffort = pickedEffort !== null
    ? (pickedEffort || undefined)
    : chat?.reasoningEffort && model?.reasoningEfforts?.includes(chat.reasoningEffort)
      ? chat.reasoningEffort
      : model?.defaultReasoningEffort

  const turnSettings = useMemo<TurnSettings>(() => {
    const out: TurnSettings = {}
    if (computerId && (!chat || computerId !== chat.computerId)) out.computerId = computerId
    if (modelId && (!chat || modelId !== chat.modelId)) out.modelId = modelId
    if (pickedMode || !chat) {
      out.mode = effectiveMode
      if (effectiveMode === "build") out.permission = effectivePermission
      if (effectiveAgentMode) out.agentMode = effectiveAgentMode
    }
    if (pickedEffort !== null && reasoningEffort) out.reasoningEffort = reasoningEffort
    return out
  }, [chat, computerId, effectiveAgentMode, effectiveMode, effectivePermission, modelId, pickedEffort, pickedMode, reasoningEffort])

  return {
    computer,
    computers: projectComputers,
    model,
    models: computerModels,
    modeOptions,
    modeValue,
    modeLabel,
    reasoningEffort,
    turnSettings,
    selectComputer(nextComputerId: string) {
      setPickedComputer(nextComputerId)
      if (pickedModel && !models.some(item => item.id === pickedModel && item.computerId === nextComputerId)) {
        setPickedModel(undefined)
      }
    },
    selectModel(nextModelId: string) {
      setPickedModel(nextModelId)
      setPickedEffort(null)
    },
    selectMode(option: ComposerMode) {
      setPickedMode(option.settings)
    },
    selectEffort(effort?: string) {
      setPickedEffort(effort ?? "")
    },
  }
}

/** Compact mode + computer pills displayed above the composer. */
export function ComposerPills({
  controls,
  projectLabel,
  onPressProject,
  disabled,
}: {
  controls: ChatControlsState
  projectLabel?: string
  onPressProject?: () => void
  disabled?: boolean
}) {
  const theme = useTheme()
  const [sheet, setSheet] = useState<"mode" | "computer" | null>(null)

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.pillsScroll}
        contentContainerStyle={styles.pillsRow}
      >
        {Boolean(projectLabel && onPressProject) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Project: ${projectLabel}`}
            onPress={onPressProject}
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <Surface style={styles.pill}>
              <Text numberOfLines={1} style={[styles.pillText, { color: theme.foreground }]}>{projectLabel}</Text>
              <Icon icon={ArrowDown01Icon} size={13} color="muted" />
            </Surface>
          </Pressable>
        )}

        {controls.modeOptions.length > 0 && (
          <Pressable
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`Mode: ${controls.modeLabel}`}
            onPress={() => setSheet("mode")}
            style={({ pressed }) => [pressed && styles.pressed, disabled && styles.disabled]}
          >
            <Surface style={styles.pill}>
              <Text numberOfLines={1} style={[styles.pillText, { color: theme.foreground }]}>{controls.modeLabel}</Text>
              <Icon icon={ArrowDown01Icon} size={13} color="muted" />
            </Surface>
          </Pressable>
        )}

        {controls.computer && (
          <Pressable
            disabled={disabled || controls.computers.length === 0}
            accessibilityRole="button"
            accessibilityLabel={`Computer: ${controls.computer.name}`}
            onPress={() => setSheet("computer")}
            style={({ pressed }) => [pressed && styles.pressed, disabled && styles.disabled]}
          >
            <Surface style={styles.pill}>
              <Icon icon={computerIcon(controls.computer)} size={14} color="muted" />
              <Text numberOfLines={1} style={[styles.pillText, { color: theme.foreground }]}>{controls.computer.name}</Text>
              {controls.computers.length > 1 && <Icon icon={ArrowDown01Icon} size={13} color="muted" />}
            </Surface>
          </Pressable>
        )}
      </ScrollView>

      <BottomSheet visible={sheet === "mode"} title="Mode" onClose={() => setSheet(null)}>
        {controls.modeOptions.map(option => {
          const selected = option.value === controls.modeValue
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => { controls.selectMode(option); setSheet(null) }}
              style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: theme.secondary }]}
            >
              <View style={styles.sheetRowMain}>
                <Text style={[styles.sheetRowTitle, { color: theme.foreground }]}>{option.label}</Text>
                {Boolean(option.description) && (
                  <Text style={[styles.sheetRowDesc, { color: theme.muted }]}>{option.description}</Text>
                )}
              </View>
              {selected && <Icon icon={Tick02Icon} size={18} color="foreground" />}
            </Pressable>
          )
        })}
      </BottomSheet>

      <BottomSheet visible={sheet === "computer"} title="Computer" onClose={() => setSheet(null)}>
        {controls.computers.map(item => {
          const selected = item.id === controls.computer?.id
          return (
            <Pressable
              key={item.id}
              disabled={!item.available}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: !item.available }}
              onPress={() => { controls.selectComputer(item.id); setSheet(null) }}
              style={({ pressed }) => [
                styles.sheetRow,
                !item.available && styles.disabled,
                pressed && { backgroundColor: theme.secondary },
              ]}
            >
              <Icon icon={computerIcon(item)} size={18} color={selected ? "foreground" : "muted"} />
              <View style={styles.sheetRowMain}>
                <Text style={[styles.sheetRowTitle, { color: theme.foreground }]}>{item.name}</Text>
                {!item.available && <Text style={[styles.sheetRowDesc, { color: theme.muted }]}>Offline</Text>}
              </View>
              {selected && <Icon icon={Tick02Icon} size={18} color="foreground" />}
            </Pressable>
          )
        })}
      </BottomSheet>
    </>
  )
}

/** Modal picker replicating desktop's ModelPicker: search, SVGL agent account tabs, model list, and Helios reasoning effort slider. */
export function ModelPickerSheet({
  visible,
  onClose,
  models,
  selectedId,
  effort,
  onSelectModel,
  onSelectEffort,
}: {
  visible: boolean
  onClose: () => void
  models: Model[]
  selectedId?: string
  effort?: string
  onSelectModel: (modelId: string) => void
  onSelectEffort: (effort?: string) => void
}) {
  const theme = useTheme()
  const [tabKey, setTabKey] = useState<string>()
  const [query, setQuery] = useState("")

  useEffect(() => {
    if (visible) {
      setTabKey(undefined)
      setQuery("")
    }
  }, [visible])

  const tabs = useMemo(() => {
    return providerOrder.flatMap(agent => {
      const grouped = new Map<string, Model[]>()
      for (const item of models) {
        if ((item.providerKind ?? "codex") !== agent) continue
        const account = modelAccount(item)
        const list = grouped.get(account)
        if (list) list.push(item)
        else grouped.set(account, [item])
      }
      return Array.from(grouped, ([account, entries]) => {
        const sample = entries[0]
        return {
          key: `${agent}/${account}`,
          agent,
          identity: sample.agentId ?? sample.provider,
          name: sample.provider ?? agentNames[agent],
          multiple: grouped.size > 1,
          models: entries,
        }
      })
    })
  }, [models])

  const selectedTab = tabs.find(tab => tab.models.some(item => item.id === selectedId))
  const activeTab = tabs.find(tab => tab.key === tabKey) ?? selectedTab ?? tabs[0]
  const selectedModel = models.find(item => item.id === selectedId)
  const needle = query.trim().toLowerCase()

  const displayedModels = useMemo(() => {
    if (needle) {
      return models.filter(item =>
        item.name.toLowerCase().includes(needle)
        || (item.provider ?? "").toLowerCase().includes(needle)
        || agentNames[item.providerKind ?? "codex"].toLowerCase().includes(needle),
      )
    }
    return activeTab?.models ?? []
  }, [activeTab?.models, models, needle])

  const effortOptions = useMemo(() => {
    const supported = selectedModel?.reasoningEfforts
    if (!supported?.length) return [] as (string | undefined)[]
    const modelDefault = selectedModel?.defaultReasoningEffort
    return modelDefault && supported.includes(modelDefault) ? [...supported] : [undefined, ...supported]
  }, [selectedModel])

  const resolvedEffort = effort && selectedModel?.reasoningEfforts?.includes(effort)
    ? effort
    : selectedModel?.defaultReasoningEffort
  const effortIndex = Math.max(0, effortOptions.indexOf(resolvedEffort))

  return (
    <BottomSheet visible={visible} title="Model" onClose={onClose}>
      <View style={[styles.searchBox, { backgroundColor: theme.secondary, borderColor: theme.border }]}>
        <Icon icon={Search01Icon} size={15} color="muted" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search models…"
          placeholderTextColor={theme.muted}
          autoCorrect={false}
          clearButtonMode="while-editing"
          accessibilityLabel="Search models"
          style={[styles.searchInput, { color: theme.foreground }]}
        />
      </View>

      {!needle && tabs.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.agentTabs}>
          {tabs.map(tab => {
            const active = tab.key === activeTab?.key
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityLabel={tab.multiple ? `${tab.name} (${agentNames[tab.agent]})` : tab.name}
                accessibilityState={{ selected: active }}
                onPress={() => setTabKey(tab.key)}
                style={[
                  styles.agentTab,
                  { backgroundColor: active ? theme.secondary : "transparent", opacity: active ? 1 : 0.55 },
                ]}
              >
                <AgentIcon agent={tab.agent} identity={tab.identity} size={20} fallback={tab.multiple ? undefined : "ACP"} />
                {tab.multiple && (
                  <Text numberOfLines={1} style={[styles.agentTabCaption, { color: active ? theme.foreground : theme.muted }]}>
                    {tab.name}
                  </Text>
                )}
              </Pressable>
            )
          })}
        </ScrollView>
      )}

      {!needle && activeTab && (
        <Text style={[styles.groupHeading, { color: theme.muted }]}>{activeTab.name}</Text>
      )}

      {displayedModels.map(item => {
        const selected = item.id === selectedId
        const agent = item.providerKind ?? "codex"
        return (
          <Pressable
            key={item.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => {
              if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
              onSelectModel(item.id)
              if (!item.reasoningEfforts?.length) onClose()
            }}
            style={({ pressed }) => [styles.sheetRow, pressed && { backgroundColor: theme.secondary }]}
          >
            {needle && <AgentIcon agent={agent} identity={item.agentId ?? item.provider} size={18} />}
            <View style={styles.sheetRowMain}>
              <Text numberOfLines={1} style={[styles.sheetRowTitle, { color: theme.foreground }]}>{item.name}</Text>
              {needle && (
                <Text numberOfLines={1} style={[styles.sheetRowDesc, { color: theme.muted }]}>
                  {item.provider ?? participantDisplayLabel(undefined, item.providerKind)}
                </Text>
              )}
            </View>
            {selected && <Icon icon={Tick02Icon} size={18} color="foreground" />}
          </Pressable>
        )
      })}

      {!displayedModels.length && (
        <Text style={[styles.emptySheet, { color: theme.muted }]}>
          {models.length ? "No matching models." : "No connected agents on this computer."}
        </Text>
      )}

      {selectedModel && effortOptions.length > 0 && (
        <ReasoningSlider
          options={effortOptions}
          index={effortIndex}
          labels={selectedModel.reasoningEffortLabels}
          onSelect={next => {
            if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
            onSelectEffort(next)
          }}
        />
      )}
    </BottomSheet>
  )
}

function ReasoningSlider({
  options,
  index,
  labels,
  onSelect,
}: {
  options: readonly (string | undefined)[]
  index: number
  labels?: Record<string, string>
  onSelect: (effort?: string) => void
}) {
  const theme = useTheme()
  const label = options[index] ? formatEffort(options[index], labels) : "Default"
  const pct = options.length > 1 ? (index / (options.length - 1)) * 100 : 100

  return (
    <View style={[styles.effortSection, { borderTopColor: theme.border }]}>
      <View style={styles.effortHeader}>
        <Text style={[styles.effortHeading, { color: theme.muted }]}>Reasoning effort</Text>
        <Text style={[styles.effortValue, { color: theme.foreground }]}>{label}</Text>
      </View>
      {options.length > 1 && (
        <View style={[styles.sliderTrack, { backgroundColor: theme.secondary }]}>
          <View style={[styles.sliderFill, { width: `${pct}%`, backgroundColor: theme.mark }]} />
          <View style={styles.sliderStops}>
            {options.map((level, stop) => {
              const active = stop === index
              const covered = stop <= index
              return (
                <Pressable
                  key={level ?? "default"}
                  accessibilityRole="radio"
                  accessibilityLabel={level ? formatEffort(level, labels) : "Default"}
                  accessibilityState={{ checked: active }}
                  onPress={() => onSelect(level)}
                  style={styles.sliderStopHit}
                >
                  {active ? (
                    <View style={[styles.sliderThumb, { backgroundColor: theme.background, borderColor: theme.mark }]} />
                  ) : (
                    <View style={[styles.sliderTick, { backgroundColor: covered ? "#ffffff" : theme.muted }]} />
                  )}
                </Pressable>
              )
            })}
          </View>
        </View>
      )}
    </View>
  )
}

export { BottomSheet as SheetModal }

const styles = StyleSheet.create({
  pillsScroll: { flexGrow: 0, marginBottom: 8 },
  pillsRow: { paddingHorizontal: 16, gap: 6, alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
  },
  pillText: { fontSize: 13.5, lineHeight: 18, fontWeight: "500", maxWidth: 160 },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.4 },
  sheetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  sheetRowMain: { flex: 1, minWidth: 0, gap: 2 },
  sheetRowTitle: { fontSize: 15, lineHeight: 20, fontWeight: "500" },
  sheetRowDesc: { fontSize: 12.5, lineHeight: 17 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 4,
    marginBottom: 8,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: 14.5, paddingVertical: 0 },
  agentTabs: { gap: 6, paddingHorizontal: 6, paddingBottom: 8, alignItems: "flex-start" },
  agentTab: {
    minWidth: 42,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  agentTabCaption: { fontSize: 10.5, lineHeight: 13, fontWeight: "500", maxWidth: 60 },
  groupHeading: { fontSize: 12, lineHeight: 16, fontWeight: "600", paddingHorizontal: 12, paddingTop: 2, paddingBottom: 4 },
  effortSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 8,
    paddingTop: 12,
    paddingHorizontal: 10,
    paddingBottom: 6,
    gap: 10,
  },
  effortHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 },
  effortHeading: { fontSize: 13.5, lineHeight: 18 },
  effortValue: { fontSize: 13.5, lineHeight: 18, fontWeight: "600" },
  sliderTrack: { height: 26, borderRadius: 8, justifyContent: "center", overflow: "visible" },
  sliderFill: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 8 },
  sliderStops: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4 },
  sliderStopHit: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  sliderTick: { width: 2.5, height: 7, borderRadius: 2 },
  sliderThumb: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5 },
  emptySheet: { padding: 20, textAlign: "center", fontSize: 14 },
})
