import { Stack, useLocalSearchParams } from "expo-router"
import { DelegationScreen } from "@/chat/delegation-screen"

export default function DelegationRoute() {
  const { id, parentId } = useLocalSearchParams<{ id: string; parentId?: string }>()
  return (
    <>
      <Stack.Screen.Title>Delegation</Stack.Screen.Title>
      <DelegationScreen childChatId={id} parentChatId={parentId} />
    </>
  )
}
