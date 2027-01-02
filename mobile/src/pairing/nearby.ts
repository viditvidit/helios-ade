import { PHONE_PAIR_SERVICE, phoneNetwork } from "@helios/shared/phone"
import type { Service } from "@inthepocket/react-native-service-discovery"
import { useEffect, useState } from "react"
import { TurboModuleRegistry } from "react-native"

type Computer = { name: string; address: string }

export function useNearbyComputers(enabled: boolean) {
  const [computers, setComputers] = useState<Computer[]>([])
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    if (!enabled) return
    setComputers([])
    // Expo Go and older native builds still support QR codes and direct entry.
    if (!TurboModuleRegistry.get("ServiceDiscovery")) {
      setUnavailable(true)
      return
    }
    setUnavailable(false)
    const discovery: typeof import("@inthepocket/react-native-service-discovery") = require("@inthepocket/react-native-service-discovery")
    const found = discovery.addEventListener("serviceFound", ({ name, addresses, port, txt }: Service) => {
      const ip = txt?.address
      if (!ip || phoneNetwork(ip) !== "lan" || !addresses.includes(ip) || !Number.isInteger(port) || port < 1 || port > 65535) return
      setComputers(current => [...current.filter(item => item.name !== name), { name, address: `${ip}:${port}` }])
    })
    const lost = discovery.addEventListener("serviceLost", ({ name }) => {
      setComputers(current => current.filter(item => item.name !== name))
    })
    let active = true
    void discovery.startSearch(PHONE_PAIR_SERVICE).catch(() => { if (active) setUnavailable(true) })
    return () => {
      active = false
      found.remove()
      lost.remove()
      void discovery.stopSearch(PHONE_PAIR_SERVICE).catch(() => {})
    }
  }, [enabled])
  return { computers, unavailable }
}
