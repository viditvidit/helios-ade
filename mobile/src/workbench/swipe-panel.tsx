import { type ReactNode, useEffect, useMemo, useState } from "react"
import { Keyboard, StyleSheet, View } from "react-native"
import { Gesture, GestureDetector } from "react-native-gesture-handler"
import Animated, { Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated"
import { useTheme } from "@/ui/theme"

/** A panel right of its children that follows a left swipe in and a right swipe out. It covers them, or with `split` sits beside them. */
export function SwipePanel({ open, split, width: available, onOpenChange, panel, children }: {
  open: boolean
  split: boolean
  /** The width of the pane the two share. */
  width: number
  onOpenChange: (open: boolean) => void
  panel: ReactNode
  children: ReactNode
}) {
  const theme = useTheme()
  const width = split ? Math.min(420, available / 2) : available
  const reducedMotion = useReducedMotion()
  // 0 is closed and 1 is open.
  const progress = useSharedValue(open ? 1 : 0)
  // The panel loads its content once a swipe or the menu first needs it.
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)

  useEffect(() => {
    if (open && !split) Keyboard.dismiss()
    progress.value = withTiming(open ? 1 : 0, { duration: reducedMotion ? 0 : 240, easing: Easing.out(Easing.cubic) })
    // Only opening and closing animate the panel.
  }, [open, progress, reducedMotion])

  const pan = useMemo(() => {
    const settle = (next: boolean) => {
      "worklet"
      progress.value = withTiming(next ? 1 : 0, { duration: reducedMotion ? 0 : 200, easing: Easing.out(Easing.cubic) })
      if (next !== open) runOnJS(onOpenChange)(next)
    }
    // Just past a scroll view's own 10pt threshold, so wide tables, code and diagrams keep their sideways scrolling
    // while the transcript's vertical scrolling does not claim a slightly slanted swipe first.
    return Gesture.Pan()
      .activeOffsetX(open ? 12 : -12)
      .failOffsetX(open ? -16 : 16)
      .failOffsetY([-20, 20])
      .enableTrackpadTwoFingerGesture(true)
      .onStart(() => { if (!open) runOnJS(setMounted)(true) })
      .onUpdate(event => {
        progress.value = Math.min(1, Math.max(0, (open ? 1 : 0) - event.translationX / width))
      })
      .onEnd((event, success) => {
        if (!success) return settle(open)
        const flung = Math.abs(event.velocityX) > 500
        settle(flung ? event.velocityX < 0 : progress.value > (open ? 0.7 : 0.3))
      })
  }, [onOpenChange, open, progress, reducedMotion, width])

  const mainStyle = useAnimatedStyle(() => split ? { transform: [{ translateX: 0 }], opacity: 1 } : { transform: [{ translateX: -progress.value * width * 0.25 }], opacity: 1 - progress.value * 0.4 })
  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - progress.value) * width }] }))

  const covered = open && !split

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.root}>
        <Animated.View style={[styles.root, split && open && { marginRight: width }, mainStyle]} pointerEvents={covered ? "none" : "auto"} accessibilityElementsHidden={covered} importantForAccessibility={covered ? "no-hide-descendants" : "auto"}>
          {children}
        </Animated.View>
        <Animated.View style={[styles.panel, { width, backgroundColor: theme.background, borderColor: theme.border }, split && styles.divider, panelStyle]} accessibilityElementsHidden={!open} importantForAccessibility={open ? "auto" : "no-hide-descendants"}>
          {mounted && panel}
        </Animated.View>
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  panel: { position: "absolute", top: 0, bottom: 0, right: 0 },
  divider: { borderLeftWidth: StyleSheet.hairlineWidth },
})
