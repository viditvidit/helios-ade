import type { PropsWithChildren, ReactNode } from "react"
import { View } from "react-native"
import { KeyboardStickyView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useTheme } from "./theme"

/** Floats its children above the bottom safe area and follows the keyboard. `above` spans the full width over them. */
export function FloatingBar({ above, children }: PropsWithChildren<{ above?: ReactNode }>) {
  const { background } = useTheme()
  const bottom = Math.max(useSafeAreaInsets().bottom, 12)
  return (
    <KeyboardStickyView offset={{ closed: 0, opened: bottom - 10 }} pointerEvents="box-none"
      style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingBottom: bottom }}>
      <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: -24, bottom: 0, experimental_backgroundImage: `linear-gradient(to bottom, ${background}00, ${background} 85%)` }} />
      {above}
      <View pointerEvents="box-none" style={{ paddingHorizontal: 16 }}>{children}</View>
    </KeyboardStickyView>
  )
}
