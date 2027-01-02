import { useState } from "react"
import { Pressable, Text, View } from "react-native"
import Animated from "react-native-reanimated"
import { useConnection, useInbox } from "@/hub"
import { useTheme } from "./theme"
import { useReducedMotion } from "./use-reduced-motion"

// Desktop loading order, clockwise from the top left, then the center.
const blocks = [[33, 34, 23], [77, 34, 23], [77, 71, 23], [33, 71, 23], [55, 54, 20]]
const gold = "linear-gradient(171.2deg, #FFE59A, #E9AE31 52%, #BC790C)"

export function HeliosTitle() {
  const theme = useTheme()
  const { chats } = useInbox()
  const working = useConnection().state === "live" && chats.some(chat => chat.status === "working")
  const [tap, setTap] = useState(0)
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Animate Helios logo" hitSlop={8} onPress={() => setTap(value => value + 1)} style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      <HeliosMark key={tap} size={24} working={working} once={tap > 0} />
      <Text numberOfLines={1} style={{ fontSize: 21, fontWeight: "700", letterSpacing: -0.5, color: theme.foreground }}>Helios</Text>
    </Pressable>
  )
}

export function HeliosMark({ size = 20, working = false, once = false }: { size?: number; working?: boolean; once?: boolean }) {
  const reduced = useReducedMotion()
  const animate = !reduced && (working || once)
  const repeat = working ? "infinite" : 1
  const unit = size / 72
  const pose = (y: number, scaleX: number, scaleY: number, opacity = 1) => ({
    transform: [{ translateY: y * unit }, { scaleX }, { scaleY }], opacity,
  })
  // One half of the desktop's repeating four-second animation.
  const rest = pose(0, 1, 1)
  const press = pose(1.85, 0.94, 0.88, 0.78)
  const bounce = {
    "0%": rest, "4.5%": press, "7.5%": press, "15%": pose(-2.8, 1.035, 1.075),
    "22%": pose(0.5, 0.99, 0.98), "32%": rest, "100%": rest,
  }
  const sweep = (x: number, opacity: number) => ({ transform: [{ translateX: x * unit }], opacity })
  const sheen = {
    "0%": sweep(0, 0), "7.5%": sweep(0, 0.08), "15%": sweep(26, 0.7),
    "22%": sweep(51, 0.35), "32%": sweep(86, 0), "100%": sweep(86, 0),
  }
  return (
    <View style={{ width: size, height: size, direction: "ltr" }}>
      {blocks.map(([x, y, height], order) => (
        <Animated.View key={order} style={{
          position: "absolute", left: (x - 28) * unit, top: (y - 28) * unit,
          width: 18 * unit, height: height * unit, overflow: "hidden",
          animationName: animate ? bounce : "none", animationDuration: 2000, animationDelay: order * (working ? 260 : 55),
          animationTimingFunction: "ease-in-out", animationIterationCount: repeat,
        }}>
          <View style={{
            position: "absolute", left: (33 - x) * unit, top: (34 - y) * unit,
            width: 62 * unit, height: 60 * unit, experimental_backgroundImage: gold,
          }} />
          {animate && (
            <Animated.View style={{
              position: "absolute", left: -47.62 * unit, top: -13.62 * unit, width: 44 * unit, height: 54 * unit,
              opacity: 0, experimental_backgroundImage: "linear-gradient(103.7deg, #FFF2C200, #FFF2C2, #FFF2C200)",
              animationName: sheen, animationDuration: 2000, animationDelay: order * (working ? 260 : 55),
              animationTimingFunction: "linear", animationIterationCount: repeat,
            }} />
          )}
        </Animated.View>
      ))}
    </View>
  )
}
