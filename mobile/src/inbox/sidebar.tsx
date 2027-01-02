import { Add01Icon, Settings01Icon, SidebarLeftIcon } from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react-native"
import { useGlobalSearchParams, usePathname, useRouter } from "expo-router"
import { useCallback, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { loadedChat, useInbox } from "@/hub"
import { HeliosTitle } from "@/ui/helios-mark"
import { Icon } from "@/ui/icon"
import { setSidebar, sidebarWidth } from "@/ui/panes"
import { useTheme } from "@/ui/theme"
import { InboxList } from "./inbox-list"

/** The chat list beside the open chat, on windows wide enough for both. */
export function Sidebar() {
  const theme = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const inbox = useInbox()
  const pathname = usePathname()
  const { id } = useGlobalSearchParams<{ id?: string }>()
  const [computerId, setComputerId] = useState<string>()
  const chatId = pathname.startsWith("/chat/") ? id : undefined
  const selected = chatId && (loadedChat(chatId)?.parentId ?? chatId)

  // A chat from the list takes the place of whatever was open, instead of piling up behind it.
  const openChat = useCallback((next: string) => {
    if (next === chatId) return
    if (router.canDismiss()) router.dismissAll()
    router.push(`/chat/${next}`)
  }, [chatId, router])

  return (
    <View style={[styles.root, { borderColor: theme.border, backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <View style={{ flex: 1, paddingLeft: 10 }}><HeliosTitle /></View>
        <HeaderButton label="Hide sidebar" icon={SidebarLeftIcon} onPress={() => setSidebar(false)} />
        <HeaderButton label="Settings" icon={Settings01Icon} onPress={() => { if (pathname !== "/settings") router.push("/settings") }} />
      </View>
      {inbox.projects.length > 0 && inbox.computers.length > 0 && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: "/new", params: computerId ? { computer: computerId } : {} })}
          style={({ pressed }) => [styles.newChat, pressed && { backgroundColor: theme.secondary }]}
        >
          <Icon icon={Add01Icon} size={19} color="muted" />
          <Text style={[styles.newChatText, { color: theme.foreground }]}>New chat</Text>
        </Pressable>
      )}
      <InboxList grouped onComputerChange={setComputerId} selected={selected} onOpen={openChat} bottomInset={insets.bottom + 12} />
    </View>
  )
}

function HeaderButton({ label, icon, onPress }: { label: string; icon: IconSvgElement; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.button, pressed && { backgroundColor: theme.secondary }]}>
      <Icon icon={icon} size={21} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { width: sidebarWidth, borderRightWidth: StyleSheet.hairlineWidth },
  // Level with the navigation bar beside it, which keeps the same place at every window size.
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 44, marginTop: 25, paddingHorizontal: 9 },
  button: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  newChat: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, marginHorizontal: 9, marginTop: 6, paddingHorizontal: 11, borderRadius: 12, borderCurve: "continuous" },
  newChatText: { fontSize: 16.5, fontWeight: "500" },
})
