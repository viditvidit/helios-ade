import { phoneNetwork } from "@helios/shared/phone"
import * as Linking from "expo-linking"
import { router } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { Alert } from "react-native"
import { clearAllDrafts } from "@/chat/drafts"
import { hub, type Connection } from "@/hub"

export function manualPairingLink(address: string, code: string) {
  const [ip, port, extra] = address.trim().split(":")
  if (!phoneNetwork(ip) || extra !== undefined || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("Enter the private IP and port shown in Settings → Devices → Phones.")
  }
  if (!/^\d{8}$/.test(code)) throw new Error("Enter all eight digits of the pairing code.")
  return "helios://pair?" + new URLSearchParams({ url: `http://${ip}:${port}`, code })
}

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

/** Pairs, drops drafts that belonged to a computer it replaced, and lets `usePairLink` open the chats. A failed attempt changes nothing. */
export async function pairWithLink(link: string) {
  if (await hub.pair(link)) clearAllDrafts()
  publishIncoming({ busy: false, paired: true })
}

type IncomingPair = {
  busy: boolean
  error?: string
  /** Set until the pairing screen has closed. */
  paired?: boolean
}
type PairLinkState = IncomingPair & { clearError: () => void }

const activeLinkListeners = new Set<() => void>()
let incomingPairState: IncomingPair = { busy: false }

function publishIncoming(next: IncomingPair) {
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
    ...incomingPairState,
    clearError: () => publishIncoming({ ...incomingPairState, error: undefined }),
  }
}

/**
 * Handles `helios://pair?...` deep links on cold start and while running.
 * Pairs immediately when unpaired; asks before replacing an existing computer. Closes the pairing screen after any pairing.
 */
export function usePairLink(connection: Connection) {
  const connectionRef = useRef(connection)
  connectionRef.current = connection
  const handledUrlRef = useRef<string | null>(null)
  const pairingRef = useRef(false)

  // The chats exist as a screen only once the connection counts as paired.
  const { paired } = useIncomingPairState()
  const ready = paired && connection.state !== "unpaired"
  useEffect(() => {
    if (!ready) return
    publishIncoming({ busy: false })
    router.dismissTo("/")
  }, [ready])

  useEffect(() => {
    async function runPair(url: string, replacing: boolean) {
      if (pairingRef.current) return
      pairingRef.current = true
      if (!replacing) publishIncoming({ busy: true, error: undefined })
      try {
        await pairWithLink(url)
      } catch (error) {
        const message = errorMessage(error, "Couldn’t pair with that link.")
        if (replacing) Alert.alert("Couldn’t pair", message)
        else publishIncoming({ busy: false, error: message })
      } finally {
        pairingRef.current = false
        // Opening the same link again has to say that its code was used.
        handledUrlRef.current = null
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
        `If this isn’t ${current.hubName}, its saved chats, drafts and unsent messages will be removed from this phone.`,
        [
          { text: "Cancel", style: "cancel", onPress: () => {
            handledUrlRef.current = null
            // The link also opened the pairing screen.
            if (router.canGoBack()) router.back()
            else router.dismissTo("/")
          } },
          { text: "Pair", onPress: () => { void runPair(url, true) } },
        ],
      )
    }

    void Linking.getInitialURL().then(handleUrl).catch(() => {})
    const subscription = Linking.addEventListener("url", event => handleUrl(event.url))
    return () => subscription.remove()
  }, [])
}
