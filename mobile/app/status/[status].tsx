import { useLocalSearchParams } from "expo-router"
import type { TileStatus } from "@/hub"
import { StatusScreen } from "@/inbox/status-screen"

export default function Status() {
  const { status, computer } = useLocalSearchParams<{ status: TileStatus; computer?: string }>()
  return <StatusScreen status={status} computerId={computer} />
}
