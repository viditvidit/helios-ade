import * as Linking from "expo-linking"
import { useEffect, useRef, useState } from "react"
import { Alert } from "react-native"
import { clearAllDrafts } from "@/chat/drafts"
import { hub, type Connection } from "@/hub"

export function isPairingLink(url: string): boolean {
  const trimmed = url.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === "helios:" && parsed.hostname === "pair"
  } catch {
    return false
  }
}

export function pairingLinkName(url: string): string | undefined {
  try {
    const name = new URL(url.trim()).searchParams.get("name")?.trim()
    return name || undefined
  } catch {
    return undefined
  }
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  return fallback
}

type PairLinkState = {
  busy: boolean
  error?: string
  clearError: () => void
}

let activeLinkListeners = new Set<() => void>()
let incomingPairState: { busy: boolean; error?: string } = { busy: false }

function publishIncoming(next: { busy: boolean; error?: string }) {
  incomingPairState = next
  for (const listener of activeLinkListeners) listener()
}

/** Exposes pairing progress/errors triggered by opening a `helios://pair` link while unpaired. */
export function useIncomingPairState(): PairLinkState {
  const [, bump] = useState(0)
  useEffect(() => {
    const listener = () => bump(value => value + 1)
    activeLinkListeners.add(listener)
    return () => { activeLinkListeners.delete(listener) }
  }, [])
  return {
    busy: incomingPairState.busy,
    error: incomingPairState.error,
    clearError: () => publishIncoming({ busy: incomingPairState.busy, error: undefined }),
  }
}

/**
 * Handles `helios://pair?...` deep links on cold start and while running.
 * Pairs immediately when unpaired; asks before replacing an existing computer.
 */
export function usePairLink(connection: Connection) {
  const connectionRef = useRef(connection)
  connectionRef.current = connection
  const handledUrlRef = useRef<string | null>(null)
  const pairingRef = useRef(false)

  useEffect(() => {
    async function runPair(url: string, replacing: boolean) {
      if (pairingRef.current) return
      pairingRef.current = true
      if (!replacing) publishIncoming({ busy: true, error: undefined })
      try {
        if (replacing) clearAllDrafts()
        await hub.pair(url)
        publishIncoming({ busy: false, error: undefined })
      } catch (error) {
        handledUrlRef.current = null
        const message = errorMessage(error, "Couldn’t pair with that link.")
        if (replacing) Alert.alert("Couldn’t pair", message)
        else publishIncoming({ busy: false, error: message })
      } finally {
        pairingRef.current = false
      }
    }

    function handleUrl(url: string | null | undefined) {
      if (!url || !isPairingLink(url)) return
      if (handledUrlRef.current === url) return
      handledUrlRef.current = url

      const current = connectionRef.current
      if (current.state === "unpaired") {
        void runPair(url, false)
        return
      }

      const incomingName = pairingLinkName(url) ?? "this computer"
      Alert.alert(
        `Pair with ${incomingName}?`,
        `This replaces ${current.hubName}. Saved chats, drafts and unsent messages from ${current.hubName} will be removed from this phone.`,
        [
          { text: "Cancel", style: "cancel", onPress: () => { handledUrlRef.current = null } },
          { text: "Replace", style: "destructive", onPress: () => { void runPair(url, true) } },
        ],
      )
    }

    void Linking.getInitialURL().then(handleUrl).catch(() => {})
    const subscription = Linking.addEventListener("url", event => handleUrl(event.url))
    return () => subscription.remove()
  }, [])
}
