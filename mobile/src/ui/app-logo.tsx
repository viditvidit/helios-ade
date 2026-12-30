import { PuzzleIcon } from "@hugeicons/core-free-icons"
import { memo } from "react"
import { useColorScheme, View } from "react-native"
import { SvgXml } from "react-native-svg"
import { appLogos } from "./app-logos"
import { Icon } from "./icon"

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "")
const aliases: Record<string, string> = {
  outlook: "microsoftoutlook",
  teams: "microsoftteams",
  twitter: "x",
  cal: "calcom",
  youtubemusic: "youtube",
}

export function appBrandFor(slug: string, name = "") {
  const key = normalize(slug)
  return appLogos[key] ?? appLogos[aliases[key] ?? ""] ?? (name ? appLogos[normalize(name)] : undefined)
}

export function appDisplayName(slug: string) {
  return appBrandFor(slug)?.name ?? slug.replace(/[_-]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase())
}

export const AppLogo = memo(function AppLogo({ slug, name, size = 15 }: { slug: string; name?: string; size?: number }) {
  const dark = useColorScheme() === "dark"
  const brand = appBrandFor(slug, name)
  if (!brand) return <Icon icon={PuzzleIcon} size={size} color="muted" />
  const xml = dark && brand.dark ? brand.dark : brand.light
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  )
})
