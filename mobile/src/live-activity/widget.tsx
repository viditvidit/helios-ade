// Import this only where the native module exists. Expo Go does not have it.
import { HStack, Image, Rectangle, Spacer, Text, VStack, ZStack } from "@expo/ui/swift-ui"
import {
  activityBackgroundTint, background, font, foregroundStyle, frame, layoutPriority, lineLimit, monospacedDigit, multilineTextAlignment,
  offset, padding, renderingMode, resizable, shapes, truncationMode,
} from "@expo/ui/swift-ui/modifiers"
import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets"
import type { ActivityAgent, ActivityKind, ActivityRow, ActivityState } from "./state"

// iOS runs this function on its own, outside the app. It cannot use anything declared in this file beyond the two imports above.
function HeliosActivity(state: ActivityState, environment: LiveActivityEnvironment) {
  "widget"

  type Palette = { background: string; foreground: string; secondary: string; muted: string; attention: string; success: string; additions: string; deletions: string; mark: string }
  // The values of src/ui/theme.ts. The Dynamic Island is always black.
  const dark: Palette = { background: "#171717", foreground: "#ededed", secondary: "#2b2b2b", muted: "#a3a3a3", attention: "#f1c658", success: "#83d9a2", additions: "#43e88a", deletions: "#ff757d", mark: "#759fe4" }
  const light: Palette = { background: "#ffffff", foreground: "#171717", secondary: "#f2f2f2", muted: "#555555", attention: "#b04900", success: "#146438", additions: "#006c38", deletions: "#c21b37", mark: "#4f7bc8" }
  const card = environment.colorScheme === "dark" ? dark : light
  const offline = Boolean(state.offline || environment.isStale) && state.kind !== "finished" && state.kind !== "failed" && state.kind !== "stopped"
  const labels: Record<ActivityKind, string> = { working: "Working", approval: "Needs approval", question: "Question", attention: "Needs you", finished: "Done", failed: "Failed", stopped: "Stopped" }
  const first = state.rows ? state.rows[0] : undefined
  const kind = state.kind === "several" ? (first ? first.kind : "working") : state.kind
  const agent = state.agent || (first && first.agent)
  const startedAt = state.startedAt || (first && first.startedAt)

  const label = (text: string, size: number, color: string, weight: "regular" | "medium" | "semibold" = "regular") => (
    <Text modifiers={[font({ size, weight }), foregroundStyle(color), lineLimit(1), truncationMode("tail")]}>{text}</Text>
  )
  const mark = (size: number, colors: Palette) => (
    <ZStack modifiers={[frame({ width: size, height: size })]}>
      {[[-22, -18.5, 23], [22, -18.5, 23], [0, 0, 20], [-22, 18.5, 23], [22, 18.5, 23]].map(([x, y, height], index) => (
        <Rectangle key={index} modifiers={[foregroundStyle(colors.mark), frame({ width: (18 * size) / 72, height: (height * size) / 72 }), offset({ x: (x * size) / 72, y: (y * size) / 72 })]} />
      ))}
    </ZStack>
  )
  const logo = (name: ActivityAgent | undefined, size: number, colors: Palette) => name && state.logos
    ? <Image uiImage={`${state.logos}agent-${name}.png`} modifiers={[resizable(), renderingMode(name === "codex" || name === "cursor" ? "template" : "original"), foregroundStyle(colors.foreground), frame({ width: size, height: size })]} />
    : <Image systemName="terminal" size={size * 0.75} color={colors.foreground} modifiers={[frame({ width: size, height: size })]} />
  // A running timer asks for all the width it can get.
  const timer = (from: number, size: number, color: string, width: number) => (
    <Text date={new Date(from)} dateStyle="timer" modifiers={[font({ size, weight: "medium" }), monospacedDigit(), foregroundStyle(color), multilineTextAlignment("trailing"), lineLimit(1), frame({ width, alignment: "trailing" })]} />
  )
  const symbol = (value: ActivityKind, size: number, colors: Palette) => (
    <Image
      systemName={offline ? "wifi.slash" : value === "finished" ? "checkmark.circle" : value === "failed" ? "exclamationmark.circle" : value === "stopped" ? "stop.circle" : "questionmark.circle"}
      size={size}
      color={offline || value === "stopped" ? colors.muted : value === "finished" ? colors.success : colors.attention}
    />
  )
  const lines = (colors: Palette) => (
    <HStack spacing={6}>
      {state.additions ? label(`+${state.additions}`, 13, colors.additions) : null}
      {state.deletions ? label(`−${state.deletions}`, 13, colors.deletions) : null}
    </HStack>
  )
  const pill = (text: string, colors: Palette, filled: boolean) => (
    <Text modifiers={[font({ size: 15, weight: "medium" }), foregroundStyle(filled ? colors.background : colors.foreground), padding({ horizontal: 16, vertical: 8 }), background(filled ? colors.foreground : colors.secondary, shapes.capsule())]}>{text}</Text>
  )

  const heading = (colors: Palette) => (
    <VStack alignment="leading" spacing={1}>
      {label(state.title, 17, colors.foreground, "semibold")}
      {state.subtitle ? label(state.subtitle, 13, colors.muted) : null}
    </VStack>
  )
  const files = (colors: Palette) => state.files ? label(state.files === 1 ? "1 file" : `${state.files} files`, 13, colors.muted) : null
  const status = (colors: Palette) => kind === "working" && !offline ? (startedAt ? timer(startedAt, 17, colors.muted, 72) : mark(18, colors)) : symbol(kind, 20, colors)
  const row = (item: ActivityRow, index: number, colors: Palette) => (
    <HStack key={index} spacing={10}>
      {logo(item.agent, 18, colors)}
      {label(item.title, 15, colors.foreground)}
      <Spacer />
      {item.kind === "working" && item.startedAt && !offline
        ? timer(item.startedAt, 14, colors.muted, 64)
        : label(labels[item.kind], 14, item.kind === "finished" ? colors.success : item.kind === "working" || item.kind === "stopped" ? colors.muted : colors.attention)}
    </HStack>
  )
  const body = (colors: Palette, island = false) => {
    if (offline) return (
      <HStack spacing={0}>
        <Text modifiers={[font({ size: 15 }), foregroundStyle(colors.muted), lineLimit(2)]}>
          <Text>{"Last update "}</Text>
          <Text date={new Date(state.updatedAt)} dateStyle="relative" />
          <Text>{" ago. Open Helios to reconnect."}</Text>
        </Text>
        <Spacer />
      </HStack>
    )
    if (state.kind === "several") return <VStack alignment="leading" spacing={9}>{(state.rows || []).map((item, index) => row(item, index, colors))}</VStack>
    if (state.kind === "working") return (
      <HStack spacing={8}>
        {mark(17, colors)}
        {label(state.text || "Working", 15, colors.foreground)}
        <Spacer />
        <HStack modifiers={[layoutPriority(1)]}>{lines(colors)}</HStack>
      </HStack>
    )
    if (state.kind === "approval") return (
      <HStack spacing={10}>
        {state.text
          ? <Text modifiers={[font({ size: 13, design: "monospaced" }), foregroundStyle(colors.foreground), lineLimit(1), truncationMode("tail"), padding({ horizontal: 12, vertical: 9 }), frame({ maxWidth: 1000, alignment: "leading" }), background(colors.secondary, shapes.roundedRectangle({ cornerRadius: 10 }))]}>{state.text}</Text>
          : <Spacer />}
        <HStack modifiers={[layoutPriority(1)]}>{pill("Review", colors, true)}</HStack>
      </HStack>
    )
    const counted = !island && Boolean(state.files || state.additions || state.deletions)
    return (
      <VStack alignment="leading" spacing={8}>
        {state.text ? (
          <HStack spacing={0}>
            <Text modifiers={[font({ size: 15 }), foregroundStyle(colors.foreground), lineLimit(2), multilineTextAlignment("leading")]}>{state.text}</Text>
            <Spacer />
          </HStack>
        ) : null}
        {counted ? (
          <HStack spacing={8}>
            {files(colors)}
            {lines(colors)}
            <Spacer />
            {pill("Review", colors, false)}
          </HStack>
        ) : null}
      </VStack>
    )
  }

  return {
    banner: (
      <VStack alignment="leading" spacing={10} modifiers={[padding({ all: 16 }), activityBackgroundTint(card.background)]}>
        <HStack spacing={state.kind === "several" ? 10 : 12}>
          {state.kind === "several" ? mark(18, card) : logo(state.agent, 26, card)}
          {heading(card)}
          <Spacer />
          {state.kind === "several" ? (offline ? symbol(kind, 20, card) : null) : status(card)}
        </HStack>
        {body(card)}
      </VStack>
    ),
    compactLeading: kind === "working" ? mark(18, dark) : logo(agent, 20, dark),
    compactTrailing: kind === "working" && startedAt && !offline ? timer(startedAt, 15, dark.foreground, 52) : kind === "working" && !offline ? logo(agent, 20, dark) : symbol(kind, 18, dark),
    minimal: kind === "working" && !offline ? mark(18, dark) : symbol(kind, 18, dark),
    // iOS puts the center region below the camera and these two beside it, so an icon here never lines up with a title there.
    // The text goes in the bottom region instead, on the same leading edge. iOS cuts the island off at 160 points.
    expandedLeading: (
      <HStack spacing={10} modifiers={[frame({ height: 26 }), padding({ leading: 6 })]}>
        {state.kind === "several" ? mark(18, dark) : logo(state.agent, 24, dark)}
        {state.kind === "several" ? label(state.title, 15, dark.foreground, "semibold") : null}
      </HStack>
    ),
    expandedTrailing: (
      <HStack modifiers={[frame({ height: 26 }), padding({ trailing: 6 })]}>
        {state.kind !== "several" ? status(dark) : offline ? symbol(kind, 20, dark) : state.subtitle ? label(state.subtitle, 13, dark.muted) : null}
      </HStack>
    ),
    expandedBottom: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ horizontal: 6 })]}>
        {state.kind === "several" ? null : (
          <HStack alignment="bottom" spacing={8}>
            {heading(dark)}
            <Spacer />
            {state.kind === "finished" || state.kind === "failed" || state.kind === "stopped" ? <HStack spacing={6} modifiers={[layoutPriority(1)]}>{files(dark)}{lines(dark)}</HStack> : null}
          </HStack>
        )}
        {body(dark, true)}
      </VStack>
    ),
  }
}

/** Real chats and examples stay apart, so ending one never touches the other. */
export const chatActivity = createLiveActivity<ActivityState>("HeliosChats", HeliosActivity)
export const exampleActivity = createLiveActivity<ActivityState>("HeliosExamples", HeliosActivity)
