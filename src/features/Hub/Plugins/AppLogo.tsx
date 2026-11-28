import { memo, useEffect, useSyncExternalStore, type ComponentType, type SVGProps } from "react"
import { PuzzleIcon } from "@hugeicons/core-free-icons"
import { cn } from "cn"
import { Icon } from "@/components/ui/icon"
import { usePreferences } from "@/shared/PreferencesProvider"
import {
  AnthropicDark, AnthropicLight, AppleMusic, Asana, CalcomDark, CalcomLight, Calendly, Canva,
  ClickUp, Cloudflare, Datadog, Discord, Docker, Dropbox, Figma, Firebase,
  FramerDark, FramerLight, Gemini, GitHubDark, GitHubLight, GitLab, Gmail, GoogleCalendar,
  GoogleDrive, GoogleMeet, GoogleSheets, GoogleSlides, Grafana, Heroku, Linear, LinkedIn,
  Loom, MicrosoftOutlook, MicrosoftTeams, Neon, Netlify, Notion, Obsidian, OpenAIDark,
  OpenAILight, PostHog, Postman, RailwayDark, RailwayLight, Reddit, RenderDark, RenderLight,
  ResendDark, ResendLight, Salesforce, Sentry, Shopify, Slack, Spotify, Stripe,
  Supabase, Telegram, Todoist, Trello, Twilio, VercelDark, VercelLight, Webflow,
  WhatsApp, XDark, XLight, YouTube, Zoom,
} from "@ridemountainpig/svgl-react"
import type { HubClient } from "../client"

type Logo = ComponentType<SVGProps<SVGSVGElement>>

// Inline SVGL logos for common apps, like Atom; the desktop CSP needs no remote image host for these.
// Named imports keep the bundle to these logos. Other apps use the Composio catalog logo through the hub.
const brands: Record<string, { light: Logo; dark?: Logo }> = {
  gmail: { light: Gmail }, googledrive: { light: GoogleDrive }, googlecalendar: { light: GoogleCalendar }, googlesheets: { light: GoogleSheets },
  googleslides: { light: GoogleSlides }, googlemeet: { light: GoogleMeet }, microsoftoutlook: { light: MicrosoftOutlook }, microsoftteams: { light: MicrosoftTeams },
  gitlab: { light: GitLab }, slack: { light: Slack }, notion: { light: Notion }, linear: { light: Linear },
  figma: { light: Figma }, supabase: { light: Supabase }, discord: { light: Discord }, todoist: { light: Todoist },
  spotify: { light: Spotify }, asana: { light: Asana }, trello: { light: Trello }, stripe: { light: Stripe },
  dropbox: { light: Dropbox }, zoom: { light: Zoom }, salesforce: { light: Salesforce }, shopify: { light: Shopify },
  calendly: { light: Calendly }, clickup: { light: ClickUp }, reddit: { light: Reddit }, youtube: { light: YouTube },
  linkedin: { light: LinkedIn }, telegram: { light: Telegram }, whatsapp: { light: WhatsApp }, sentry: { light: Sentry },
  posthog: { light: PostHog }, canva: { light: Canva }, firebase: { light: Firebase }, neon: { light: Neon },
  netlify: { light: Netlify }, cloudflare: { light: Cloudflare }, twilio: { light: Twilio }, obsidian: { light: Obsidian },
  webflow: { light: Webflow }, loom: { light: Loom }, applemusic: { light: AppleMusic }, gemini: { light: Gemini },
  docker: { light: Docker }, heroku: { light: Heroku }, datadog: { light: Datadog }, grafana: { light: Grafana },
  postman: { light: Postman }, github: { light: GitHubLight, dark: GitHubDark }, vercel: { light: VercelLight, dark: VercelDark }, x: { light: XLight, dark: XDark },
  openai: { light: OpenAILight, dark: OpenAIDark }, calcom: { light: CalcomLight, dark: CalcomDark }, resend: { light: ResendLight, dark: ResendDark }, framer: { light: FramerLight, dark: FramerDark },
  anthropic: { light: AnthropicLight, dark: AnthropicDark }, railway: { light: RailwayLight, dark: RailwayDark }, render: { light: RenderLight, dark: RenderDark },
}
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "")
// Composio slugs that differ from SVGL names.
const aliases: Record<string, string> = { outlook: "microsoftoutlook", teams: "microsoftteams", twitter: "x", cal: "calcom", youtubemusic: "youtube" }
const brandFor = (slug: string, name: string) => {
  const key = normalize(slug)
  return brands[key] ?? brands[aliases[key] ?? ""] ?? brands[normalize(name)]
}

const logos = new Map<string, string | null>()
const inflight = new Set<string>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const changed = () => { for (const listener of listeners) listener() }

/** Requests every missing logo in one batch, then picks up the ones the hub is still fetching. */
async function requestLogos(client: HubClient, slugs: string[], attempt = 0) {
  const missing = [...new Set(slugs)].filter(slug => !logos.has(slug) && !inflight.has(slug) && !brandFor(slug, ""))
  if (!missing.length) return
  for (const slug of missing) inflight.add(slug)
  let pending: string[] = []
  try {
    for (let index = 0; index < missing.length; index += 200) {
      const result = await client.api<{ logos: Record<string, string | null>; pending: string[] }>("/apps/logos", { slugs: missing.slice(index, index + 200) })
      for (const [slug, logo] of Object.entries(result.logos)) logos.set(slug, logo)
      pending.push(...result.pending)
    }
  } catch { pending = [] } finally { for (const slug of missing) inflight.delete(slug) }
  changed()
  if (pending.length && attempt < 15) setTimeout(() => void requestLogos(client, pending, attempt + 1), 1200)
}

/** Loads logos for the rendered rows. Each logo re-renders on its own when it arrives. */
export function useAppLogos(client: HubClient, slugs: readonly string[]) {
  const key = slugs.join(" ")
  useEffect(() => { if (key) void requestLogos(client, key.split(" ")) }, [client, key])
}

/** Brand logo from SVGL, then the Composio catalog logo cached by the hub, then a puzzle piece, like Atom. */
export const AppLogo = memo(function AppLogo({ slug, name, className }: { slug: string; name: string; className?: string }) {
  const { dark } = usePreferences()
  const brand = brandFor(slug, name)
  const image = useSyncExternalStore(subscribe, () => brand ? undefined : logos.get(slug) ?? undefined)
  const Brand = brand && ((dark && brand.dark) || brand.light)
  return <span aria-hidden className={cn("inline-flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl p-2", className)}>
    {Brand ? <Brand className="size-full" focusable="false" />
      : image ? <img src={image} alt="" decoding="async" className="size-full object-contain" />
      : <Icon icon={PuzzleIcon} className="size-full p-0.5 text-muted-foreground" />}
  </span>
})
