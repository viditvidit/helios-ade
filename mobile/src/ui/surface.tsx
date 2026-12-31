import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect"
import { View, type ViewProps } from "react-native"
import { useTheme } from "./theme"

/** Floating chrome such as the composer: Liquid Glass where iOS has it, a solid bordered surface elsewhere. */
export function Surface({ style, ...props }: ViewProps) {
  const theme = useTheme()
  if (isLiquidGlassAvailable()) return <GlassView {...props} style={style} />
  return <View {...props} style={[{ backgroundColor: theme.secondary, borderWidth: 1, borderColor: theme.border }, style]} />
}
