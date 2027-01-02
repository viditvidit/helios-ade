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
  const dark: Palette = { background: "#171717", foreground: "#ededed", secondary: "#2b2b2b", muted: "#a3a3a3", attention: "#f1c658", success: "#83d9a2", additions: "#43e88a", deletions: "#ff757d", mark: "#E9AE31" }
  const light: Palette = { background: "#ffffff", foreground: "#171717", secondary: "#f2f2f2", muted: "#555555", attention: "#b04900", success: "#146438", additions: "#006c38", deletions: "#c21b37", mark: "#BC790C" }
  // 66 px PNGs of the built-in agents, the same as logos.ts. Written here because a personal install has no folder the app and the activity share.
  const logos: Record<ActivityAgent, string> = {
    codex: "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",
    cursor: "iVBORw0KGgoAAAANSUhEUgAAAEIAAABCCAYAAADjVADoAAAAAXNSR0IArs4c6QAAADhlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAAqACAAQAAAABAAAAQqADAAQAAAABAAAAQgAAAADLZaMtAAAIJUlEQVR4AeVbW2wUVRg+Z2Z32tJCW2lT6F663RuYyOUFMCbK5UENGI0oL4okRlETCC03LQheQhHQAm1iAoqJUYgPEjQaYvQF4UGDJmgEE6DdXugFbMQiFah0d+f4nZals7O3mdnZbSdOsplz+//z/d+e858z50LJOD1eb3mpKJZso4Q8zyEwQj6ORm80dnRcuz4ekIAj748Q9LlfZJQ1UkorlbUzxv6kjG5rbe/+COmyMi/X4bwS4fc7FwqUthBC56Q3jP0mM1YXCvWeSl/OvNy8EOHxTPNINuldQskKXdAZOTocGX61q+uPLl1yBgrnlIiqqqriKVOkBsLoJkpJoQF8hDHyL6GsaXBweHd/f/9NIzq0yOSKCIpu8Ax8wB5KqEMLkExlGGF98CGvobt8hrLwreY+phMRrHXOZyJtAQn3mwt1VBvIOE2jrK61s/dnM/WbRkRNTcV0SSrahf9qFUgwTW8yY0EGg7/5dHh4aMulS1evJCujNy1rwH4/KRCIewP68VaMBiV6AWRXnt2A/3lHJt37QiFyOxtdWRER9DmfJIKwFwBqswFhgmwnkeWNre29XxrVZYgIr9c5yyYIzWieS4xWnBM5Rk5EZLm+o6P3nF79uohwOBxTJxUJO1DJS3ADot7K8lEe7iOKej68NSRv7+vr+0trnVqNsQV8zrWSXfwCBDyIn6C1gnyX49jwmyfZhNX3lE8eGrg2eAYYMk7XM7YIv9/1CBTvR8F7822UGfVhwnEerWR9KNTzXTp9KYmAHwiIgrAPA+Fj6RRYJQ8D7vGoLG+A/2hLhjmBCI+HFNrtrh2YEdZBwJ5MyMJpYcxQW8Lhnu1dXZi6K54EH1FZ4foAXWENyiTkKeSsGhTxBz8gCFOqBwYGv1YaYVNGeBhd4fFYmsxIA8JZTVRiusb/zSrhRTcDhx02PoH3C0pMCUSAioJYAUrYEhKO1LddunI+lmbldzDgWja6FkIltR1ph0F0kYepZDuLobPZ7XaXq4WtFA8EXA+NkpAcdVoiRkWojQpCXWEBa4OyV5BmRd8BO/nKWOpHAxExYToVjuZA0O/61edzLI6lWuEd8LlXY3icmw6rDiLuqKF0liiIJ9A6jtXUVNWmUz4R8vhqOb6Md2TCop+IGB+ELpfsBecx89xZWVmZ58/vTGaN5duEkjfh6+JWy8dyx0KGieAqMAwVYEjaWl5W1Iol+lU8aUz1+Ie8XkcQINdqQZIVEYoKphOBfILuctrvd+RkiU5Rl+agKIr7UVjT7NgsIkbAwZnOp0T4Meh3Hw46naYs2mq2WlUw6HUuRfNcqkpOGTWVCF4L+iP4ICtJEb0Y8Lle9+DbJWXtucuwE3Fk5UxzDaYTMVYzLcbKQKNkd8OhOp4eS899CA6c+4WZemrKIRF3YXgEKh4N+F0ng7WOOXdTcxSorq6uQJN8Q6/6fBAxggk9ZiEThV/gUA/6/dMyDmd6DYmVLy627UTnLIvFtb7zRgQHBDIE/FsvUyK1ofmuR5Imj67VmNpa52zsEcZ9VWqVzSsRMVD4x0ox/9gXDLjPeb2uebH0bN+20R02Q99C40KEwuAZAP+VIm44yB0yWtwiowrGmwiOe7pR8DE5PkTDIb8Xixt5TwQijOCOk7GLro1I8MQl6oxYngiXy1WNXZYtOu1OKJ5kqS6hzIROKCqgewCwOFuQlm4RAY9zAZbnn82WBC5v5RZBsR7dgnkJvq2yfyxLBNY/noP5C7KnYFSDJbvGyIqYwHaZRQLXY0kiSksL+emc6v81EXzBGH5hg5kkcF2W8xGSJDXBO97djTOLEEt1Db6fgtaw3CzjlXqsRISI8xrNSvBmhi1DBBZ0VsNBzjbTeKWuJESwCXcMwOMpK4NfyLhbpTQsfZgNq/MTiMARm7gDFGqB8YjbxZK30BoqzKobNiasgSQQEY70rMH8vQmVhs2qOBs9Hk/1TCzw8RM8Zjz86FATt1GtLIEIfraora1ncyQavQ8n0r5RC+Q7Ltn4bhXNepjntnCbuG3cRrUdGT9YfD7no/DWfOtM1z6BuqJ08da27qQ4Al7HMiqKx9PJasi7gNN069vbe79NVzYpgCQCNr/fvRaFsbOsf6k8ib64pBRE2HEW43d8XAbjCmuMwA/8jVbwdijU/T5EIpnEErpGCoEIFDbfvBUJMJkdvHPMN0VRc5KDPtc6IyRwbBwjx8oxA01GEjhirS0izjq+f2AXRw6lL47LMBhRtwi+AcT3PtD6SnWpZOT7cFSu7+zsPatLDoW1tog4vbyi1lD3EkZkvqfZGZdpSkTiu1V6SOjkWDgmIyRwyIZahNLW0YsrWEWmfAHV2MUVZYsIeBxziU04w3fFlPUkD/OLK2SXTHr2juvFFSU4vpqMhdTdGKdXwghdBMcREXCdwocVjgKmfuAHGMocGbrNGnp6ei6nLqk9RxdgLWqNXG6LEYGRaQU2Rz9PVw+I/olG2LoJe7lNBR7XHR0rBSrsRnfJuJLEifBgt0qyuS+gi9WodN2JsssykxtCob4jSMDIaO6joR8aqpAB8OHrg8NB/IM7MaYnzOTUWnEjYHMyErgs18F1cZ2QM50EjsX0rqE2kMf5lWi7DStLlDyVLF9mURfOXl2Ea5mkzAcJx8KR4U2WvxKtNIqHcTt4EY4DYJKjviTPriJN8XU5ckm+Hrd+T6p15CqelxahAi+MHAkWWGO88bwUu8pkuq2tvfsQIrJKLqdRQ4cqskTEBq5dPzN5inCIChK/OzED+oZwN+RAOPLPio7O/h8Qz4kfSIf7PzRXIdYw1hLrAAAAAElFTkSuQmCC",
    claude: "iVBORw0KGgoAAAANSUhEUgAAAEIAAABCCAYAAADjVADoAAAAAXNSR0IArs4c6QAAADhlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAAqACAAQAAAABAAAAQqADAAQAAAABAAAAQgAAAADLZaMtAAACO0lEQVR4Ae2Zv04CQRDGdw6ijSE2xsbGSuhsrTQmdrZiwwMYYyutWEJhjI0vQAP2JsZCfQQL/xVWVsZCQyzUEMYht3uweOydkEtAPxKyO/vN7ez9dvZu704p/EAABEAABEAABEAABEAABEAABBIjQFE93+xuLHrM01F+o6x7rdTrwkHt2jXGtEtsaymiQ/K85Si/UdbZ4wsZ36prjJ5L/E8aQOjZBgiAsBc+MgIZgYywCWgrch8RelRXIyuuslJV0+QxrStSO8ZOomTmIyZ1avqWXWGBFBWMPUg5PAhWj7lK/cwEvy/m52VQxkykZKLbXLkWxLwr5pdoyJC4WOqpAgiAsFctMgIZgYywCWiLHor5p1Cl0zijiCY75o9aQzE3ulqnxD/ZFznMbxLvPYhJlJF6+x/+Y/4U4SVc9FvTMug5l0MMLSN99B9EjA5+7eKDjg/bn0jneeJiqWcBIADCXpDICGQEMsImoK10+31CqKIb5ZF6TaqzLp8x0J7lPM9d44x8ipf3C5dENN4feJivspX6igsELpaaDkAAhL1QkBHICGSETUBb0a/zidrP8h9dR09IPVhScn9uyl6jaXSx02J399sS7cvoA5bDxfTPwRk6ch/Re7TsK2qyr8ib9hbzvnzXKBlb9C3Rj40tH2Mi7+HGt1/Zu5dh1drOlk+CGPJdo+QR7ZnjJWZd9g2bxo5TBjMbx/kv+wCEnl2AAAh7oSMjkBHICJsALBAAARAAARAAARAAARAAgSQIfANeh3RT35YFuQAAAABJRU5ErkJggg==",
    antigravity: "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",
  }
  const card = (state.colorScheme ?? environment.colorScheme) === "dark" ? dark : light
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
      {[[-22, -18.5, 23], [22, -18.5, 23], [0, 0, 20], [-22, 18.5, 23], [22, 18.5, 23]].map((block, index) => (
        <Rectangle key={index} modifiers={[foregroundStyle(colors.mark), frame({ width: (18 * size) / 72, height: (block[2] * size) / 72 }), offset({ x: (block[0] * size) / 72, y: (block[1] * size) / 72 })]} />
      ))}
    </ZStack>
  )
  const logo = (name: ActivityAgent | undefined, size: number, colors: Palette) => name
    ? <Image uiImage={`data:image/png;base64,${logos[name]}`} modifiers={[resizable(), renderingMode(name === "codex" || name === "cursor" ? "template" : "original"), foregroundStyle(colors.foreground), frame({ width: size, height: size })]} />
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
      <VStack alignment="leading" spacing={10} modifiers={[padding({ all: 16 }), background(card.background), activityBackgroundTint(card.background)]}>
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
