import { Search01Icon } from "@hugeicons/core-free-icons"
import { participantDisplayLabel, type ProviderKind } from "@helios/shared/runtime"
import * as Haptics from "expo-haptics"
import { useMemo, useState } from "react"
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import Animated, { cubicBezier, useReducedMotion } from "react-native-reanimated"
import type { Model } from "@/hub"
import { AgentIcon } from "@/ui/agent-icon"
import { Icon } from "@/ui/icon"
import { PillTabs } from "@/ui/pill-tabs"
import { SheetButton, SheetRow } from "@/ui/sheet-row"
import { useTheme } from "@/ui/theme"
import { formatEffort, type ChatControlsState } from "./composer-controls"

const providerOrder: ProviderKind[] = ["codex", "claude", "cursor", "antigravity", "acp"]

function modelAccount(model: Model) {
  return model.id.includes("/") ? model.id.split("/", 1)[0] : ""
}

const agentName = (model: Model) => model.provider ?? participantDisplayLabel(undefined, model.providerKind ?? "codex")

function tick() {
  if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
}

/** Fills a tall sheet: search and accounts stay on top, reasoning effort and Done stay at the bottom, and the models scroll between them. */
export function ModelPicker({ controls, onDone }: { controls: ChatControlsState; onDone: () => void }) {
  const theme = useTheme()
  const { models, model: selectedModel, reasoningEffort } = controls
  const [tabKey, setTabKey] = useState<string>()
  const [query, setQuery] = useState("")
  const needle = query.trim().toLowerCase()

  const tabs = useMemo(() => providerOrder.flatMap(agent => {
    const accounts = new Map<string, Model[]>()
    for (const item of models) {
      if ((item.providerKind ?? "codex") !== agent) continue
      const account = modelAccount(item)
      const list = accounts.get(account)
      if (list) list.push(item)
      else accounts.set(account, [item])
    }
    return Array.from(accounts, ([account, entries]) => ({
      key: `${agent}/${account}`,
      agent,
      identity: entries[0].agentId ?? entries[0].provider,
      // Several accounts of one agent need their own names.
      name: accounts.size > 1 || agent === "acp" ? agentName(entries[0]) : participantDisplayLabel(undefined, agent),
      models: entries,
    }))
  }), [models])

  const activeTab = tabs.find(tab => tab.key === tabKey) ?? tabs.find(tab => tab.models.some(item => item.id === selectedModel?.id)) ?? tabs[0]
  const listed = needle
    ? models.filter(item => `${item.name} ${agentName(item)} ${participantDisplayLabel(undefined, item.providerKind ?? "codex")}`.toLowerCase().includes(needle))
    : activeTab?.models ?? []

  const supported = selectedModel?.reasoningEfforts ?? []
  const modelDefault = selectedModel?.defaultReasoningEffort
  const efforts: readonly (string | undefined)[] = !supported.length || (modelDefault && supported.includes(modelDefault)) ? supported : [undefined, ...supported]

  return (
    <View style={styles.root}>
      <View style={[styles.search, { backgroundColor: theme.secondary }]}>
        <Icon icon={Search01Icon} size={18} color="muted" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={controls.computer ? `Search models on ${controls.computer.name}` : "Search models"}
          placeholderTextColor={theme.muted}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search models"
          selectionColor={theme.mark}
          style={[styles.searchInput, { color: theme.foreground }]}
        />
      </View>
      {!needle && tabs.length > 1 && (
        <View style={styles.tabs}>
          <PillTabs
            label="Agent accounts"
            selected={activeTab?.key}
            onSelect={setTabKey}
            items={tabs.map(tab => ({ id: tab.key, name: tab.name, icon: <AgentIcon agent={tab.agent} identity={tab.identity} size={18} /> }))}
          />
        </View>
      )}
      <FlatList
        data={listed}
        keyExtractor={item => item.id}
        // Rows read the current selection and effort.
        extraData={`${selectedModel?.id}:${reasoningEffort}`}
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item }) => (
          <SheetRow
            title={item.name}
            subtitle={needle ? agentName(item) : undefined}
            icon={needle ? <AgentIcon agent={item.providerKind ?? "codex"} identity={item.agentId ?? item.provider} size={21} /> : undefined}
            selected={item.id === selectedModel?.id}
            onPress={() => {
              tick()
              controls.selectModel(item.id)
              if (!item.reasoningEfforts?.length) onDone()
            }}
          />
        )}
        ListEmptyComponent={(
          <Text style={[styles.empty, { color: theme.muted }]}>
            {models.length ? `No models match “${query.trim()}”.` : "No connected agents on this computer."}
          </Text>
        )}
      />
      <View style={styles.footer}>
        {efforts.length > 1 && (
          <ReasoningSlider
            options={efforts}
            index={Math.max(0, efforts.indexOf(reasoningEffort))}
            labels={selectedModel?.reasoningEffortLabels}
            onSelect={effort => { tick(); controls.selectEffort(effort) }}
          />
        )}
        <SheetButton label="Done" onPress={onDone} />
      </View>
    </View>
  )
}

function ReasoningSlider({ options, index, labels, onSelect }: {
  options: readonly (string | undefined)[]
  index: number
  labels?: Record<string, string>
  onSelect: (effort?: string) => void
}) {
  const theme = useTheme()
  const name = (level?: string) => formatEffort(level, labels) ?? "Default"
  const position = `${(index / (options.length - 1)) * 100}%` as const
  const transitionDuration = useReducedMotion() ? 0 : 160

  return (
    <View style={styles.effort}>
      <View style={styles.effortHeader}>
        <Text style={[styles.effortLabel, { color: theme.muted }]}>Reasoning effort</Text>
        <Text style={[styles.effortLabel, styles.effortValue, { color: theme.foreground }]}>{name(options[index])}</Text>
      </View>
      <View style={styles.sliderHit}>
        <View style={[styles.sliderTrack, { backgroundColor: theme.secondary }]}>
          <Animated.View style={[styles.sliderFill, { width: position, backgroundColor: theme.mark, transitionProperty: "width", transitionDuration, transitionTimingFunction: slide }]} />
        </View>
        {options.map((level, stop) => (
          <Pressable
            key={level ?? "default"}
            accessibilityRole="radio"
            accessibilityLabel={name(level)}
            accessibilityState={{ checked: stop === index }}
            onPress={() => onSelect(level)}
            style={styles.sliderStop}
          >
            <View style={[styles.sliderTick, { backgroundColor: stop < index ? theme.background : theme.muted }]} />
          </Pressable>
        ))}
        <View pointerEvents="none" style={styles.sliderRail}>
          <Animated.View style={[styles.sliderThumb, { left: position, backgroundColor: theme.foreground, transitionProperty: "left", transitionDuration, transitionTimingFunction: slide }]} />
        </View>
      </View>
    </View>
  )
}

/** The desktop slider's curve. */
const slide = cubicBezier(0.2, 0, 0, 1)

const styles = StyleSheet.create({
  root: { flex: 1 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, height: 46, marginHorizontal: 20, paddingHorizontal: 16, borderRadius: 23, borderCurve: "continuous" },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 0 },
  tabs: { paddingTop: 10 },
  list: { flex: 1, marginTop: 6 },
  empty: { fontSize: 15, lineHeight: 22, textAlign: "center", padding: 28 },
  footer: { gap: 14, paddingTop: 12 },
  effort: { gap: 4, paddingHorizontal: 22 },
  effortHeader: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  effortLabel: { fontSize: 15, lineHeight: 22 },
  effortValue: { fontWeight: "500" },
  // The fill ends under the thumb. Stops keep a 44pt target over the thinner track.
  sliderHit: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sliderTrack: { position: "absolute", left: 0, right: 0, height: 28, borderRadius: 14, overflow: "hidden", paddingHorizontal: 14 },
  sliderFill: { boxSizing: "content-box", height: 28, marginLeft: -14, paddingRight: 28, borderRadius: 14 },
  sliderStop: { width: 28, height: 44, alignItems: "center", justifyContent: "center" },
  // As wide as the thumb can travel, so the thumb's position is a plain percentage.
  sliderRail: { position: "absolute", left: 2, right: 26, top: 10, height: 24 },
  sliderThumb: { position: "absolute", width: 24, height: 24, borderRadius: 12 },
  sliderTick: { width: 4, height: 4, borderRadius: 2 },
})
