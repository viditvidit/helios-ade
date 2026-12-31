import type { ReactNode } from "react"
import { Pressable, ScrollView, Text } from "react-native"
import { useTheme } from "./theme"

export type PillItem = { id: string; name: string; icon?: ReactNode; disabled?: boolean; hint?: string }

/** One row of choices that scrolls sideways. The selected one is filled. */
export function PillTabs({ label, items, selected, onSelect }: { label: string; items: PillItem[]; selected?: string; onSelect: (id: string) => void }) {
  const theme = useTheme()
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityLabel={label}
      style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 12, gap: 4 }}>
      {items.map(item => {
        const active = item.id === selected
        return (
          <Pressable key={item.id} disabled={item.disabled} onPress={() => onSelect(item.id)} accessibilityRole="tab"
            accessibilityState={{ selected: active, disabled: item.disabled }} accessibilityHint={item.hint}
            style={({ pressed }) => ({
              flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44, paddingHorizontal: 16, borderRadius: 22,
              backgroundColor: active ? theme.secondary : "transparent", opacity: item.disabled ? 0.45 : pressed ? 0.6 : 1,
            })}>
            {item.icon}
            <Text style={{ fontSize: 16, color: active ? theme.foreground : theme.muted }}>{item.name}</Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}
