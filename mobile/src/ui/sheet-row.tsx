import { ArrowRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import type { ReactNode } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { Icon, type ThemeColor } from "@/ui/icon"
import { useTheme } from "@/ui/theme"

type SheetRowProps = {
  title: string
  subtitle?: string
  subtitleColor?: ThemeColor
  icon?: ReactNode
  /** Quiet text at the trailing edge, such as the current choice. */
  value?: string
  trailing?: ReactNode
  /** Set on choices. The chosen one shows a check. */
  selected?: boolean
  chevron?: boolean
  disabled?: boolean
  onPress?: () => void
  accessibilityLabel?: string
}

/** One borderless row, shared by the bottom sheets and the workbench. Rows without `onPress` are plain details. */
export function SheetRow({ title, subtitle, subtitleColor = "muted", icon, value, trailing, selected, chevron, disabled, onPress, accessibilityLabel }: SheetRowProps) {
  const theme = useTheme()
  return (
    <Pressable
      accessible
      accessibilityRole={selected !== undefined ? "radio" : onPress ? "button" : "text"}
      accessibilityLabel={accessibilityLabel ?? [title, subtitle, value].filter(Boolean).join(", ")}
      accessibilityState={{ disabled, checked: selected }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        Boolean(subtitle) && styles.tall,
        disabled && styles.disabled,
        pressed && { backgroundColor: theme.secondary },
      ]}
    >
      {icon && <View style={styles.icon}>{icon}</View>}
      <View style={styles.main}>
        <Text numberOfLines={1} style={[styles.title, { color: theme.foreground }]}>{title}</Text>
        {Boolean(subtitle) && <Text numberOfLines={2} style={[styles.subtitle, { color: theme[subtitleColor] }]}>{subtitle}</Text>}
      </View>
      {Boolean(value) && <Text numberOfLines={1} style={[styles.value, { color: theme.muted }]}>{value}</Text>}
      {trailing}
      {selected && <Icon icon={Tick02Icon} size={19} />}
      {chevron && <Icon icon={ArrowRight01Icon} size={19} color="muted" />}
    </Pressable>
  )
}

/** The filled button that ends a sheet. */
export function SheetButton({ label, onPress, quiet }: { label: string; onPress: () => void; quiet?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: quiet ? theme.secondary : theme.foreground }, pressed && styles.pressed]}
    >
      <Text style={[styles.title, { color: quiet ? theme.foreground : theme.background }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    minHeight: 54,
    marginHorizontal: 11,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 14,
    borderCurve: "continuous",
  },
  tall: { minHeight: 68 },
  icon: { width: 24, alignItems: "center" },
  main: { flex: 1, minWidth: 96, gap: 2 },
  title: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  subtitle: { fontSize: 14, lineHeight: 20 },
  value: { flexShrink: 1, fontSize: 15, lineHeight: 22 },
  button: {
    minHeight: 52,
    marginHorizontal: 20,
    borderRadius: 26,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
})
