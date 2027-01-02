import { useState, type ReactNode } from "react"
import { Pressable, ScrollView, Text, type LayoutRectangle } from "react-native"
import Animated, { cubicBezier } from "react-native-reanimated"
import { useReducedMotion } from "./use-reduced-motion"
import { useTheme } from "./theme"

const slide = cubicBezier(0.2, 0, 0, 1)

export type PillItem = { id: string; name: string; icon?: ReactNode; disabled?: boolean; hint?: string }

/** One row of choices that scrolls sideways. The selected one is filled. */
export function PillTabs({ label, items, selected, onSelect, sliding = false }: { sliding?: boolean; label: string; items: PillItem[]; selected?: string; onSelect: (id: string) => void }) {
  const theme = useTheme()
  const reduced = useReducedMotion()
  const [frames, setFrames] = useState<Record<string, LayoutRectangle>>({})
  const pill = sliding && selected ? frames[selected] : undefined
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityLabel={label}
      style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 12, gap: 4 }}>
      {pill && (
        <Animated.View pointerEvents="none" style={{
          position: "absolute", left: 0, top: 0, width: pill.width, height: pill.height, borderRadius: pill.height / 2,
          transform: [{ translateX: pill.x }], backgroundColor: theme.secondary,
          transitionProperty: ["transform", "width"], transitionDuration: reduced ? 0 : 180, transitionTimingFunction: slide,
        }} />
      )}
      {items.map(item => {
        const active = item.id === selected
        return (
          <Pressable key={item.id} disabled={item.disabled} onPress={() => onSelect(item.id)} accessibilityRole="tab"
            onLayout={sliding ? event => {
              const frame = event.nativeEvent.layout
              setFrames(current => ({ ...current, [item.id]: frame }))
            } : undefined}
            accessibilityState={{ selected: active, disabled: item.disabled }} accessibilityHint={item.hint}
            style={({ pressed }) => ({
              flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44, paddingHorizontal: 16, borderRadius: 22,
              backgroundColor: active && !pill ? theme.secondary : "transparent", opacity: item.disabled ? 0.45 : pressed ? 0.6 : 1,
            })}>
            {item.icon}
            <Text style={{ fontSize: 16, color: active ? theme.foreground : theme.muted }}>{item.name}</Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}
