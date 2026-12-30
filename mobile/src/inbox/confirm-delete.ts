import { Alert } from "react-native"
import type { InboxChat } from "@/hub"

export function confirmDelete(chat: InboxChat, onDelete: () => void, onCancel?: () => void) {
  Alert.alert("Delete this chat?", `“${chat.title}” will be removed on every device.`, [
    { text: "Cancel", style: "cancel", onPress: onCancel },
    { text: "Delete", style: "destructive", onPress: onDelete },
  ])
}
