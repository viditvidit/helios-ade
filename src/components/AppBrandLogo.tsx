import type { ComponentType, SVGProps } from "react"
import { cn } from "cn"
import { usePreference } from "@/shared/PreferencesProvider"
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

type Logo = ComponentType<SVGProps<SVGSVGElement>>
type Brand = { name: string; light: Logo; dark?: Logo }

// Inline SVGL logos for common apps, as Atom shows them; the desktop CSP needs no remote image host for these.
// Named imports keep the bundle to these logos.
const brands: Record<string, Brand> = {
  gmail: { name: "Gmail", light: Gmail },
  googledrive: { name: "Google Drive", light: GoogleDrive },
  googlecalendar: { name: "Google Calendar", light: GoogleCalendar },
  googlesheets: { name: "Google Sheets", light: GoogleSheets },
  googleslides: { name: "Google Slides", light: GoogleSlides },
  googlemeet: { name: "Google Meet", light: GoogleMeet },
  microsoftoutlook: { name: "Outlook", light: MicrosoftOutlook },
  microsoftteams: { name: "Microsoft Teams", light: MicrosoftTeams },
  gitlab: { name: "GitLab", light: GitLab },
  slack: { name: "Slack", light: Slack },
  notion: { name: "Notion", light: Notion },
  linear: { name: "Linear", light: Linear },
  figma: { name: "Figma", light: Figma },
  supabase: { name: "Supabase", light: Supabase },
  discord: { name: "Discord", light: Discord },
  todoist: { name: "Todoist", light: Todoist },
  spotify: { name: "Spotify", light: Spotify },
  asana: { name: "Asana", light: Asana },
  trello: { name: "Trello", light: Trello },
  stripe: { name: "Stripe", light: Stripe },
  dropbox: { name: "Dropbox", light: Dropbox },
  zoom: { name: "Zoom", light: Zoom },
  salesforce: { name: "Salesforce", light: Salesforce },
  shopify: { name: "Shopify", light: Shopify },
  calendly: { name: "Calendly", light: Calendly },
  clickup: { name: "ClickUp", light: ClickUp },
  reddit: { name: "Reddit", light: Reddit },
  youtube: { name: "YouTube", light: YouTube },
  linkedin: { name: "LinkedIn", light: LinkedIn },
  telegram: { name: "Telegram", light: Telegram },
  whatsapp: { name: "WhatsApp", light: WhatsApp },
  sentry: { name: "Sentry", light: Sentry },
  posthog: { name: "PostHog", light: PostHog },
  canva: { name: "Canva", light: Canva },
  firebase: { name: "Firebase", light: Firebase },
  neon: { name: "Neon", light: Neon },
  netlify: { name: "Netlify", light: Netlify },
  cloudflare: { name: "Cloudflare", light: Cloudflare },
  twilio: { name: "Twilio", light: Twilio },
  obsidian: { name: "Obsidian", light: Obsidian },
  webflow: { name: "Webflow", light: Webflow },
  loom: { name: "Loom", light: Loom },
  applemusic: { name: "Apple Music", light: AppleMusic },
  gemini: { name: "Gemini", light: Gemini },
  docker: { name: "Docker", light: Docker },
  heroku: { name: "Heroku", light: Heroku },
  datadog: { name: "Datadog", light: Datadog },
  grafana: { name: "Grafana", light: Grafana },
  postman: { name: "Postman", light: Postman },
  github: { name: "GitHub", light: GitHubLight, dark: GitHubDark },
  vercel: { name: "Vercel", light: VercelLight, dark: VercelDark },
  x: { name: "X", light: XLight, dark: XDark },
  openai: { name: "OpenAI", light: OpenAILight, dark: OpenAIDark },
  calcom: { name: "Cal.com", light: CalcomLight, dark: CalcomDark },
  resend: { name: "Resend", light: ResendLight, dark: ResendDark },
  framer: { name: "Framer", light: FramerLight, dark: FramerDark },
  anthropic: { name: "Anthropic", light: AnthropicLight, dark: AnthropicDark },
  railway: { name: "Railway", light: RailwayLight, dark: RailwayDark },
  render: { name: "Render", light: RenderLight, dark: RenderDark },
}
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "")
// Composio slugs that differ from SVGL names.
const aliases: Record<string, string> = { outlook: "microsoftoutlook", teams: "microsoftteams", twitter: "x", cal: "calcom", youtubemusic: "youtube" }

export function appBrand(slug: string, name = "") {
  const key = normalize(slug)
  return brands[key] ?? brands[aliases[key] ?? ""] ?? (name ? brands[normalize(name)] : undefined)
}

/** A readable app name for a Composio slug when the catalog name is not at hand. */
export function appName(slug: string) {
  return appBrand(slug)?.name ?? slug.replace(/[_-]+/g, " ").replace(/\b\w/g, letter => letter.toUpperCase())
}

/** The app's SVGL logo in the current theme, or nothing when SVGL has no logo for it. */
export function AppBrandLogo({ slug, name, className }: { slug: string; name?: string; className?: string }) {
  const dark = usePreference(state => state.dark)
  const brand = appBrand(slug, name)
  const Logo = brand && ((dark && brand.dark) || brand.light)
  return Logo ? <Logo className={cn("size-full", className)} aria-hidden focusable="false" /> : null
}
