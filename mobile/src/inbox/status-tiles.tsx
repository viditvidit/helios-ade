import { Activity01Icon, AlertCircleIcon, ArchiveIcon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons"
import { useRouter } from "expo-router"
import type { ReactNode } from "react"
import { Pressable, Text, View } from "react-native"
import type { TileStatus } from "@/hub"
import { Icon } from "@/ui/icon"
import { useTheme } from "@/ui/theme"
import { statusLabels, type InboxSection } from "./groups"

const tiles: { status: TileStatus; icon: ReactNode }[] = [
  { status: "attention", icon: <Icon icon={AlertCircleIcon} size={24} color="attention" /> },
  { status: "working", icon: <Icon icon={Activity01Icon} size={24} /> },
  { status: "review", icon: <Icon icon={CheckmarkCircle02Icon} size={24} color="success" /> },
  { status: "completed", icon: <Icon icon={ArchiveIcon} size={24} color="muted" /> },
]

/** Each tile opens the chats with that status. */
export function StatusTiles({ sections, computerId }: { sections: InboxSection[]; computerId?: string }) {
  const theme = useTheme()
  const router = useRouter()
  return (
    <View style={{ gap: 10, paddingHorizontal: 20, paddingTop: 14 }}>
      {[tiles.slice(0, 2), tiles.slice(2)].map(row => (
        <View key={row[0].status} style={{ flexDirection: "row", gap: 10 }}>
          {row.map(({ status, icon }) => {
            const count = sections.find(section => section.id === status)?.count ?? 0
            return (
              <Pressable key={status} accessibilityRole="button" accessibilityLabel={`${statusLabels[status]}, ${count}`}
                onPress={() => router.push({ pathname: "/status/[status]", params: { status, ...(computerId ? { computer: computerId } : {}) } })}
                style={({ pressed }) => ({ flex: 1, gap: 16, padding: 16, borderRadius: 20, borderCurve: "continuous", backgroundColor: theme.card, opacity: pressed ? 0.6 : 1 })}>
                {icon}
                <Text style={{ fontSize: 16, color: theme.foreground }}>
                  {statusLabels[status]}
                  {status !== "completed" && <Text style={{ color: theme.muted, fontVariant: ["tabular-nums"] }}>{`  ${count}`}</Text>}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ))}
    </View>
  )
}
