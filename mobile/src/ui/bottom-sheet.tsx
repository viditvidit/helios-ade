import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react"
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler"
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { useReducedMotion } from "@/ui/use-reduced-motion"

const closedOffset = 420

/** Fast swipe-down bottom card sheet using Reanimated + Gesture Handler (no sluggish native Modal fade). */
export function BottomSheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const reducedMotion = useReducedMotion()
  const [mounted, setMounted] = useState(visible)
  const translateY = useSharedValue(closedOffset)
  const backdrop = useSharedValue(0)

  const finishClose = useCallback(() => {
    setMounted(false)
  }, [])

  useEffect(() => {
    if (visible) {
      setMounted(true)
      if (reducedMotion) {
        translateY.value = 0
        backdrop.value = 1
      } else {
        translateY.value = closedOffset
        backdrop.value = 0
        translateY.value = withTiming(0, { duration: 170, easing: Easing.out(Easing.cubic) })
        backdrop.value = withTiming(1, { duration: 140, easing: Easing.out(Easing.quad) })
      }
      return
    }
    if (!mounted) return
    if (reducedMotion) {
      translateY.value = closedOffset
      backdrop.value = 0
      setMounted(false)
    } else {
      backdrop.value = withTiming(0, { duration: 120, easing: Easing.in(Easing.quad) })
      translateY.value = withTiming(
        closedOffset,
        { duration: 130, easing: Easing.in(Easing.cubic) },
        finished => { if (finished) runOnJS(finishClose)() },
      )
    }
  }, [backdrop, finishClose, mounted, reducedMotion, translateY, visible])

  const pan = useMemo(() => Gesture.Pan()
    .activeOffsetY(6)
    .onUpdate(event => {
      if (event.translationY > 0) {
        translateY.value = event.translationY
        backdrop.value = Math.max(0, 1 - event.translationY / 320)
      } else {
        translateY.value = event.translationY * 0.12
      }
    })
    .onEnd(event => {
      if (event.translationY > 60 || event.velocityY > 500) {
        runOnJS(onClose)()
      } else {
        translateY.value = withTiming(0, { duration: 140, easing: Easing.out(Easing.cubic) })
        backdrop.value = withTiming(1, { duration: 120 })
      }
    }), [backdrop, onClose, translateY])

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdrop.value,
  }))

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }))

  if (!mounted) return null

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={`Close ${title}`} />
        </Animated.View>
        <KeyboardAvoidingView
          behavior={process.env.EXPO_OS === "ios" ? "padding" : undefined}
          pointerEvents="box-none"
          style={styles.keyboardWrap}
        >
          <Animated.View
            style={[
              styles.sheet,
              { backgroundColor: theme.background, borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 16) },
              sheetStyle,
            ]}
          >
            <GestureDetector gesture={pan}>
              <View style={[styles.headerDrag, { borderBottomColor: theme.border }]}>
                <View style={styles.grabberRow}>
                  <View style={[styles.grabber, { backgroundColor: theme.border }]} />
                </View>
                <View style={styles.sheetHeader}>
                  <Text style={[styles.sheetTitle, { color: theme.foreground }]}>{title}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    hitSlop={10}
                    onPress={onClose}
                    style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
                  >
                    <Icon icon={Cancel01Icon} size={18} color="muted" />
                  </Pressable>
                </View>
              </View>
            </GestureDetector>
            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetBody}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.42)",
  },
  keyboardWrap: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderCurve: "continuous",
    borderTopWidth: StyleSheet.hairlineWidth,
    maxHeight: "78%",
    overflow: "hidden",
  },
  headerDrag: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  grabberRow: {
    alignItems: "center",
    paddingTop: 8,
    paddingBottom: 2,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 4,
    paddingBottom: 12,
  },
  sheetTitle: { fontSize: 16, lineHeight: 21, fontWeight: "600" },
  closeBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  sheetScroll: { flexGrow: 0 },
  sheetBody: { padding: 8, gap: 2 },
  pressed: { opacity: 0.65 },
})
