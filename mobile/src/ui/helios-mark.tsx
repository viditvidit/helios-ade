import { Text, View } from "react-native"
import Svg, { Rect } from "react-native-svg"
import { useTheme } from "./theme"

// The five blocks of the desktop's HeliosMark, used for live work.
const blocks = [[33, 34, 23], [77, 34, 23], [55, 54, 20], [33, 71, 23], [77, 71, 23]]

export function HeliosTitle() {
  const theme = useTheme()
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="Helios" style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      <HeliosMark size={24} />
      <Text numberOfLines={1} style={{ fontSize: 21, fontWeight: "700", letterSpacing: -0.5, color: theme.foreground }}>Helios</Text>
    </View>
  )
}

export function HeliosMark({ size = 20, color }: { size?: number; color?: string }) {
  const { mark } = useTheme()
  return (
    <Svg width={size} height={size} viewBox="28 28 72 72">
      {blocks.map(([x, y, height]) => <Rect key={`${x}-${y}`} x={x} y={y} width={18} height={height} fill={color ?? mark} />)}
    </Svg>
  )
}
