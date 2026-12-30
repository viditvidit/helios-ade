import * as Haptics from "expo-haptics"
import { useEffect, useRef, useState } from "react"
import { ScrollView, StyleSheet, Text, View } from "react-native"
import { errorMessage } from "@/pairing/pair-link"
import { PillTabs } from "@/ui/pill-tabs"
import { SheetButton, SheetRow } from "@/ui/sheet-row"
import { useTheme } from "@/ui/theme"
import { DynamicIsland, LockScreenCard, type IslandSize } from "./preview"
import { activityExamples, activityRun, type ActivityState } from "./state"
import { endExample, exampleRunning, liveActivitiesAvailable, showExample } from "./live-activity"

const sizes: { id: IslandSize; name: string }[] = [{ id: "compact", name: "Compact" }, { id: "expanded", name: "Expanded" }, { id: "minimal", name: "Minimal" }]
const stepMs = 4_000

/** Starts, updates and ends a real Live Activity with sample content. Where the app can't, it draws the state instead. */
export function LiveActivityExamples() {
  const theme = useTheme()
  const [state, setState] = useState<ActivityState>(() => activityExamples()[0].state)
  const [selected, setSelected] = useState<string>()
  const [size, setSize] = useState<IslandSize>("compact")
  const [running, setRunning] = useState(exampleRunning)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState<string>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  function stopRun() {
    clearTimeout(timer.current)
    setPlaying(false)
  }

  function show(next: ActivityState) {
    setState(next)
    setError(undefined)
    if (!liveActivitiesAvailable) return
    showExample(next).then(() => setRunning(true), problem => {
      stopRun()
      setRunning(exampleRunning())
      setError(errorMessage(problem, "Couldn’t start the Live Activity."))
    })
  }

  function trigger(name: string) {
    if (process.env.EXPO_OS === "ios") void Haptics.selectionAsync().catch(() => {})
    stopRun()
    setSelected(name)
    // Fresh times, so a timer never starts hours ahead on a page left open.
    const example = activityExamples().find(item => item.name === name)
    if (example) show(example.state)
  }

  function play() {
    stopRun()
    setSelected(undefined)
    setPlaying(true)
    const steps = activityRun()
    const step = (index: number) => {
      if (index + 1 < steps.length) timer.current = setTimeout(() => step(index + 1), stepMs)
      else setPlaying(false)
      show({ ...steps[index], updatedAt: Date.now() })
    }
    step(0)
  }

  function end() {
    stopRun()
    setSelected(undefined)
    setRunning(false)
    void endExample()
  }

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={styles.container}>
      <Text accessibilityRole={error ? "alert" : "text"} style={[styles.note, { color: error ? theme.destructive : liveActivitiesAvailable ? theme.muted : theme.foreground }]}>
        {error ?? (liveActivitiesAvailable
          ? "Tap a state to start it, then go to the Home Screen or lock the phone. To watch a full run, swipe down from the top of the screen while it plays. iOS pauses Helios once you leave it."
          : "Expo Go can’t start Live Activities, so these only change the preview. To start real ones, run “npx expo run:ios” in the mobile folder and open this page in the Helios app it installs.")}
      </Text>
      {!liveActivitiesAvailable && <>
        <View style={styles.stage}>
          <DynamicIsland state={state} size={size} />
          <View style={styles.space} />
          <LockScreenCard state={state} />
        </View>
        <PillTabs label="Dynamic Island size" items={sizes} selected={size} onSelect={id => setSize(id as IslandSize)} />
      </>}
      <SheetButton label={playing ? "Restart the run" : "Play a full run"} onPress={play} />
      {running && <SheetButton label="End Live Activity" quiet onPress={end} />}
      <View>
        {activityExamples().map(({ name }) => <SheetRow key={name} title={name} selected={name === selected} onPress={() => trigger(name)} />)}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { paddingTop: 12, paddingBottom: 40, gap: 12 },
  stage: {
    minHeight: 400, marginHorizontal: 16, paddingHorizontal: 12, paddingTop: 14, paddingBottom: 16, alignItems: "center", borderRadius: 36, borderCurve: "continuous",
    experimental_backgroundImage: "linear-gradient(to bottom, #4a74b8, #c9d8ee)",
  },
  space: { flex: 1, minHeight: 32 },
  note: { fontSize: 15, lineHeight: 21, paddingHorizontal: 22 },
})
