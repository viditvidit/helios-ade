import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"
import { usePathname } from "expo-router"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native"
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler"
import Animated, { Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"

type BottomSheetProps = {
  visible: boolean
  title: string
  onClose: () => void
  /** Runs once the sheet has left the screen. iOS cannot present a system picker before that. */
  onClosed?: () => void
  /** Shows a back button before the title. */
  onBack?: () => void
  /** Uses a fixed tall height and leaves scrolling to the children, so controls can stay pinned around a list. */
  fill?: boolean
  children: ReactNode
}

/** The app's one dialog: a card that rises from the bottom, dismissed by swiping down or tapping outside. */
export function BottomSheet(props: BottomSheetProps) {
  const [mounted, setMounted] = useState(props.visible)
  if (props.visible && !mounted) setMounted(true)

  // A link can open another screen beneath the sheet, which would otherwise stay on top of it.
  const pathname = usePathname()
  const openedAt = useRef(pathname)
  useEffect(() => {
    if (openedAt.current === pathname) return
    openedAt.current = pathname
    if (props.visible) props.onClose()
  }, [pathname, props.visible, props.onClose])

  const handleExited = () => {
    setMounted(false)
    if (process.env.EXPO_OS !== "ios") props.onClosed?.()
  }

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={props.onBack ?? props.onClose} onDismiss={props.onClosed}>
      {mounted && <SheetPanel {...props} onExited={handleExited} />}
    </Modal>
  )
}

function SheetPanel({ visible, title, onClose, onBack, fill, children, onExited }: BottomSheetProps & { onExited: () => void }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const reducedMotion = useReducedMotion()
  const translateY = useSharedValue(height)

  useEffect(() => {
    const target = visible ? 0 : height
    const finish = (finished?: boolean) => {
      "worklet"
      if (finished && target > 0) runOnJS(onExited)()
    }
    translateY.value = withTiming(target, {
      duration: reducedMotion ? 0 : visible ? 260 : 180,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
    }, finish)
    // Only opening and closing animate the sheet.
  }, [visible])

  const pan = useMemo(() => Gesture.Pan()
    .activeOffsetY(6)
    .onUpdate(event => { translateY.value = Math.max(0, event.translationY) })
    .onEnd(event => {
      if (event.translationY > 80 || event.velocityY > 600) runOnJS(onClose)()
      else translateY.value = withTiming(0, { duration: 160, easing: Easing.out(Easing.cubic) })
    }), [onClose, translateY])

  const backdropStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - translateY.value / (height * 0.6)) }))
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }))

  return (
    <GestureHandlerRootView style={styles.root}>
      <Animated.View style={[styles.backdrop, backdropStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${title}`} />
      </Animated.View>
      <KeyboardAvoidingView
        behavior={process.env.EXPO_OS === "ios" ? "padding" : undefined}
        pointerEvents="box-none"
        style={[styles.keyboardWrap, { paddingTop: insets.top + 8 }]}
      >
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            { backgroundColor: theme.card, paddingBottom: Math.max(insets.bottom, 16) },
            fill ? { height: height * 0.82 } : { maxHeight: height * 0.85 },
            sheetStyle,
          ]}
        >
          <GestureDetector gesture={pan}>
            <View>
              <View style={[styles.grabber, { backgroundColor: theme.muted }]} />
              <View style={styles.header}>
                {onBack && (
                  <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={onBack} style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
                    <Icon icon={ArrowLeft01Icon} size={22} />
                  </Pressable>
                )}
                <Text numberOfLines={2} accessibilityRole="header" style={[styles.title, { color: theme.foreground }]}>{title}</Text>
              </View>
            </View>
          </GestureDetector>
          {fill ? <View style={styles.fill}>{children}</View> : (
            <ScrollView style={styles.scroll} contentContainerStyle={styles.body} alwaysBounceVertical={false} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.55)" },
  keyboardWrap: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    flexShrink: 1,
    // On a wide window the sheet stays phone-sized and centered.
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  grabber: { width: 41, height: 5, borderRadius: 2.5, marginTop: 10, alignSelf: "center", opacity: 0.45 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 10 },
  back: { marginLeft: -6 },
  title: { flex: 1, fontSize: 21, lineHeight: 29, fontWeight: "600" },
  scroll: { flexGrow: 0 },
  body: { paddingBottom: 8 },
  fill: { flex: 1 },
  pressed: { opacity: 0.6 },
})
