import { useEffect, useMemo } from "react"
import { View } from "react-native"
import { Gesture, GestureDetector } from "react-native-gesture-handler"
import { runOnJS } from "react-native-reanimated"

let open: (() => void) | undefined

/** Opens the focused chat's workbench for swipes that start on `EdgeSwipe`. */
export function useEdgeSwipe(focused: boolean, onSwipe: () => void) {
  useEffect(() => {
    if (!focused) return
    open = onSwipe
    return () => { if (open === onSwipe) open = undefined }
  }, [focused, onSwipe])
}

const swiped = () => open?.()

/** The strip iPhone Duo keeps for the clock and camera. It lies outside the screens, so a swipe from the edge begins here. */
export function EdgeSwipe({ width }: { width: number }) {
  const pan = useMemo(() => Gesture.Pan().activeOffsetX(-12).failOffsetX(16).failOffsetY([-20, 20])
    .enableTrackpadTwoFingerGesture(true).onStart(() => { runOnJS(swiped)() }), [])
  return (
    <GestureDetector gesture={pan}>
      <View style={{ width }} />
    </GestureDetector>
  )
}
