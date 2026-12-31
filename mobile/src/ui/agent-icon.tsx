import type { ProviderKind } from "@helios/shared/runtime"
import { memo } from "react"
import { StyleSheet, Text, useColorScheme, View } from "react-native"
import { SvgXml } from "react-native-svg"
import { agentLogoAliases, agentLogos, monochromeAgentLogos } from "./agent-logos"
import { useTheme } from "./theme"

export function agentLogoKey(agent?: ProviderKind | "opencode", identity?: string): string {
  const raw = !agent || agent === "acp"
    ? identity?.split(/[/\\]/).at(-1)?.toLowerCase().replace(/\.exe$/, "").replaceAll(" ", "-") ?? ""
    : agent
  return Object.hasOwn(agentLogoAliases, raw) ? agentLogoAliases[raw] : raw
}

export const AgentIcon = memo(function AgentIcon({
  agent,
  identity,
  size = 18,
  fallback,
}: {
  agent?: ProviderKind | "opencode"
  identity?: string
  size?: number
  fallback?: string
}) {
  const dark = useColorScheme() === "dark"
  const theme = useTheme()
  const brand = agentLogoKey(agent, identity)
  const pair = Object.hasOwn(agentLogos, brand) ? agentLogos[brand] : undefined
  const xml = pair ? (dark && pair[1] ? pair[1] : pair[0]) : undefined

  if (!xml) {
    if (!fallback) return null
    return (
      <View style={[styles.box, { width: size, height: size }]}>
        <Text numberOfLines={1} style={[styles.fallback, { color: theme.foreground }]}>{fallback}</Text>
      </View>
    )
  }

  const styledXml = monochromeAgentLogos.has(brand)
    ? xml.replaceAll("currentColor", theme.foreground)
    : xml

  return (
    <View style={[styles.box, { width: size, height: size }]} accessible={false}>
      <SvgXml xml={styledXml} width={size} height={size} color={theme.foreground} />
    </View>
  )
})

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
  fallback: { fontSize: 9, fontWeight: "600", lineHeight: 11 },
})
